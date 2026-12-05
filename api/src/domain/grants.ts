import type { Grant } from './types.js';

const EMAIL_PATTERN = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]{2,}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_PATTERN.test(value);
}

/** A grant is active when it is not revoked and its expiry, if any, lies in the future. */
export function isGrantActive(grant: Grant, now: Date): boolean {
  if (grant.revokedAt !== null) return false;
  if (grant.expiresAt === null) return true;
  return new Date(grant.expiresAt).getTime() > now.getTime();
}

/** The active grant of this e-mail address for one artifact, if any. */
export function activeGrantFor(grants: readonly Grant[], email: string, now: Date): Grant | undefined {
  const wanted = normalizeEmail(email);
  return grants.find((grant) => grant.email === wanted && isGrantActive(grant, now));
}

/**
 * The grant of this address that a new invitation continues (S-86): the active one, otherwise the
 * expired one that ended last. Revoked grants never come back.
 */
export function openGrantFor(grants: readonly Grant[], email: string, now: Date): Grant | undefined {
  const own = grants.filter((grant) => grant.email === email && grant.revokedAt === null);
  return own.find((grant) => isGrantActive(grant, now))
    ?? [...own].sort((a, b) => (b.expiresAt ?? '').localeCompare(a.expiresAt ?? ''))[0];
}

export type GrantStatus = 'active' | 'expired' | 'revoked';

export function grantStatus(grant: Grant, now: Date): GrantStatus {
  if (grant.revokedAt !== null) return 'revoked';
  return isGrantActive(grant, now) ? 'active' : 'expired';
}

/** Expiry must be in the future; null keeps the grant unlimited. */
export function isValidExpiry(expiresAt: string | null, now: Date): boolean {
  if (expiresAt === null) return true;
  const time = new Date(expiresAt).getTime();
  return Number.isFinite(time) && time > now.getTime();
}
