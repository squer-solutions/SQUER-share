import type { DefaultExpiry } from './types.js';

/** Access period of a new external grant when neither the person nor the workspace says otherwise (S-76). */
export const STANDARD_GRANT_DAYS = 30;

/** Longest default a workspace can set, the same bound as for a single grant in the connector. */
export const MAX_DEFAULT_EXPIRY_DAYS = 730;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isDefaultExpiry(value: unknown): value is DefaultExpiry {
  if (value === null || value === 'unlimited') return true;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_DEFAULT_EXPIRY_DAYS;
}

/** The setting as one table column: empty for "not set", "unlimited", or the days as digits. */
export function storedDefaultExpiry(setting: DefaultExpiry): string {
  return setting === null ? '' : String(setting);
}

/** Reads the column back; anything unknown or out of range counts as "not set". */
export function parseDefaultExpiry(stored: string): DefaultExpiry {
  if (stored === 'unlimited') return 'unlimited';
  const days = /^\d{1,3}$/.test(stored) ? Number(stored) : null;
  return isDefaultExpiry(days) ? days : null;
}

/**
 * Expiry of a new grant for which no expiry was chosen: from the default of the workspace the
 * artifact lies in, otherwise the standard. Null means unlimited. Only new grants use this;
 * changing the default never touches an existing grant.
 */
export function defaultExpiresAt(setting: DefaultExpiry | undefined, now: Date): string | null {
  if (setting === 'unlimited') return null;
  return new Date(now.getTime() + (setting ?? STANDARD_GRANT_DAYS) * DAY_MS).toISOString();
}
