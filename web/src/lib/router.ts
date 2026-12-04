import { useEffect, useState } from 'react';

export function navigate(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function usePath(): string {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  return path;
}

export type Route =
  | { page: 'guestList' }
  | { page: 'viewer'; id: string }
  | { page: 'adminList' }
  | { page: 'adminArtifact'; id: string }
  | { page: 'unknown' };

export function parseRoute(path: string): Route {
  const viewer = /^\/a\/([0-9a-f-]{36})\/?$/.exec(path);
  if (viewer?.[1]) return { page: 'viewer', id: viewer[1] };
  const artifact = /^\/admin\/a\/([0-9a-f-]{36})\/?$/.exec(path);
  if (artifact?.[1]) return { page: 'adminArtifact', id: artifact[1] };
  if (path === '/admin' || path === '/admin/') return { page: 'adminList' };
  if (path === '/' || path === '') return { page: 'guestList' };
  return { page: 'unknown' };
}
