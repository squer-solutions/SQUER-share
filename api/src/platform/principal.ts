/**
 * Signed-in user as Azure Static Web Apps passes it in the header `x-ms-client-principal`.
 * Static Web Apps removes the header from client requests and sets its own. That protects only
 * requests through the Static Web App; the Function App refuses every direct call by its platform
 * authentication (infra/main.bicep, functionAuth). The only excluded path is /api/content, which
 * reads no principal at all.
 */
import { isValidEmail, normalizeEmail } from '../domain/grants.js';
import { parseProvider } from '../domain/roles.js';
import type { Principal, Role } from '../domain/types.js';
import { isLocalDev } from './config.js';

export const PRINCIPAL_HEADER = 'x-ms-client-principal';

const KNOWN_ROLES: readonly Role[] = ['share_admin', 'employee', 'guest'];

/** A role only counts together with the provider it belongs to. */
const ROLES_OF: Record<'aad' | 'externalid', readonly Role[]> = { aad: ['share_admin', 'employee'], externalid: ['guest'] };

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (KNOWN_ROLES as readonly string[]).includes(value);
}

function build(provider: string, userId: string, userDetails: string, roles: readonly unknown[]): Principal | undefined {
  const parsedProvider = parseProvider(provider);
  const email = normalizeEmail(userDetails);
  if (!parsedProvider || userId === '' || !isValidEmail(email)) return undefined;
  const allowed = ROLES_OF[parsedProvider];
  const own = [...new Set(roles.filter(isRole).filter((role) => allowed.includes(role)))];
  return { id: userId, provider: parsedProvider, email, roles: own };
}

export function parsePrincipal(headerValue: string | null | undefined): Principal | undefined {
  if (!headerValue) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(headerValue, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof data !== 'object' || data === null) return undefined;
  const provider = 'identityProvider' in data && typeof data.identityProvider === 'string' ? data.identityProvider : '';
  const userId = 'userId' in data && typeof data.userId === 'string' ? data.userId : '';
  const details = 'userDetails' in data && typeof data.userDetails === 'string' ? data.userDetails : '';
  const roles = 'userRoles' in data && Array.isArray(data.userRoles) ? data.userRoles : [];
  return build(provider, userId, details, roles);
}

/** Local development only, e.g. LOCAL_DEV_PRINCIPAL=externalid:kunde@example.com:guest or aad:dev@squer.io:share_admin+employee. */
function localPrincipal(env: NodeJS.ProcessEnv): Principal | undefined {
  if (!isLocalDev(env) || !env.LOCAL_DEV_PRINCIPAL) return undefined;
  const [provider = '', email = '', roles = ''] = env.LOCAL_DEV_PRINCIPAL.split(':');
  return build(provider, `local-${email}`, email, roles.split('+'));
}

export function principalOf(
  headers: { get(name: string): string | null }, env: NodeJS.ProcessEnv = process.env,
): Principal | undefined {
  return parsePrincipal(headers.get(PRINCIPAL_HEADER)) ?? localPrincipal(env);
}
