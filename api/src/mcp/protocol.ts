import { ShareError } from '../domain/errors.js';
import type { Principal } from '../domain/types.js';
import { TOOLS, type ToolDeps } from './tools.js';

/**
 * The part of the Model Context Protocol this server speaks: Streamable HTTP without sessions,
 * every POST carries one JSON-RPC message and gets one JSON answer. No server-initiated messages,
 * no resources, no prompts; only tools.
 */
export const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
const LATEST = SUPPORTED_VERSIONS[0];

export interface RpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export type RpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

export function parseRpc(body: unknown): RpcRequest | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  if (!('jsonrpc' in body) || body.jsonrpc !== '2.0') return undefined;
  if (!('method' in body) || typeof body.method !== 'string') return undefined;
  const id = 'id' in body && (typeof body.id === 'string' || typeof body.id === 'number') ? body.id : undefined;
  const params = 'params' in body && typeof body.params === 'object' && body.params !== null && !Array.isArray(body.params)
    ? Object.fromEntries(Object.entries(body.params)) : undefined;
  return { jsonrpc: '2.0', id, method: body.method, params };
}

function ok(id: string | number | null, result: unknown): RpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function fail(id: string | number | null, code: number, message: string): RpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

const INSTRUCTIONS = [
  'SQUER Share shares artifacts (HTML pages, PDFs, images) with external people by link.',
  'Each artifact has up to four versions: de-desktop, de-mobile, en-desktop, en-mobile.',
  'Recipients choose the language when opening; desktop or mobile follows their screen.',
  'Existing grants can be changed or revoked here.',
  'Inviting an external recipient takes three steps, and SQUER Share itself never sends mail: the invitation goes out from the person\'s own mailbox.',
  '(1) Always call prepare_invitation first and show the person the recipient, the expiry, the FULL mail text and the preview link; ask for a yes. Nothing is created before the yes.',
  '(2) After the yes call invite_external, then send the mail from the person\'s own mailbox with a mail connector available in this conversation (e.g. Microsoft 365 / Outlook), using subject and body EXACTLY as returned, to exactly that one recipient, without CC or BCC and without additions.',
  '(3) Then call record_invitation_sent. If sending fails after invite_external, the grant stays: tell the person and do not call record_invitation_sent.',
  'If no mail connector is available, say so BEFORE creating anything and offer two options: (a) create the grant only (invite_external) and hand the person subject, text and link to send themselves; the grant stays marked as "mail not sent" until record_invitation_sent; or (b) the link to the artifact in the portal, to invite there.',
  'To upload a file larger than about 50 KB, do not pass it inline: call request_upload with size and SHA-256, run the returned curl command in your shell, then complete_upload; upload_version is for small files only.',
  'Workspaces are shared spaces for SQUER colleagues with folders; they can be managed here (create, rename, folders, members, moving artifacts). Members are SQUER colleagues only; external people are never members of a workspace, they are invited to single artifacts. Confirm with the person before removing a member, deleting a folder or moving an artifact.',
].join(' ');

async function callTool(deps: ToolDeps, principal: Principal, params: Record<string, unknown>): Promise<unknown> {
  const name = typeof params.name === 'string' ? params.name : '';
  const spec = TOOLS.find((item) => item.name === name);
  if (!spec) throw new ShareError('not_found', `unknown tool ${name}`);
  try {
    const result = await spec.call(deps, principal, params.arguments);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false };
  } catch (error) {
    if (!(error instanceof ShareError)) throw error;
    return { content: [{ type: 'text', text: `${error.code}: ${error.message}` }], isError: true };
  }
}

/** Answers one message; notifications (no id) get no answer. */
export async function handleRpc(deps: ToolDeps, principal: Principal, request: RpcRequest): Promise<RpcResponse | undefined> {
  if (request.id === undefined) return undefined;
  const id = request.id;
  const params = request.params ?? {};
  switch (request.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : LATEST;
      const version = (SUPPORTED_VERSIONS as readonly string[]).includes(asked) ? asked : LATEST;
      return ok(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'squer-share', title: 'SQUER Share', version: '0.1.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, {
        tools: TOOLS.map((spec) => ({
          name: spec.name,
          title: spec.title,
          description: spec.description,
          inputSchema: spec.inputSchema,
          annotations: { readOnlyHint: spec.readOnly, destructiveHint: spec.destructive, openWorldHint: false },
        })),
      });
    case 'tools/call':
      try {
        return ok(id, await callTool(deps, principal, params));
      } catch (error) {
        if (error instanceof ShareError) return fail(id, -32602, error.message);
        throw error;
      }
    default:
      return fail(id, -32601, 'method not found');
  }
}
