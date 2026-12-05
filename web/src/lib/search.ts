import { useEffect, useState } from 'react';
import type { ListedPlace } from './types.js';

/** Rows per request of the lists that page on the server; "Mehr laden" fetches the next ones. */
export const PAGE_SIZE = 50;
/** The most rows the API returns at once (api/src/domain/paging.ts). */
export const MAX_PAGE_SIZE = 200;

/** Lower case without diacritics, like normalizeText of the API; for the few names the browser filters itself. */
export function foldText(text: string): string {
  return text.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}+/gu, '');
}

/** True when every word of the search text occurs in the text. */
export function textMatches(search: string, text: string): boolean {
  const folded = foldText(text);
  return foldText(search).split(/\s+/).every((word) => folded.includes(word));
}

/** How many rows to ask for when a list is loaded again after a change: as many as are shown, within the bounds. */
export function reloadSize(shown: number): number {
  return Math.min(MAX_PAGE_SIZE, Math.max(PAGE_SIZE, shown));
}

/** "Workspace › Folder › Subfolder" for a search hit. */
export function placeLabel(place: ListedPlace): string {
  return [place.workspaceName, ...place.folders].join(' › ');
}

/**
 * The value once it has stayed the same for the delay, so a search field asks the API only when
 * typing pauses. An emptied field counts at once.
 */
export function useDebounced(value: string, delayMs = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return value === '' ? '' : settled;
}
