/**
 * Search without an index (S-79): plain text matching on the few short fields of a record. Pure
 * functions; the services decide what a person may see before anything is matched.
 */

/** Longest search text the API accepts. */
export const MAX_SEARCH_LENGTH = 200;

const COMBINING_MARKS = /\p{M}+/gu;
const UMLAUT_PAIRS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue' };

/**
 * Lower case without diacritics: "Überblick" gives "uberblick", "Café" gives "cafe", "Straße" gives
 * "strasse". Compatibility forms (full-width letters, ligatures) become their plain letters.
 */
export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(COMBINING_MARKS, '');
}

/** The German spelling without umlauts: "Überblick" gives "ueberblick". Everything else as normalizeText. */
function transliterate(text: string): string {
  return normalizeText(text.toLowerCase().normalize('NFC').replace(/[äöü]/g, (letter) => UMLAUT_PAIRS[letter] ?? letter));
}

/** The words of a search text, normalised; empty for a blank text. Every word must be found. */
export function searchTerms(query: string | undefined): string[] {
  return normalizeText((query ?? '').slice(0, MAX_SEARCH_LENGTH)).split(/\s+/).filter((term) => term !== '');
}

/**
 * What a record is searched in: its fields in both readings, so that "muller", "müller" and
 * "mueller" all find "Müller". Fields are joined with a line break, which no search word contains.
 */
export function haystackOf(fields: readonly string[]): string {
  const filled = fields.filter((field) => field !== '');
  return [...filled.map(normalizeText), ...filled.map(transliterate)].join('\n');
}

/**
 * True when every word occurs somewhere in the fields, ignoring case and diacritics. No words (a
 * blank search) match everything.
 */
export function matchesSearch(terms: readonly string[], fields: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const haystack = haystackOf(fields);
  return terms.every((term) => haystack.includes(term));
}
