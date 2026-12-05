/** Used when the Function App sets no INTERNAL_DOMAINS; the same standard as the sign-in page (S-60). */
export const DEFAULT_INTERNAL_DOMAINS: readonly string[] = ['squer.io'];

/**
 * The one rule for "is this a SQUER address" (S-84): the part after the single "@" is exactly one
 * of the internal mail domains. No subdomain, no look-alike; case and spaces around do not matter.
 * Internal people are added only with such an address, externals are invited only with another one.
 * This is a check of the input by domain, not a look into the SQUER directory, and never a right:
 * rights come only from the sign-in through the SQUER tenant (domain/access.ts).
 */
export function isInternalAddress(email: string, domains: readonly string[] = DEFAULT_INTERNAL_DOMAINS): boolean {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf('@');
  if (at < 1 || value.indexOf('@') !== at) return false;
  return domains.includes(value.slice(at + 1));
}
