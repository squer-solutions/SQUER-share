import type {
  Artifact, ArtifactDetails, ArtifactSummary, BulkResult, Device, Grant, GuestArtifact, Language, ListFilter, Me,
  MemberLevel, OpenedArtifact, TrashItem, UserPerson, VariantKey,
} from './types.js';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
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
  if (!response.ok) throw new ApiError(response.status, `${method} ${path} failed`);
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

export const adminApi = {
  list: (filter: ListFilter = 'all') =>
    call<{ items: ArtifactSummary[] }>('GET', `/api/manage/artifacts?filter=${filter}`).then((data) => data.items),
  create: (texts: ArtifactTexts) => call<Artifact>('POST', '/api/manage/artifacts', texts),
  details: (id: string) => call<ArtifactDetails>('GET', base(id)),
  update: (id: string, input: Partial<ArtifactTexts> & { archived?: boolean }) => call<Artifact>('PATCH', base(id), input),
  upload: (id: string, variant: VariantKey, file: File) =>
    call<Artifact>('PUT', `${base(id)}/file?variant=${variant}&name=${encodeURIComponent(file.name)}`, undefined, file),
  removeVariant: (id: string, variant: VariantKey) => call<Artifact>('DELETE', `${base(id)}/variants/${variant}`),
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
  users: () => call<{ items: UserPerson[] }>('GET', '/api/manage/overview/users').then((data) => data.items),
};

/** Actions on all artifacts of one person; the API changes only what the signed-in person may change. */
export const peopleApi = {
  revokeAll: (email: string) => call<BulkResult>('POST', '/api/manage/people/revoke', { email }),
  changeExpiry: (email: string, expiresAt: string | null) => call<BulkResult>('POST', '/api/manage/people/expiry', { email, expiresAt }),
  extend: (email: string, days: 30 | 90) => call<BulkResult>('POST', '/api/manage/people/extend', { email, days }),
  removeMember: (email: string) => call<BulkResult>('POST', '/api/manage/people/remove-member', { email }),
};
