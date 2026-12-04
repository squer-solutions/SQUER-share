import { accessOf, isAdmin, isInternal, type Access } from '../domain/access.js';
import { contentTypeFor, MAX_FILE_BYTES, safeFileName, TICKET_REDEEM_WINDOW_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { inspectFile } from '../domain/inspect.js';
import { inspectionOf, worstLevel } from '../domain/inspection.js';
import { grantStatus, isValidEmail, isValidExpiry, normalizeEmail, type GrantStatus } from '../domain/grants.js';
import type { Clock, GuestDirectory, Ids, ShareStore } from '../domain/ports.js';
import type { Artifact, ArtifactVariant, FindingLevel, Grant, Invitation, Principal, ViewEvent } from '../domain/types.js';
import { VARIANT_KEYS, type VariantKey } from '../domain/variants.js';

export interface AdminDeps {
  store: ShareStore;
  directory: GuestDirectory;
  clock: Clock;
  ids: Ids;
}

/** A version in a list: the verdict of its inspection without the findings; null means not inspected. */
export type VariantSummary = Omit<ArtifactVariant, 'inspection'> & { verdict: FindingLevel | null };

export interface ArtifactSummary extends Omit<Artifact, 'variants'> {
  variants: VariantSummary[];
  /** The worst verdict among the inspected versions; null when none was inspected. */
  verdict: FindingLevel | null;
  activeGrants: number;
  views: number;
  access: Access;
}

export interface GrantView extends Grant {
  status: GrantStatus;
  lastViewAt: string | null;
  views: number;
  lastInvitationAt: string | null;
}

export interface ArtifactDetails {
  artifact: Artifact;
  access: Access;
  grants: GrantView[];
  views: ViewEvent[];
  invitations: Invitation[];
}

/** Which artifacts a list shows: own ones, ones shared with the person, or every visible one. */
export type ListFilter = 'mine' | 'shared' | 'all';

type Right = Exclude<keyof Access, 'owner'>;

/**
 * Loads an artifact and checks one right. Without the right to see it, the answer is the same as
 * for an unknown id (not_found), so nobody can probe ids; seeing without the wanted right is forbidden.
 */
export async function requireAccess(
  store: ShareStore, principal: Principal, id: string, right: Right,
): Promise<{ artifact: Artifact; access: Access }> {
  const artifact = await store.getArtifact(id);
  const access = artifact ? accessOf(principal, artifact) : undefined;
  if (!artifact || !access?.view) throw new ShareError('not_found', 'artifact not found');
  if (!access[right]) throw new ShareError('forbidden', `no right to ${right}`);
  return { artifact, access };
}

async function requireGrant(store: ShareStore, artifactId: string, grantId: string): Promise<Grant> {
  const grant = await store.getGrant(grantId);
  if (!grant || grant.artifactId !== artifactId) throw new ShareError('not_found', 'grant not found');
  return grant;
}

function summarize(variants: readonly ArtifactVariant[]): Pick<ArtifactSummary, 'variants' | 'verdict'> {
  const summaries = variants.map(({ inspection, ...rest }): VariantSummary => ({ ...rest, verdict: inspection?.verdict ?? null }));
  const verdicts = summaries.map((item) => item.verdict).filter((item): item is FindingLevel => item !== null);
  return { variants: summaries, verdict: worstLevel(verdicts) ?? null };
}

function matches(filter: ListFilter, access: Access): boolean {
  if (filter === 'mine') return access.owner;
  if (filter === 'shared') return !access.owner && access.view;
  return access.view;
}

/**
 * Artifacts outside the trash that the person may see. Employees see their own and those shared
 * with them; admins see every artifact. "shared" for an admin lists everything not owned by them.
 */
export async function listArtifacts(deps: AdminDeps, principal: Principal, filter: ListFilter = 'all'): Promise<ArtifactSummary[]> {
  const now = deps.clock.now();
  const artifacts = await deps.store.listArtifacts();
  const result: ArtifactSummary[] = [];
  for (const artifact of artifacts) {
    if (artifact.deletedAt !== null) continue;
    const access = accessOf(principal, artifact);
    if (!matches(filter, access)) continue;
    const grants = await deps.store.listGrantsByArtifact(artifact.id);
    const views = await deps.store.listViewsByArtifact(artifact.id);
    const activeGrants = grants.filter((grant) => grantStatus(grant, now) === 'active').length;
    result.push({ ...artifact, ...summarize(artifact.variants), activeGrants, views: views.length, access });
  }
  return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface ArtifactTexts {
  title: string;
  description: string;
  titleEn?: string;
  descriptionEn?: string;
}

/** Every internal person may create artifacts; the creator is the owner. */
export async function createArtifact(deps: AdminDeps, principal: Principal, input: ArtifactTexts): Promise<Artifact> {
  if (!isInternal(principal)) throw new ShareError('forbidden', 'only internal people create artifacts');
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
    ownerEmail: principal.email,
    members: [],
    deletedAt: null,
    deletedBy: null,
  };
  await deps.store.putArtifact(artifact);
  return artifact;
}

function sortVariants(variants: ArtifactVariant[]): ArtifactVariant[] {
  return [...variants].sort((a, b) => VARIANT_KEYS.indexOf(a.key) - VARIANT_KEYS.indexOf(b.key));
}

/**
 * Uploads or replaces the file of one variant (language × device). Existing grants stay; guests
 * see the new file on their next open. Every upload is inspected anew and the report is stored with
 * the variant (domain/inspect.ts); the report informs and never rejects a file.
 */
export async function uploadFile(
  deps: AdminDeps, principal: Principal, artifactId: string, variant: VariantKey, fileName: string, body: Uint8Array,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
  const name = safeFileName(fileName);
  const contentType = contentTypeFor(name);
  if (!contentType) throw new ShareError('invalid', 'file type not allowed');
  if (body.byteLength === 0) throw new ShareError('invalid', 'file is empty');
  if (body.byteLength > MAX_FILE_BYTES) throw new ShareError('too_large', 'file too large');
  await deps.store.putFile(artifactId, variant, { contentType, body });
  const now = deps.clock.now().toISOString();
  const entry: ArtifactVariant = {
    key: variant, fileName: name, contentType, sizeBytes: body.byteLength, uploadedAt: now, uploadedBy: principal.email,
    inspection: inspectionOf(inspectFile(name, contentType, body, variant), now),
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

/** Takes a variant out of the artifact. The file stays in storage until the artifact is deleted for good. */
export async function removeVariant(
  deps: AdminDeps, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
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
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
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

/**
 * Admins hand an artifact to another internal address. The previous owner stays a member with
 * the highest level ("edit"), so nobody loses access by surprise.
 */
export async function changeOwner(deps: AdminDeps, principal: Principal, artifactId: string, email: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  if (!isAdmin(principal)) throw new ShareError('forbidden', 'only admins change the owner');
  const owner = normalizeEmail(email);
  if (!isValidEmail(owner)) throw new ShareError('invalid', 'invalid e-mail address');
  if (owner === artifact.ownerEmail) return artifact;
  const now = deps.clock.now().toISOString();
  const previous = { email: artifact.ownerEmail, level: 'edit' as const, addedAt: now, addedBy: principal.email };
  const updated: Artifact = {
    ...artifact,
    ownerEmail: owner,
    members: [...artifact.members.filter((item) => item.email !== owner && item.email !== artifact.ownerEmail), previous],
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  return updated;
}

export async function artifactDetails(deps: AdminDeps, principal: Principal, artifactId: string): Promise<ArtifactDetails> {
  const now = deps.clock.now();
  const { artifact, access } = await requireAccess(deps.store, principal, artifactId, 'view');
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
  return { artifact, access, grants: grantViews, views, invitations };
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
  await requireAccess(deps.store, principal, artifactId, 'share');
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
  deps: AdminDeps, principal: Principal, artifactId: string, grantId: string, expiresAt: string | null,
): Promise<Grant> {
  await requireAccess(deps.store, principal, artifactId, 'share');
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
  await requireAccess(deps.store, principal, artifactId, 'share');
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
  await requireAccess(deps.store, principal, artifactId, 'share');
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

/**
 * Address of the preview page in the portal, for links handed out outside the portal (MCP). The page
 * asks for sign-in and fetches its own ticket; a ticket URL itself cannot be opened as a link (S-31).
 */
export async function previewPageUrl(
  deps: AdminDeps & { portalOrigin: string }, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<string> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'view');
  if (!artifact.variants.some((item) => item.key === variant)) throw new ShareError('not_found', 'variant not found');
  return `${deps.portalOrigin}/admin/a/${artifact.id}/vorschau/${variant}`;
}

/** Internal people preview a variant through the same content host as guests, with their own ticket. */
export async function previewTicket(
  deps: AdminDeps & { contentBaseUrl: string }, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<string> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'view');
  if (!artifact.variants.some((item) => item.key === variant)) throw new ShareError('not_found', 'variant not found');
  const token = deps.ids.token();
  const expiresAt = new Date(deps.clock.now().getTime() + TICKET_REDEEM_WINDOW_MS).toISOString();
  await deps.store.putTicket({ token, artifactId, purpose: 'preview', variant, email: principal.email, expiresAt, firstUsedAt: null });
  return `${deps.contentBaseUrl}/api/content/${token}`;
}
