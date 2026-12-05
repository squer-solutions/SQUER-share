/**
 * Names typed by people: workspaces, folders and titles of artifacts (S-87). Pure functions; the
 * services call them, so the portal and the connector get the same answer.
 */

/** Longest name of a workspace or folder, and longest title of an artifact. */
export const MAX_NAME_LENGTH = 80;
export const MAX_TITLE_LENGTH = 200;

// Control characters, line and paragraph separators, and the marks that reverse the reading direction.
const FORBIDDEN = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
// Characters nobody sees: other format characters (zero-width space and joiners, byte order mark).
const INVISIBLE = /[\p{Cf}\s]/gu;
const COMBINING_MARKS = /\p{M}+/gu;

/**
 * The name as it is stored: composed form, spaces around removed, runs of spaces as one space.
 * Null when it cannot be a name: nothing visible, longer than max, or with a control character,
 * a line break, a tab or a mark that reverses the reading direction.
 */
export function cleanName(value: string, max: number): string | null {
  if (FORBIDDEN.test(value)) return null;
  const name = value.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (name.replace(INVISIBLE, '') === '' || name.length > max) return null;
  return name;
}

/**
 * What two names are compared by: without case, diacritics and differences in spaces, so "Kunde
 * Müller", " kunde  MÜLLER " and "Kunde Muller" are the same name.
 */
export function nameKey(value: string): string {
  return value.normalize('NFKD').replace(COMBINING_MARKS, '').replace(INVISIBLE, ' ').replace(/ +/g, ' ').trim()
    .toLowerCase().replace(/\u00df/g, 'ss');
}
