import { isValidEmail, normalizeEmail } from './grants.js';
import type { Principal } from './types.js';

/** What an access token for the MCP endpoint must carry (docs/01-ARCHITEKTUR.md §6). */
export interface McpAuthConfig {
  /** Entra tenant of SQUER; tokens of any other tenant are refused. */
  internalTenantId: string;
  /** App role that grants the administration area, the same as in the portal. */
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
 * SQUER account with the admin app role counts; an app-only token has no scp and is refused, so
 * no service can act without a person.
 */
export function principalFromClaims(payload: Record<string, unknown>, config: McpAuthConfig): Principal | undefined {
  if (config.internalTenantId === '' || text(payload, 'tid') !== config.internalTenantId) return undefined;
  if (!text(payload, 'scp').split(' ').includes(config.scope)) return undefined;
  if (!list(payload, 'roles').includes(config.adminAppRole)) return undefined;
  const id = text(payload, 'oid');
  const email = normalizeEmail(text(payload, 'preferred_username') || text(payload, 'upn') || text(payload, 'email'));
  if (id === '' || !isValidEmail(email)) return undefined;
  return { id, provider: 'aad', email, roles: ['share_admin'] };
}
