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
  | { page: 'externals' }
  | { page: 'internals' }
  | { page: 'trash' }
  | { page: 'unknown' };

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
  if (/^\/admin\/externe\/?$/.test(path)) return { page: 'externals' };
  if (/^\/admin\/interne\/?$/.test(path)) return { page: 'internals' };
  if (/^\/admin\/papierkorb\/?$/.test(path)) return { page: 'trash' };
  if (path === '/' || path === '') return { page: 'guestList' };
  return { page: 'unknown' };
}
