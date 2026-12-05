import { parseRoute } from './routes.js';

export type LoginProvider = 'aad' | 'externalid';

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
 * The link carries no address: Static Web Apps does not hand a login_hint on to the identity
 * provider (S-60), so the sign-in page asks for none and the person types it once, at the provider.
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
