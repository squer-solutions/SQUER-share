import type { Language, VariantKey } from './types.js';
import { parseVariantKey } from './variants.js';

/** Pages of the app and how a path maps to them. */
export type Route =
  | { page: 'guestList'; focus?: string }
  | { page: 'opening'; id: string; language: Language }
  | { page: 'adminList' }
  | { page: 'adminArtifact'; id: string }
  | { page: 'adminPreview'; id: string; variant: VariantKey }
  | { page: 'externals' }
  | { page: 'internals' }
  | { page: 'trash' }
  | { page: 'unknown' };

const ID = '([0-9a-f-]{36})';

/** Path of the window in which an artifact opens, full window (S-20). */
export function openingPath(id: string, language: Language): string {
  return `/a/${id}/oeffnen/${language}`;
}

export function previewPath(id: string, variant: VariantKey): string {
  return `/admin/a/${id}/vorschau/${variant}`;
}

export function parseRoute(path: string): Route {
  const opening = new RegExp(`^/a/${ID}/oeffnen/(de|en)/?$`).exec(path);
  if (opening?.[1] && (opening[2] === 'de' || opening[2] === 'en')) return { page: 'opening', id: opening[1], language: opening[2] };
  const focus = new RegExp(`^/a/${ID}/?$`).exec(path);
  if (focus?.[1]) return { page: 'guestList', focus: focus[1] };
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
