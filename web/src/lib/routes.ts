/** Pages of the app and how a path maps to them. */
export type Route =
  | { page: 'guestList' }
  | { page: 'viewer'; id: string }
  | { page: 'adminList' }
  | { page: 'adminArtifact'; id: string }
  | { page: 'externals' }
  | { page: 'internals' }
  | { page: 'unknown' };

const ID = '([0-9a-f-]{36})';

export function parseRoute(path: string): Route {
  const viewer = new RegExp(`^/a/${ID}/?$`).exec(path);
  if (viewer?.[1]) return { page: 'viewer', id: viewer[1] };
  const artifact = new RegExp(`^/admin/a/${ID}/?$`).exec(path);
  if (artifact?.[1]) return { page: 'adminArtifact', id: artifact[1] };
  if (/^\/admin\/?$/.test(path)) return { page: 'adminList' };
  if (/^\/admin\/externe\/?$/.test(path)) return { page: 'externals' };
  if (/^\/admin\/interne\/?$/.test(path)) return { page: 'internals' };
  if (path === '/' || path === '') return { page: 'guestList' };
  return { page: 'unknown' };
}
