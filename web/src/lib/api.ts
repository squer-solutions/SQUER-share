import type { Artifact, ArtifactDetails, ArtifactSummary, GrantView, GuestArtifact, Me, OpenedArtifact } from './types.js';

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
  open: (id: string) => call<OpenedArtifact>('POST', `/api/me/artifacts/${encodeURIComponent(id)}/open`),
};

const base = (id: string) => `/api/admin/artifacts/${encodeURIComponent(id)}`;

export const adminApi = {
  list: () => call<{ items: ArtifactSummary[] }>('GET', '/api/admin/artifacts').then((data) => data.items),
  create: (title: string, description: string) => call<Artifact>('POST', '/api/admin/artifacts', { title, description }),
  details: (id: string) => call<ArtifactDetails>('GET', base(id)),
  update: (id: string, input: { title?: string; description?: string; archived?: boolean }) =>
    call<Artifact>('PATCH', base(id), input),
  upload: (id: string, file: File) =>
    call<Artifact>('PUT', `${base(id)}/file?name=${encodeURIComponent(file.name)}`, undefined, file),
  preview: (id: string) => call<{ contentUrl: string }>('POST', `${base(id)}/preview`),
  grant: (id: string, email: string, expiresAt: string | null) =>
    call<GrantView>('POST', `${base(id)}/grants`, { email, expiresAt }),
  changeExpiry: (id: string, grantId: string, expiresAt: string | null) =>
    call<GrantView>('PATCH', `${base(id)}/grants/${encodeURIComponent(grantId)}`, { expiresAt }),
  revoke: (id: string, grantId: string) => call<GrantView>('DELETE', `${base(id)}/grants/${encodeURIComponent(grantId)}`),
  recordInvitation: (id: string, grantId: string) =>
    call<unknown>('POST', `${base(id)}/grants/${encodeURIComponent(grantId)}/invitations`),
};
