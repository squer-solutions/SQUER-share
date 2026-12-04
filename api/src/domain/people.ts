import { grantStatus, isGrantActive } from './grants.js';
import type { Grant } from './types.js';

/** A grant that ends within this many days counts as "expires soon". */
export const EXPIRING_SOON_DAYS = 7;

/** Steps offered by "extend" in the user list. */
export const EXTEND_DAYS = [30, 90] as const;
export type ExtendDays = (typeof EXTEND_DAYS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Active, limited, and ending within the next seven days (the boundary included). */
export function expiresSoon(grant: Grant, now: Date): boolean {
  if (grant.expiresAt === null || !isGrantActive(grant, now)) return false;
  return new Date(grant.expiresAt).getTime() - now.getTime() <= EXPIRING_SOON_DAYS * DAY_MS;
}

/**
 * expiring: at least one grant is active and one of the active ones ends soon. active: at least one
 * is active. expired: none is active, at least one ran out (it can be extended). revoked: nothing else is left.
 */
export type PersonStatus = 'active' | 'expiring' | 'expired' | 'revoked';

export interface PersonState {
  status: PersonStatus;
  /** The earliest end among the grants that end soon; null unless status is "expiring". */
  expiresSoonAt: string | null;
}

/** One status for an external person from all of their grants the viewer may see. */
export function personState(grants: readonly Grant[], now: Date): PersonState {
  const states = grants.map((grant) => grantStatus(grant, now));
  if (states.includes('active')) {
    const soon = grants.filter((grant) => expiresSoon(grant, now)).map((grant) => grant.expiresAt ?? '').sort();
    return soon[0] ? { status: 'expiring', expiresSoonAt: soon[0] } : { status: 'active', expiresSoonAt: null };
  }
  return { status: states.includes('expired') ? 'expired' : 'revoked', expiresSoonAt: null };
}

/**
 * New end after extending by a number of days: counted from the current end, or from now when that
 * already passed. An unlimited grant stays unlimited.
 */
export function extendedExpiry(expiresAt: string | null, days: number, now: Date): string | null {
  if (expiresAt === null) return null;
  const from = Math.max(new Date(expiresAt).getTime(), now.getTime());
  return new Date(from + days * DAY_MS).toISOString();
}
