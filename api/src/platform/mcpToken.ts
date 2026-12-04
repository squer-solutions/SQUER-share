import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { issuerFor, principalFromClaims, type McpAuthConfig } from '../domain/mcpAuth.js';
import type { Principal } from '../domain/types.js';

const keySets = new Map<string, JWTVerifyGetKey>();

function entraKeys(tenantId: string): JWTVerifyGetKey {
  const cached = keySets.get(tenantId);
  if (cached) return cached;
  const keys = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
  keySets.set(tenantId, keys);
  return keys;
}

export function bearerToken(header: string | null): string | undefined {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(header ?? '');
  return match?.[1];
}

/**
 * Verifies signature, issuer, audience and lifetime of an Entra v2 access token, then the claims
 * (domain/mcpAuth.ts). Returns undefined for every token that does not pass; never throws.
 */
export async function principalFromToken(
  token: string, config: McpAuthConfig, keys: JWTVerifyGetKey = entraKeys(config.internalTenantId),
): Promise<Principal | undefined> {
  if (config.audience === '' || config.internalTenantId === '') return undefined;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: issuerFor(config.internalTenantId),
      audience: config.audience,
      algorithms: ['RS256'],
      clockTolerance: 60,
    });
    return principalFromClaims(payload, config);
  } catch {
    return undefined;
  }
}
