import type { Provider, Role } from './types.js';

export interface Claim {
  typ: string;
  val: string;
}

export interface RoleConfig {
  /** Entra tenant of SQUER. Only accounts of this tenant become employee or share_admin. */
  internalTenantId: string;
  /** App role of the internal app registration that grants the administration area. */
  adminAppRole: string;
}

const TENANT_CLAIMS = ['tid', 'http://schemas.microsoft.com/identity/claims/tenantid'];
const ROLE_CLAIMS = ['roles', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role'];

function claimValues(claims: readonly Claim[], types: readonly string[]): string[] {
  return claims.filter((claim) => types.includes(claim.typ)).map((claim) => claim.val);
}

export function parseProvider(value: string): Provider | undefined {
  if (value === 'aad' || value === 'externalid') return value;
  return undefined;
}

/**
 * Roles for Static Web Apps after sign-in. Every account of the SQUER tenant is an employee; with
 * the app role it is also share_admin. Everybody who signed in through External ID is a guest. A
 * guest sees only artifacts granted to the verified e-mail address, an employee only what it owns
 * or what was shared with it, so a self-service sign-up exposes nothing.
 */
export function rolesFor(provider: string, claims: readonly Claim[], config: RoleConfig): Role[] {
  const parsed = parseProvider(provider);
  if (parsed === 'externalid') return ['guest'];
  if (parsed !== 'aad') return [];
  const tenants = claimValues(claims, TENANT_CLAIMS);
  if (config.internalTenantId === '' || !tenants.includes(config.internalTenantId)) return [];
  const appRoles = claimValues(claims, ROLE_CLAIMS);
  return appRoles.includes(config.adminAppRole) ? ['share_admin', 'employee'] : ['employee'];
}
