import type { Language, VariantKey } from './types.js';
import { parseVariantKey } from './variants.js';

/** Pages of the app and how a path maps to them. */
export type Route =
  | { page: 'guestList' }
  /** The one viewer for everybody (S-30): /a/<id>, optionally with the language of the artifact. */
  | { page: 'viewer'; id: string; language?: Language }
  | { page: 'adminList' }
  | { page: 'adminArtifact'; id: string }
  /** The same viewer, started with one exact version; internal people only. */
  | { page: 'adminPreview'; id: string; variant: VariantKey }
  /** The page "Benutzer": externals and internal people in one list, optionally one kind only. */
  | { page: 'users'; kind: UserFilter }
  | { page: 'trash' }
  | { page: 'unknown' };

export type UserFilter = 'all' | 'external' | 'internal';

const USER_PATHS: Record<UserFilter, string> = {
  all: '/admin/benutzer', external: '/admin/benutzer/extern', internal: '/admin/benutzer/intern',
};

/** Path of the user list with one filter. */
export function usersPath(kind: UserFilter = 'all'): string {
  return USER_PATHS[kind];
}

/** The former pages "Externe" and "Interne" live on as filters of the user list. */
const MOVED = new Map([['/admin/externe', USER_PATHS.external], ['/admin/interne', USER_PATHS.internal]]);

/** Where an old path leads now; undefined for every path that did not move. */
export function movedPath(path: string): string | undefined {
  return MOVED.get(path.replace(/\/$/, ''));
}

const ID = '([0-9a-f-]{36})';

/** The permanent link of an artifact; the same for externals and internal people. */
export function viewerPath(id: string, language?: Language): string {
  return language ? `/a/${id}/oeffnen/${language}` : `/a/${id}`;
}

export function previewPath(id: string, variant: VariantKey): string {
  return `/admin/a/${id}/vorschau/${variant}`;
}

export function parseRoute(path: string): Route {
  const withLanguage = new RegExp(`^/a/${ID}/oeffnen/(de|en)/?$`).exec(path);
  if (withLanguage?.[1] && (withLanguage[2] === 'de' || withLanguage[2] === 'en')) {
    return { page: 'viewer', id: withLanguage[1], language: withLanguage[2] };
  }
  const viewer = new RegExp(`^/a/${ID}/?$`).exec(path);
  if (viewer?.[1]) return { page: 'viewer', id: viewer[1] };
  const preview = new RegExp(`^/admin/a/${ID}/vorschau/(de-desktop|de-mobile|en-desktop|en-mobile)/?$`).exec(path);
  const variant = parseVariantKey(preview?.[2]);
  if (preview?.[1] && variant) return { page: 'adminPreview', id: preview[1], variant };
  const artifact = new RegExp(`^/admin/a/${ID}/?$`).exec(path);
  if (artifact?.[1]) return { page: 'adminArtifact', id: artifact[1] };
  if (/^\/admin\/?$/.test(path)) return { page: 'adminList' };
  const users = /^\/admin\/benutzer(?:\/(extern|intern))?\/?$/.exec(movedPath(path) ?? path);
  if (users) return { page: 'users', kind: users[1] === 'extern' ? 'external' : users[1] === 'intern' ? 'internal' : 'all' };
  if (/^\/admin\/papierkorb\/?$/.test(path)) return { page: 'trash' };
  if (path === '/' || path === '') return { page: 'guestList' };
  return { page: 'unknown' };
}
