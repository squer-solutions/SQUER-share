import { ShareError } from './errors.js';

/**
 * Paging over a list that is sorted in the service (S-80). The cursor is the place of the last row
 * of a page, not a row number: the next page starts after that place, so rows that appear or vanish
 * in between neither repeat nor shift rows that were already shown.
 */

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
/** Longest cursor the API accepts; a cursor holds one sort value (at most a title) and an id. */
export const MAX_CURSOR_LENGTH = 2000;

/** Where a row stands in a sorted list: the value it is sorted by, then its id as the tie-breaker. */
export interface Position {
  key: string;
  id: string;
}

export interface Page<T> {
  items: T[];
  /** Pass it back to get the following rows; null after the last page. */
  nextCursor: string | null;
  /** Rows in the whole list the person may see and that match, not only on this page. */
  total: number;
}

/** Order of two places; direction says how the sort value runs. Ids always ascend. */
export function comparePositions(a: Position, b: Position, direction: 'asc' | 'desc'): number {
  if (a.key !== b.key) return (a.key < b.key ? -1 : 1) * (direction === 'asc' ? 1 : -1);
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// btoa and atob instead of Buffer: the demo runs the services in the browser.
function toBase64Url(text: string): string {
  const binary = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): string {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** A cursor is opaque for clients: URL-safe base64 of the order it belongs to and the last place. */
export function encodeCursor(order: string, position: Position): string {
  return toBase64Url(JSON.stringify([order, position.key, position.id]));
}

/** Reads a cursor; one that is damaged or belongs to another order is invalid. */
export function decodeCursor(order: string, cursor: string): Position {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(cursor));
  } catch {
    throw new ShareError('invalid', 'unknown cursor');
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) throw new ShareError('invalid', 'unknown cursor');
  const [cursorOrder, key, id]: unknown[] = parsed;
  if (typeof cursorOrder !== 'string' || typeof key !== 'string' || typeof id !== 'string') {
    throw new ShareError('invalid', 'unknown cursor');
  }
  if (cursorOrder !== order) throw new ShareError('invalid', 'cursor belongs to another sort order');
  return { key, id };
}

export function clampPageSize(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(limit)));
}

export interface PageRequest {
  /** Rows per page, at most MAX_PAGE_SIZE; undefined returns every row in one page. */
  limit?: number | undefined;
  cursor?: string | undefined;
}

/**
 * One page of rows. The rows are sorted here by their place, so the order and the cursor can never
 * disagree. order names the sort (e.g. "updated") and is bound into the cursor.
 */
export function paginate<T>(
  rows: readonly T[], positionOf: (row: T) => Position, order: string, direction: 'asc' | 'desc', request: PageRequest,
): Page<T> {
  const placed = rows.map((row) => ({ row, position: positionOf(row) }))
    .sort((a, b) => comparePositions(a.position, b.position, direction));
  const after = request.cursor === undefined ? undefined : decodeCursor(order, request.cursor);
  const rest = after === undefined ? placed : placed.filter((item) => comparePositions(item.position, after, direction) > 0);
  const size = request.limit === undefined ? rest.length : clampPageSize(request.limit);
  const page = rest.slice(0, size);
  const last = page[page.length - 1];
  return {
    items: page.map((item) => item.row),
    nextCursor: last !== undefined && rest.length > page.length ? encodeCursor(order, last.position) : null,
    total: placed.length,
  };
}
