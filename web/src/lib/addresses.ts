/**
 * Whether an address is a SQUER address: the part after the single "@" is exactly one of the
 * internal mail domains. The same rule as api/src/domain/addresses.ts (a test compares both); the
 * domains come from the API (lib/settings.ts), never from a list in the portal. Only an early hint
 * in the dialogs: the API decides.
 */
export function isInternalAddress(email: string, domains: readonly string[]): boolean {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf('@');
  if (at < 1 || value.indexOf('@') !== at) return false;
  return domains.includes(value.slice(at + 1));
}

/** Far enough typed to be judged: something, an "@", and a domain with a dot. */
export function looksComplete(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export type AddressKind = 'internal' | 'external';

/**
 * The problem with an address typed where this kind is expected, as a text key; null when it fits,
 * is not complete yet, or the domains are not known (then the API answers).
 */
export function addressProblem(
  email: string, wanted: AddressKind, domains: readonly string[] | null,
): 'problem_address_not_internal' | 'problem_address_internal' | null {
  if (domains === null || !looksComplete(email)) return null;
  const internal = isInternalAddress(email, domains);
  if (wanted === 'internal') return internal ? null : 'problem_address_not_internal';
  return internal ? 'problem_address_internal' : null;
}
