import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { mcpResourceUrl, mcpScopeUri, type McpAuthConfig } from '../domain/mcpAuth.js';
import { handleRpc, parseRpc } from '../mcp/protocol.js';
import { deps } from '../platform/deps.js';
import { bearerToken, principalFromToken } from '../platform/mcpToken.js';

/**
 * MCP endpoint for internal people in Claude (S-20). Excluded from the platform authentication
 * like /api/content (infra/main.bicep), because Claude calls it directly with an Entra access
 * token. The header x-ms-client-principal is never read here: only the bearer token, verified
 * in platform/mcpToken.ts, decides. Switched off as long as MCP_CLIENT_ID is empty.
 */
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function authConfig(): McpAuthConfig {
  const { config } = deps();
  return { internalTenantId: config.internalTenantId, adminAppRole: config.adminAppRole, audience: config.mcpClientId, scope: config.mcpScope };
}

/**
 * The connector is addressed through the portal (https://<portal>/api/mcp, proxied to this function),
 * because Entra only accepts identifier URIs on a verified domain and Claude sends this URL as the
 * OAuth resource; resource and scope must name the same application (AADSTS9010010 otherwise).
 */
function resourceUrl(): string {
  return mcpResourceUrl(deps().config.portalOrigin);
}

function metadataUrl(): string {
  return `${resourceUrl()}/oauth-protected-resource`;
}

function unauthorized(): HttpResponseInit {
  return {
    status: 401,
    headers: { ...HEADERS, 'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl()}"` },
    jsonBody: { error: 'unauthenticated' },
  };
}

function originAllowed(origin: string | null, allowed: readonly string[]): boolean {
  return origin === null || allowed.includes(origin);
}

async function handle(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const { config } = deps();
  if (config.mcpClientId === '') return { status: 404, headers: HEADERS };
  if (request.method !== 'POST') return { status: 405, headers: { ...HEADERS, Allow: 'POST' } };
  if (!originAllowed(request.headers.get('origin'), config.mcpAllowedOrigins)) return { status: 403, headers: HEADERS };
  const token = bearerToken(request.headers.get('authorization'));
  const principal = token ? await principalFromToken(token, authConfig()) : undefined;
  if (!principal) return unauthorized();

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return { status: 413, headers: HEADERS };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, headers: HEADERS, jsonBody: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } } };
  }
  const rpc = parseRpc(body);
  if (!rpc) return { status: 400, headers: HEADERS, jsonBody: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request' } } };
  try {
    const answer = await handleRpc(deps(), principal, rpc);
    if (!answer) return { status: 202, headers: HEADERS };
    if (rpc.method === 'tools/call') context.log('mcp tool call', { tool: rpc.params?.name, by: principal.email });
    return { status: 200, headers: { ...HEADERS, 'Content-Type': 'application/json' }, jsonBody: answer };
  } catch (error) {
    context.error('mcp request failed', error);
    return { status: 500, headers: HEADERS, jsonBody: { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32603, message: 'internal error' } } };
  }
}

app.http('mcp', { methods: ['POST', 'GET', 'DELETE'], route: 'mcp', authLevel: 'anonymous', handler: handle });

/** RFC 9728: tells Claude which authorization server issues tokens for this endpoint and which scope to ask for. */
app.http('mcpResourceMetadata', {
  methods: ['GET'],
  route: 'mcp/oauth-protected-resource',
  authLevel: 'anonymous',
  handler: async (): Promise<HttpResponseInit> => {
    const { config } = deps();
    if (config.mcpClientId === '') return { status: 404, headers: HEADERS };
    return {
      status: 200,
      headers: HEADERS,
      jsonBody: {
        resource: resourceUrl(),
        authorization_servers: [`https://login.microsoftonline.com/${config.internalTenantId}/v2.0`],
        scopes_supported: [mcpScopeUri(config.portalOrigin, config.mcpScope)],
        bearer_methods_supported: ['header'],
        resource_name: 'SQUER Share',
      },
    };
  },
});
