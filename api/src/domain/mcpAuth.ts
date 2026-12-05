import { isValidEmail, normalizeEmail } from './grants.js';
import type { Principal } from './types.js';

/** What an access token for the MCP endpoint must carry (docs/01-ARCHITEKTUR.md §6). */
export interface McpAuthConfig {
  /** Entra tenant of SQUER; tokens of any other tenant are refused. */
  internalTenantId: string;
  /** App role that makes a person share_admin, the same as in the portal. */
  adminAppRole: string;
  /** Client ID of the app registration "SQUER Share MCP"; the token's audience. */
  audience: string;
  /** Delegated scope that Claude asks for when the person connects. */
  scope: string;
}

export function issuerFor(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/v2.0`;
}

function text(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

function list(payload: Record<string, unknown>, key: string): string[] {
  const value = payload[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Principal from the claims of a verified Entra access token. Only a delegated token (scp) of a
 * SQUER account counts; an app-only token has no scp and is refused, so no service can act without
 * a person. Every such person is an employee; with the app role also share_admin. What they may do
 * with an artifact decides domain/access.ts.
 */
export function principalFromClaims(payload: Record<string, unknown>, config: McpAuthConfig): Principal | undefined {
  if (config.internalTenantId === '' || text(payload, 'tid') !== config.internalTenantId) return undefined;
  if (!text(payload, 'scp').split(' ').includes(config.scope)) return undefined;
  const id = text(payload, 'oid');
  const email = normalizeEmail(text(payload, 'preferred_username') || text(payload, 'upn') || text(payload, 'email'));
  if (id === '' || !isValidEmail(email)) return undefined;
  const admin = list(payload, 'roles').includes(config.adminAppRole);
  return { id, provider: 'aad', email, roles: admin ? ['share_admin', 'employee'] : ['employee'] };
}

/** Public URL of the connector and its OAuth resource: the portal host, never the function host. */
export function mcpResourceUrl(portalOrigin: string): string {
  return `${portalOrigin.replace(/\/$/, '')}/api/mcp`;
}

/** Scope as Claude must request it: the resource URL is an identifier URI of the app registration. */
export function mcpScopeUri(portalOrigin: string, scope: string): string {
  return `${mcpResourceUrl(portalOrigin)}/${scope}`;
}
