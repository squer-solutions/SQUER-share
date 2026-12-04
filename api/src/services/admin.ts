import { contentTypeFor, MAX_FILE_BYTES, safeFileName, TICKET_LIFETIME_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { grantStatus, isValidEmail, isValidExpiry, normalizeEmail, type GrantStatus } from '../domain/grants.js';
import type { Clock, GuestDirectory, Ids, ShareStore } from '../domain/ports.js';
import type { Artifact, ArtifactVariant, Grant, Invitation, Principal, ViewEvent } from '../domain/types.js';
import { VARIANT_KEYS, type VariantKey } from '../domain/variants.js';

export interface AdminDeps {
  store: ShareStore;
  directory: GuestDirectory;
  clock: Clock;
  ids: Ids;
}

export interface ArtifactSummary extends Artifact {
  activeGrants: number;
  views: number;
}

export interface GrantView extends Grant {
  status: GrantStatus;
  lastViewAt: string | null;
  views: number;
  lastInvitationAt: string | null;
}

export interface ArtifactDetails {
  artifact: Artifact;
  grants: GrantView[];
  views: ViewEvent[];
  invitations: Invitation[];
}

async function requireArtifact(store: ShareStore, id: string): Promise<Artifact> {
  const artifact = await store.getArtifact(id);
  if (!artifact) throw new ShareError('not_found', 'artifact not found');
  return artifact;
}

async function requireGrant(store: ShareStore, artifactId: string, grantId: string): Promise<Grant> {
  const grant = await store.getGrant(grantId);
  if (!grant || grant.artifactId !== artifactId) throw new ShareError('not_found', 'grant not found');
  return grant;
}

export async function listArtifacts(deps: AdminDeps): Promise<ArtifactSummary[]> {
  const now = deps.clock.now();
  const artifacts = await deps.store.listArtifacts();
  const result: ArtifactSummary[] = [];
  for (const artifact of artifacts) {
    const grants = await deps.store.listGrantsByArtifact(artifact.id);
    const views = await deps.store.listViewsByArtifact(artifact.id);
    const activeGrants = grants.filter((grant) => grantStatus(grant, now) === 'active').length;
    result.push({ ...artifact, activeGrants, views: views.length });
  }
  return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface ArtifactTexts {
  title: string;
  description: string;
  titleEn?: string;
  descriptionEn?: string;
}

export async function createArtifact(deps: AdminDeps, principal: Principal, input: ArtifactTexts): Promise<Artifact> {
  const now = deps.clock.now().toISOString();
  const artifact: Artifact = {
    id: deps.ids.id(),
    title: input.title,
    description: input.description,
    titleEn: input.titleEn ?? '',
    descriptionEn: input.descriptionEn ?? '',
    variants: [],
    createdAt: now,
    createdBy: principal.email,
    updatedAt: now,
    updatedBy: principal.email,
    archivedAt: null,
  };
  await deps.store.putArtifact(artifact);
  return artifact;
}

function sortVariants(variants: ArtifactVariant[]): ArtifactVariant[] {
  return [...variants].sort((a, b) => VARIANT_KEYS.indexOf(a.key) - VARIANT_KEYS.indexOf(b.key));
}

/**
 * Uploads or replaces the file of one variant (language × device). Existing grants stay; guests
 * see the new file on their next open.
 */
export async function uploadFile(
  deps: AdminDeps, principal: Principal, artifactId: string, variant: VariantKey, fileName: string, body: Uint8Array,
): Promise<Artifact> {
  const artifact = await requireArtifact(deps.store, artifactId);
  const name = safeFileName(fileName);
  const contentType = contentTypeFor(name);
  if (!contentType) throw new ShareError('invalid', 'file type not allowed');
  if (body.byteLength === 0) throw new ShareError('invalid', 'file is empty');
  if (body.byteLength > MAX_FILE_BYTES) throw new ShareError('too_large', 'file too large');
  await deps.store.putFile(artifactId, variant, { contentType, body });
  const now = deps.clock.now().toISOString();
  const entry: ArtifactVariant = {
    key: variant, fileName: name, contentType, sizeBytes: body.byteLength, uploadedAt: now, uploadedBy: principal.email,
  };
  const updated: Artifact = {
    ...artifact,
    variants: sortVariants([...artifact.variants.filter((item) => item.key !== variant), entry]),
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  return updated;
}

/** Takes a variant out of the artifact. The file stays in storage (the system deletes nothing). */
export async function removeVariant(
  deps: AdminDeps, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<Artifact> {
  const artifact = await requireArtifact(deps.store, artifactId);
  if (!artifact.variants.some((item) => item.key === variant)) throw new ShareError('not_found', 'variant not found');
  const updated: Artifact = {
    ...artifact,
    variants: artifact.variants.filter((item) => item.key !== variant),
    updatedAt: deps.clock.now().toISOString(),
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  return updated;
}

export async function updateArtifact(
  deps: AdminDeps, principal: Principal, artifactId: string,
  input: Partial<ArtifactTexts> & { archived?: boolean },
): Promise<Artifact> {
  const artifact = await requireArtifact(deps.store, artifactId);
  const now = deps.clock.now().toISOString();
  let archivedAt = artifact.archivedAt;
  if (input.archived === true && archivedAt === null) archivedAt = now;
  if (input.archived === false) archivedAt = null;
  const updated: Artifact = {
    ...artifact,
    title: input.title ?? artifact.title,
    description: input.description ?? artifact.description,
    titleEn: input.titleEn ?? artifact.titleEn,
    descriptionEn: input.descriptionEn ?? artifact.descriptionEn,
    archivedAt,
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  return updated;
}

export async function artifactDetails(deps: AdminDeps, artifactId: string): Promise<ArtifactDetails> {
  const now = deps.clock.now();
  const artifact = await requireArtifact(deps.store, artifactId);
  const grants = await deps.store.listGrantsByArtifact(artifactId);
  const views = (await deps.store.listViewsByArtifact(artifactId)).sort((a, b) => b.at.localeCompare(a.at));
  const invitations = (await deps.store.listInvitationsByArtifact(artifactId)).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const grantViews = grants.map((grant): GrantView => {
    const own = views.filter((view) => view.grantId === grant.id);
    const invitation = invitations.find((item) => item.grantId === grant.id);
    return {
      ...grant,
      status: grantStatus(grant, now),
      views: own.length,
      lastViewAt: own[0]?.at ?? null,
      lastInvitationAt: invitation?.sentAt ?? null,
    };
  });
  grantViews.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { artifact, grants: grantViews, views, invitations };
}

/**
 * Shares the artifact with an e-mail address. An existing active grant for the same address is
 * updated instead of duplicated, so there is at most one active grant per address and artifact.
 * The external account is created first if it does not exist yet (externals cannot sign up, S-2);
 * if that fails, nothing is shared.
 */
export async function grantAccess(
  deps: AdminDeps, principal: Principal, artifactId: string, input: { email: string; expiresAt: string | null },
): Promise<Grant> {
  await requireArtifact(deps.store, artifactId);
  const now = deps.clock.now();
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) throw new ShareError('invalid', 'invalid e-mail address');
  if (!isValidExpiry(input.expiresAt, now)) throw new ShareError('invalid', 'expiry must be in the future');
  const expiresAt = input.expiresAt === null ? null : new Date(input.expiresAt).toISOString();
  const existing = (await deps.store.listGrantsByArtifact(artifactId))
    .find((grant) => grant.email === email && grantStatus(grant, now) === 'active');
  await deps.directory.ensureGuest(email);
  if (existing) {
    const updated: Grant = { ...existing, expiresAt };
    await deps.store.putGrant(updated);
    return updated;
  }
  const grant: Grant = {
    id: deps.ids.id(),
    artifactId,
    email,
    expiresAt,
    createdAt: now.toISOString(),
    createdBy: principal.email,
    revokedAt: null,
    revokedBy: null,
  };
  await deps.store.putGrant(grant);
  return grant;
}

export async function changeExpiry(
  deps: AdminDeps, artifactId: string, grantId: string, expiresAt: string | null,
): Promise<Grant> {
  const grant = await requireGrant(deps.store, artifactId, grantId);
  const now = deps.clock.now();
  if (grant.revokedAt !== null) throw new ShareError('invalid', 'grant is revoked');
  if (!isValidExpiry(expiresAt, now)) throw new ShareError('invalid', 'expiry must be in the future');
  const updated: Grant = { ...grant, expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString() };
  await deps.store.putGrant(updated);
  return updated;
}

/** Revocation is final; a new grant is needed to share again. */
export async function revokeGrant(deps: AdminDeps, principal: Principal, artifactId: string, grantId: string): Promise<Grant> {
  const grant = await requireGrant(deps.store, artifactId, grantId);
  if (grant.revokedAt !== null) return grant;
  const updated: Grant = { ...grant, revokedAt: deps.clock.now().toISOString(), revokedBy: principal.email };
  await deps.store.putGrant(updated);
  return updated;
}

/**
 * Records an invitation that the signed-in person sent from their own mailbox (Microsoft Graph,
 * delegated Mail.Send, in the browser). The API never sends mail and holds no mail permission.
 */
export async function recordInvitation(
  deps: AdminDeps, principal: Principal, artifactId: string, grantId: string,
): Promise<Invitation> {
  const grant = await requireGrant(deps.store, artifactId, grantId);
  if (grantStatus(grant, deps.clock.now()) !== 'active') throw new ShareError('invalid', 'grant is not active');
  const invitation: Invitation = {
    id: deps.ids.id(),
    artifactId,
    grantId,
    email: grant.email,
    sentAt: deps.clock.now().toISOString(),
    sentBy: principal.email,
  };
  await deps.store.addInvitation(invitation);
  return invitation;
}

/** Admins preview a variant through the same content host as guests, with their own ticket. */
export async function previewTicket(
  deps: AdminDeps & { contentBaseUrl: string }, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<string> {
  const artifact = await requireArtifact(deps.store, artifactId);
  if (!artifact.variants.some((item) => item.key === variant)) throw new ShareError('not_found', 'variant not found');
  const token = deps.ids.token();
  const expiresAt = new Date(deps.clock.now().getTime() + TICKET_LIFETIME_MS).toISOString();
  await deps.store.putTicket({ token, artifactId, purpose: 'preview', variant, email: principal.email, expiresAt });
  return `${deps.contentBaseUrl}/api/content/${token}`;
}
