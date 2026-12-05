import type {
  ActivityPage, Artifact, ArtifactDetails, ArtifactHit, ArtifactSort, ArtifactSummary, BulkResult, DefaultExpiry, Device, EarlierFile, EarlierFilePreview, Folder, Grant, GuestArtifact, Language, ListFilter, Me,
  MemberLevel, OpenedArtifact, Page, PersonDeleted, Sidebar, TrashItem, UsersPage, VariantKey, Workspace,
} from './types.js';

export class ApiError extends Error {
  /** reason: why the API refused an input (api/src/domain/errors.ts), for a precise text (lib/problems.ts). */
  constructor(readonly status: number, message: string, readonly reason?: string) {
    super(message);
  }
}

/** The machine-readable reason of an error answer, if it carries one. */
async function reasonIn(response: Response): Promise<string | undefined> {
  try {
    const data: unknown = await response.json();
    if (typeof data === 'object' && data !== null && 'reason' in data && typeof data.reason === 'string') return data.reason;
  } catch {
    // no JSON body: no reason
  }
  return undefined;
}

async function call<T>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (raw) {
    payload = raw;
    headers['Content-Type'] = 'application/octet-stream';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  if (!response.ok) throw new ApiError(response.status, `${method} ${path} failed`, await reasonIn(response));
  return (await response.json()) as T;
}

/** Signed-in user from the Static Web Apps auth endpoint; null when nobody is signed in. */
export async function fetchMe(): Promise<Me | null> {
  const response = await fetch('/.auth/me', { credentials: 'same-origin' });
  if (!response.ok) return null;
  const data = (await response.json()) as { clientPrincipal: null | { identityProvider: string; userDetails: string; userRoles: string[] } };
  const principal = data.clientPrincipal;
  if (!principal) return null;
  return { provider: principal.identityProvider, email: principal.userDetails.toLowerCase(), roles: principal.userRoles };
}

export const guestApi = {
  list: () => call<{ items: GuestArtifact[] }>('GET', '/api/me/artifacts').then((data) => data.items),
  open: (id: string, language: Language, device: Device) =>
    call<OpenedArtifact>('POST', `/api/me/artifacts/${encodeURIComponent(id)}/open`, { language, device }),
};

const base = (id: string) => `/api/manage/artifacts/${encodeURIComponent(id)}`;

export interface ArtifactTexts {
  title: string;
  description: string;
  titleEn: string;
  descriptionEn: string;
}

export interface MemberInput {
  email: string;
  level: MemberLevel;
}

/** Target of a new or moved artifact: workspaceId null is the own private space. */
export interface PlaceInput {
  workspaceId: string | null;
  folderId: string | null;
}

/** What a paged artifact list asks for; with a search text a workspace is searched with all its folders. */
export interface ArtifactQuery {
  place: ListFilter | { workspaceId: string; folderId: string | null };
  q?: string;
  sort?: ArtifactSort;
  limit: number;
  cursor?: string;
}

function artifactQuery(query: ArtifactQuery): string {
  const params = new URLSearchParams();
  if (typeof query.place === 'string') {
    params.set('filter', query.place);
  } else {
    params.set('workspace', query.place.workspaceId);
    if (query.place.folderId) params.set('folder', query.place.folderId);
  }
  if (query.q) params.set('q', query.q);
  if (query.sort) params.set('sort', query.sort);
  params.set('limit', String(query.limit));
  if (query.cursor) params.set('cursor', query.cursor);
  return params.toString();
}

/** Search and filters of the page "Benutzer"; sent in the body, because they can hold addresses. */
export interface UsersQuery {
  q?: string;
  kind: 'all' | 'external' | 'internal';
  status?: 'active' | 'expired' | 'revoked';
  limit: number;
  cursor?: string;
}

const workspaceBase = (id: string) => `/api/manage/workspaces/${encodeURIComponent(id)}`;
const pageQuery = (limit: number, after?: string) => `?limit=${limit}${after ? `&after=${encodeURIComponent(after)}` : ''}`;

export const adminApi = {
  /** What the dialogs check early: the mail domains that count as SQUER addresses (lib/settings.ts). */
  settings: () => call<{ internalDomains: string[] }>('GET', '/api/manage/settings'),
  /** The whole list in one answer, for the dialogs that offer every artifact to choose from. */
  list: (filter: ListFilter = 'all') =>
    call<{ items: ArtifactSummary[] }>('GET', `/api/manage/artifacts?filter=${filter}`).then((data) => data.items),
  /** One page of a place, searched and sorted by the API; rows carry the place they lie in. */
  page: (query: ArtifactQuery) => call<Page<ArtifactHit>>('GET', `/api/manage/artifacts?${artifactQuery(query)}`),
  create: (texts: ArtifactTexts, place?: PlaceInput) => call<Artifact>('POST', '/api/manage/artifacts', { ...texts, ...place }),
  move: (id: string, place: PlaceInput) => call<Artifact>('PUT', `${base(id)}/place`, place),
  sidebar: () => call<Sidebar>('GET', '/api/manage/workspaces'),
  createWorkspace: (name: string) => call<Workspace>('POST', '/api/manage/workspaces', { name }),
  renameWorkspace: (id: string, name: string) => call<Workspace>('PATCH', workspaceBase(id), { name }),
  setWorkspaceDefaultExpiry: (id: string, defaultExpiry: DefaultExpiry) => call<Workspace>('PATCH', workspaceBase(id), { defaultExpiry }),
  deleteWorkspace: (id: string) => call<unknown>('DELETE', workspaceBase(id)),
  setWorkspaceMember: (id: string, member: MemberInput) => call<Workspace>('PUT', `${workspaceBase(id)}/members`, member),
  removeWorkspaceMember: (id: string, email: string) =>
    call<Workspace>('DELETE', `${workspaceBase(id)}/members?email=${encodeURIComponent(email)}`),
  createFolder: (workspaceId: string, name: string, parentId: string | null) =>
    call<Folder>('POST', `${workspaceBase(workspaceId)}/folders`, { name, parentId }),
  updateFolder: (workspaceId: string, folderId: string, changes: { name?: string; parentId?: string | null }) =>
    call<Folder>('PATCH', `${workspaceBase(workspaceId)}/folders/${encodeURIComponent(folderId)}`, changes),
  deleteFolder: (workspaceId: string, folderId: string) =>
    call<unknown>('DELETE', `${workspaceBase(workspaceId)}/folders/${encodeURIComponent(folderId)}`),
  details: (id: string) => call<ArtifactDetails>('GET', base(id)),
  update: (id: string, input: Partial<ArtifactTexts> & { archived?: boolean }) => call<Artifact>('PATCH', base(id), input),
  upload: (id: string, variant: VariantKey, file: File) =>
    call<Artifact>('PUT', `${base(id)}/file?variant=${variant}&name=${encodeURIComponent(file.name)}`, undefined, file),
  removeVariant: (id: string, variant: VariantKey) => call<Artifact>('DELETE', `${base(id)}/variants/${variant}`),
  /** Earlier files of the versions (S-73); all three need the right "edit". */
  fileHistory: (id: string) => call<{ items: EarlierFile[] }>('GET', `${base(id)}/file-history`).then((data) => data.items),
  restoreEarlierFile: (id: string, earlierFileId: string) =>
    call<Artifact>('POST', `${base(id)}/file-history/${encodeURIComponent(earlierFileId)}/restore`),
  previewEarlierFile: (id: string, earlierFileId: string) =>
    call<EarlierFilePreview>('POST', `${base(id)}/file-history/${encodeURIComponent(earlierFileId)}/preview`),
  /** The viewer for internal people: the right decides, the answer also carries the own rights. */
  open: (id: string, language: Language, device: Device) =>
    call<OpenedArtifact>('POST', `${base(id)}/open`, { language, device }),
  grant: (id: string, email: string, expiresAt: string | null) =>
    call<Grant>('POST', `${base(id)}/grants`, { email, expiresAt }),
  changeExpiry: (id: string, grantId: string, expiresAt: string | null) =>
    call<Grant>('PATCH', `${base(id)}/grants/${encodeURIComponent(grantId)}`, { expiresAt }),
  revoke: (id: string, grantId: string) => call<Grant>('DELETE', `${base(id)}/grants/${encodeURIComponent(grantId)}`),
  recordInvitation: (id: string, grantId: string) =>
    call<unknown>('POST', `${base(id)}/grants/${encodeURIComponent(grantId)}/invitations`),
  addMember: (id: string, member: MemberInput) => call<Artifact>('POST', `${base(id)}/members`, member),
  changeMember: (id: string, member: MemberInput) => call<Artifact>('PATCH', `${base(id)}/members`, member),
  removeMember: (id: string, email: string) => call<Artifact>('DELETE', `${base(id)}/members?email=${encodeURIComponent(email)}`),
  changeOwner: (id: string, email: string) => call<Artifact>('PUT', `${base(id)}/owner`, { email }),
  moveToTrash: (id: string) => call<Artifact>('POST', `${base(id)}/trash`),
  restore: (id: string) => call<Artifact>('DELETE', `${base(id)}/trash`),
  trash: () => call<{ items: TrashItem[] }>('GET', '/api/manage/trash').then((data) => data.items),
  /** One page of the people with access, searched and filtered by the API. */
  usersPage: (query: UsersQuery) => call<UsersPage>('POST', '/api/manage/overview/users', query),
  /** Activity log of an artifact or a workspace, newest first; "after" is the "next" of the page before. */
  activity: (id: string, limit: number, after?: string) => call<ActivityPage>('GET', `${base(id)}/activity${pageQuery(limit, after)}`),
  workspaceActivity: (id: string, limit: number, after?: string) =>
    call<ActivityPage>('GET', `${workspaceBase(id)}/activity${pageQuery(limit, after)}`),
};

/** Actions on all artifacts of one person; the API changes only what the signed-in person may change. */
export const peopleApi = {
  revokeAll: (email: string) => call<BulkResult>('POST', '/api/manage/people/revoke', { email }),
  changeExpiry: (email: string, expiresAt: string | null) => call<BulkResult>('POST', '/api/manage/people/expiry', { email, expiresAt }),
  extend: (email: string, days: 30 | 90) => call<BulkResult>('POST', '/api/manage/people/extend', { email, days }),
  removeMember: (email: string) => call<BulkResult>('POST', '/api/manage/people/remove-member', { email }),
  /** Admins only: removes an external person for good, every grant and then the account (S-82). */
  deletePerson: (email: string) => call<PersonDeleted>('POST', '/api/manage/people/delete', { email }),
};
