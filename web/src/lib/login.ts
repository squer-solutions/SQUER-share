import { parseRoute } from './routes.js';

export type LoginProvider = 'aad' | 'externalid';

/** Used when the build sets no VITE_INTERNAL_DOMAINS. */
export const DEFAULT_INTERNAL_DOMAINS: readonly string[] = ['squer.io'];

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z0-9-]{2,}$/;

/**
 * Domains whose addresses go to the SQUER sign-in, from the build value VITE_INTERNAL_DOMAINS
 * (comma-separated). Missing, empty or unusable gives the default.
 */
export function internalDomains(raw: string | undefined): string[] {
  const domains = (raw ?? '').split(',').map((item) => item.trim().toLowerCase()).filter((item) => DOMAIN.test(item));
  return domains.length > 0 ? domains : [...DEFAULT_INTERNAL_DOMAINS];
}

const LOCAL_PART = /^[^\s@<>(),;:"[\]]+$/;

/**
 * Which sign-in an address belongs to: the SQUER sign-in for exactly the internal domains (a
 * subdomain or a look-alike is not internal), the one-time code for every other address, undefined
 * for input that is no address.
 *
 * This only picks the page the person is sent to. It grants nothing: the role comes from the
 * sign-in itself (api/src/domain/roles.ts), so a wrong guess just leads to a sign-in that fails.
 */
export function providerFor(email: string, domains: readonly string[]): LoginProvider | undefined {
  const address = email.trim().toLowerCase();
  const parts = address.split('@');
  const [local, domain] = parts;
  if (address.length > 254 || parts.length !== 2 || local === undefined || domain === undefined) return undefined;
  if (!LOCAL_PART.test(local) || !DOMAIN.test(domain)) return undefined;
  return domains.includes(domain) ? 'aad' : 'externalid';
}

/**
 * Where a sign-in may return to: only a path of this app that the router knows. Everything else
 * (other hosts, `//host`, backslashes, queries, unknown paths) gives undefined, so the sign-in link
 * can never be used as an open redirect.
 */
export function returnPath(path: string): string | undefined {
  if (!path.startsWith('/') || parseRoute(path).page === 'unknown') return undefined;
  return path;
}

/**
 * Sign-in link that leads back to the page the person wanted, e.g. /a/<id> from an invitation.
 * Without a known target, externals land on their list and internal people in the administration.
 *
 * The address typed on the sign-in page is deliberately not part of the link: Static Web Apps does
 * not hand a login_hint on to the identity provider (S-60), so it would only end up in a URL of
 * the portal.
 */
export function loginUrl(provider: LoginProvider, currentPath: string): string {
  const fallback = provider === 'aad' ? '/admin' : '/';
  const wanted = returnPath(currentPath);
  const target = wanted === undefined || wanted === '/' ? fallback : wanted;
  return `/.auth/login/${provider}?post_login_redirect_uri=${encodeURIComponent(target)}`;
}

/**
 * Sign-out link that leads back to the same page, where the sign-in page then takes another
 * address. Only known paths of this app, like returnPath.
 */
export function logoutUrl(currentPath: string): string {
  return `/.auth/logout?post_logout_redirect_uri=${encodeURIComponent(returnPath(currentPath) ?? '/')}`;
}
