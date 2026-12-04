/** Marks and order of the list an external person sees (services/guest.ts). Pure rules, no storage. */

/** new: never opened by this address. updated: a version was uploaded after the last own opening. */
export type GuestMark = 'new' | 'updated';

/** A grant that ends within this many days is shown as "expires soon". */
export const EXPIRES_SOON_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Time of the latest upload among the versions; undefined without a version. */
export function latestUpload(uploadedAt: readonly string[]): string | undefined {
  return uploadedAt.reduce<string | undefined>((latest, at) => (latest === undefined || at > latest ? at : latest), undefined);
}

/** Time of the latest opening; null when the list is empty. */
export function lastOpening(openedAt: readonly string[]): string | null {
  return openedAt.reduce<string | null>((latest, at) => (latest === null || at > latest ? at : latest), null);
}

/**
 * What to point out on an artifact: "new" as long as the person never opened it, "updated" when a
 * version was uploaded or replaced after their last opening, otherwise nothing.
 */
export function guestMark(lastOpenedAt: string | null, uploadedAt: readonly string[]): GuestMark | null {
  if (lastOpenedAt === null) return 'new';
  const latest = latestUpload(uploadedAt);
  return latest !== undefined && new Date(latest).getTime() > new Date(lastOpenedAt).getTime() ? 'updated' : null;
}

/** True for a limited grant that is still active and ends within EXPIRES_SOON_DAYS. */
export function expiresSoon(expiresAt: string | null, now: Date): boolean {
  if (expiresAt === null) return false;
  const left = new Date(expiresAt).getTime() - now.getTime();
  return left > 0 && left <= EXPIRES_SOON_DAYS * DAY_MS;
}

interface Sortable {
  mark: GuestMark | null;
  contentUpdatedAt: string;
}

/** New and updated artifacts first, then the most recently uploaded. */
export function compareGuestItems(a: Sortable, b: Sortable): number {
  const marked = Number(b.mark !== null) - Number(a.mark !== null);
  return marked !== 0 ? marked : b.contentUpdatedAt.localeCompare(a.contentUpdatedAt);
}
