/**
 * Activity log (S-70): an append-only record of who changed what on an artifact or a workspace.
 * It holds no content, only the kind of change, the acting address and a small detail such as the
 * address concerned, a level or a file name. Views of externals are not part of it; they have
 * their own table.
 */

export const ACTIVITY_KINDS = [
  'artifact_created', 'artifact_texts_changed', 'artifact_deactivated', 'artifact_activated',
  'artifact_moved', 'artifact_trashed', 'artifact_restored', 'owner_changed',
  'version_uploaded', 'version_replaced', 'version_removed', 'version_restored',
  'member_added', 'member_level_changed', 'member_removed',
  'grant_created', 'grant_expiry_changed', 'grant_revoked', 'grant_removed', 'invitation_recorded',
  'workspace_created', 'workspace_renamed', 'workspace_default_expiry_changed',
  'workspace_member_added', 'workspace_member_changed', 'workspace_member_removed',
  'folder_created', 'folder_renamed', 'folder_moved', 'folder_deleted',
] as const;

export type ActivityKind = typeof ACTIVITY_KINDS[number];

/**
 * What changed, as short texts. Which keys a kind uses is fixed by the service that writes it:
 * email: the address concerned (recipient, member, new owner). from/to: old and new value (level,
 * end of a grant as ISO time or "" for unlimited, name, place as "Workspace › Folder" or "" for a
 * private space, previous owner, default expiry of a workspace as days, "unlimited" or "" for not
 * set). variant/fileName: the version. name: the folder. fields: which texts changed. Personal data here is only ever an e-mail address.
 */
export interface ActivityDetail {
  email?: string;
  from?: string;
  to?: string;
  variant?: string;
  fileName?: string;
  name?: string;
  fields?: string[];
}

export interface ActivityEvent {
  id: string;
  at: string;
  /** Lower-case address of the signed-in person who did it. */
  actor: string;
  kind: ActivityKind;
  /** Set for everything that happens to an artifact; such events belong to the log of the artifact. */
  artifactId: string | null;
  /** The workspace concerned; for an artifact event the workspace it lies in after the change, if any. */
  workspaceId: string | null;
  detail: ActivityDetail;
}

/** One log: that of an artifact or that of a workspace. */
export interface ActivityScope {
  type: 'artifact' | 'workspace';
  id: string;
}

export interface ActivityPageRequest {
  limit: number;
  /** Opaque continuation from the page before; without it the newest events come first. */
  after?: string | undefined;
}

export interface ActivityPage {
  items: ActivityEvent[];
  /** Pass as "after" to get the next older events; null when there are none. */
  next: string | null;
}

export const ACTIVITY_PAGE_DEFAULT = 50;
export const ACTIVITY_PAGE_MAX = 200;

/** Shape of a continuation value; checked in the contracts before it reaches a store. */
export const ACTIVITY_CURSOR = /^\d{15}_[0-9A-Za-z-]{1,64}$/;

const MAX_TIME = 999_999_999_999_999;
const MAX_TEXT = 300;
const TEXT_KEYS = ['email', 'from', 'to', 'variant', 'fileName', 'name'] as const;

/** An event belongs to the log of its artifact; only events without artifact belong to the workspace. */
export function scopeOf(event: Pick<ActivityEvent, 'artifactId' | 'workspaceId'>): ActivityScope | undefined {
  if (event.artifactId !== null) return { type: 'artifact', id: event.artifactId };
  if (event.workspaceId !== null) return { type: 'workspace', id: event.workspaceId };
  return undefined;
}

/**
 * Sort key of an event: ascending order of the keys is newest first, which is the order Table
 * Storage returns the rows of one partition in. The id makes it unique and breaks ties.
 */
export function activityKey(event: Pick<ActivityEvent, 'at' | 'id'>): string {
  const time = new Date(event.at).getTime();
  const inverted = MAX_TIME - (Number.isFinite(time) ? Math.max(0, time) : 0);
  return `${String(inverted).padStart(15, '0')}_${event.id}`;
}

export function isActivityKind(value: unknown): value is ActivityKind {
  return typeof value === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(value);
}

/** Keeps only the known keys with short texts, so a log never grows beyond what it is meant for. */
export function cleanDetail(value: unknown): ActivityDetail {
  if (typeof value !== 'object' || value === null) return {};
  const record = value as Record<string, unknown>;
  const detail: ActivityDetail = {};
  for (const key of TEXT_KEYS) {
    const text = record[key];
    if (typeof text === 'string') detail[key] = text.slice(0, MAX_TEXT);
  }
  if (Array.isArray(record.fields)) {
    detail.fields = record.fields.filter((item): item is string => typeof item === 'string').slice(0, 10).map((item) => item.slice(0, 40));
  }
  return detail;
}

export function clampLimit(limit: number): number {
  return Number.isFinite(limit) ? Math.max(1, Math.min(ACTIVITY_PAGE_MAX, Math.floor(limit))) : ACTIVITY_PAGE_DEFAULT;
}

/** One page of events that are already filtered to one log, newest first. For stores without a sorted index. */
export function pageOf(events: readonly ActivityEvent[], request: ActivityPageRequest): ActivityPage {
  const after = request.after;
  const sorted = events
    .map((event) => ({ event, key: activityKey(event) }))
    .filter((item) => after === undefined || item.key > after)
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const limit = clampLimit(request.limit);
  const page = sorted.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map((item) => item.event), next: sorted.length > limit && last ? last.key : null };
}
