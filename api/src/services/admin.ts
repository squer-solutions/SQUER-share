import { DEFAULT_INTERNAL_DOMAINS, isInternalAddress } from '../domain/addresses.js';
import { accessOf, isAdmin, isInternal, memberOf, workspaceLevel, type Access } from '../domain/access.js';
import { contentTypeFor, MAX_FILE_BYTES, safeFileName, TICKET_REDEEM_WINDOW_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { defaultExpiresAt } from '../domain/expiry.js';
import { inspectFile } from '../domain/inspect.js';
import { keepCurrentFile, pruneEarlierFiles } from './earlierFiles.js';
import { inspectionOf, worstLevel } from '../domain/inspection.js';
import { grantStatus, isValidEmail, isValidExpiry, normalizeEmail, openGrantFor, type GrantStatus } from '../domain/grants.js';
import { cleanName, MAX_TITLE_LENGTH } from '../domain/names.js';
import { paginate, type Page, type PageRequest, type Position } from '../domain/paging.js';
import { matchesSearch, normalizeText, searchTerms } from '../domain/search.js';
import type { Clock, GuestDirectory, Ids, ShareStore } from '../domain/ports.js';
import type { Artifact, ArtifactVariant, DefaultExpiry, FindingLevel, Folder, Grant, Invitation, Principal, ViewEvent, Workspace } from '../domain/types.js';
import { VARIANT_KEYS, type VariantKey } from '../domain/variants.js';
import { folderPath, subtreeIds } from '../domain/workspaces.js';
import { recordActivity } from './activityLog.js';

export interface AdminDeps {
  store: ShareStore;
  directory: GuestDirectory;
  clock: Clock;
  ids: Ids;
  /** Mail domains of SQUER accounts (setting INTERNAL_DOMAINS); without it only squer.io. */
  internalDomains?: readonly string[] | undefined;
}

/** The address as it is stored and compared: trimmed, lower case. Anything that is no address is invalid. */
export function checkedEmail(value: string): string {
  const email = normalizeEmail(value);
  if (!isValidEmail(email)) throw new ShareError('invalid', 'invalid e-mail address', 'address_invalid');
  return email;
}

type Domains = Pick<AdminDeps, 'internalDomains'>;

/** New internal entries (member, owner) take SQUER addresses only (S-84). */
export function requireInternalAddress(deps: Domains, email: string): void {
  if (!isInternalAddress(email, deps.internalDomains ?? DEFAULT_INTERNAL_DOMAINS)) {
    throw new ShareError('invalid', 'not a SQUER address: only colleagues are added here; externals are invited to single artifacts', 'address_not_internal');
  }
}

/** External grants never go to a SQUER address (S-85): no guest account, no grant. */
export function requireExternalAddress(deps: Domains, email: string): void {
  if (isInternalAddress(email, deps.internalDomains ?? DEFAULT_INTERNAL_DOMAINS)) {
    throw new ShareError('invalid', 'this is a SQUER address: colleagues are shared with internally, as members, not invited as externals', 'address_internal');
  }
}

/** The end of a grant as it is stored; past or no date is invalid. Null stays unlimited. */
export function checkedExpiry(expiresAt: string | null, now: Date): string | null {
  if (!isValidExpiry(expiresAt, now)) throw new ShareError('invalid', 'expiry must be in the future', 'expiry_invalid');
  return expiresAt === null ? null : new Date(expiresAt).toISOString();
}

/** The title of an artifact as it is stored (domain/names.ts); the same title may exist twice (S-88). */
function checkedTitle(value: string): string {
  const title = cleanName(value, MAX_TITLE_LENGTH);
  if (title === null) throw new ShareError('invalid', `title must have 1 to ${MAX_TITLE_LENGTH} characters, without line breaks or control characters`, 'name_invalid');
  return title;
}

/** A version in a list: the verdict of its inspection without the findings; null means not inspected. */
export type VariantSummary = Omit<ArtifactVariant, 'inspection'> & { verdict: FindingLevel | null };

export interface ArtifactSummary extends Omit<Artifact, 'variants'> {
  variants: VariantSummary[];
  /** The worst verdict among the inspected versions; null when none was inspected. */
  verdict: FindingLevel | null;
  activeGrants: number;
  /** Every grant ever given, also expired and revoked ones; zero means never shared with externals. */
  grants: number;
  views: number;
  access: Access;
}

export interface GrantView extends Grant {
  status: GrantStatus;
  lastViewAt: string | null;
  views: number;
  lastInvitationAt: string | null;
}

/** Where an artifact lies, for the breadcrumb: null workspace is the owner's private space. */
export interface ArtifactPlace {
  workspace: { id: string; name: string; memberCount: number; memberEmails: string[]; defaultExpiry: DefaultExpiry } | null;
  /** Folders from the top level of the workspace down to the one the artifact lies in. */
  folders: { id: string; name: string }[];
}

export interface ArtifactDetails {
  artifact: Artifact;
  access: Access;
  place: ArtifactPlace;
  grants: GrantView[];
  views: ViewEvent[];
  invitations: Invitation[];
}

/**
 * Which artifacts a list shows (S-42). mine: in the person's private space. shared: shared with the
 * person one by one (a member entry on the artifact), without what lies in workspaces the person
 * belongs to. all: everything the person may see, for admins every artifact.
 */
export type ListFilter = 'mine' | 'shared' | 'all';

/** A filter, or one level of a workspace: its top level (folderId null) or one folder. */
export type ListPlace = ListFilter | { workspaceId: string; folderId: string | null };

type Right = Exclude<keyof Access, 'owner' | 'level'>;

/**
 * Loads an artifact and checks one right. Without the right to see it, the answer is the same as
 * for an unknown id (not_found), so nobody can probe ids; seeing without the wanted right is forbidden.
 */
export async function requireAccess(
  store: ShareStore, principal: Principal, id: string, right: Right,
): Promise<{ artifact: Artifact; access: Access; workspace: Workspace | undefined }> {
  const artifact = await store.getArtifact(id);
  const workspace = artifact ? await workspaceOf(store, artifact) : undefined;
  const access = artifact ? accessOf(principal, artifact, workspace) : undefined;
  if (!artifact || !access?.view) throw new ShareError('not_found', 'artifact not found');
  if (!access[right]) throw new ShareError('forbidden', `no right to ${right}`);
  return { artifact, access, workspace };
}

/** The workspace an artifact lies in; undefined in a private space. accessOf needs it for the rights. */
export async function workspaceOf(store: ShareStore, artifact: Artifact): Promise<Workspace | undefined> {
  return artifact.workspaceId === null ? undefined : store.getWorkspace(artifact.workspaceId);
}

/** Every artifact with the person's rights on it; the workspaces are read once. Trash included. */
export async function artifactsWithAccess(
  store: ShareStore, principal: Principal,
): Promise<{ artifact: Artifact; access: Access; workspace: Workspace | undefined }[]> {
  const workspaces = new Map((await store.listWorkspaces()).map((workspace) => [workspace.id, workspace]));
  return (await store.listArtifacts()).map((artifact) => {
    const workspace = artifact.workspaceId === null ? undefined : workspaces.get(artifact.workspaceId);
    return { artifact, access: accessOf(principal, artifact, workspace), workspace };
  });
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

/**
 * Whether an artifact the person may see belongs into the list of this place. "mine" is the own
 * private space. "shared" is what was shared with the person one by one: a member entry on an
 * artifact that is neither the person's own nor in a workspace the person belongs to (those are
 * listed in the workspace).
 */
export function inPlace(
  place: ListPlace, principal: Principal, artifact: Artifact, access: Access, workspace: Workspace | undefined,
): boolean {
  if (!access.view) return false;
  if (place === 'all') return true;
  if (place === 'mine') return artifact.workspaceId === null && artifact.ownerEmail === principal.email;
  if (place === 'shared') {
    if (memberOf(artifact, principal.email) === undefined) return false;
    if (artifact.workspaceId === null) return artifact.ownerEmail !== principal.email;
    const inWorkspace = workspace?.members.some((member) => member.email === principal.email) ?? false;
    return !inWorkspace;
  }
  return artifact.workspaceId === place.workspaceId && artifact.folderId === place.folderId;
}

/** updated: last change first (default). title: German title from A to Z, ignoring case and diacritics. */
export type ArtifactSort = 'updated' | 'title';

export interface ListOptions extends PageRequest {
  /**
   * Search text: every word must occur in the German or English title or description or in a file
   * name (domain/search.ts). With a search text a workspace place covers the folder and everything
   * below it (the whole workspace for its top level); without one it is exactly that level.
   */
  q?: string | undefined;
  sort?: ArtifactSort | undefined;
  /** false leaves out deactivated artifacts. */
  includeArchived?: boolean | undefined;
}

/** Where a listed artifact lies, for display: the workspace and the folder names from the top level down. */
export interface ListedPlace {
  workspaceId: string;
  workspaceName: string;
  folders: string[];
}

/** A row of a list or of a search result; place is null in a private space. */
export interface ArtifactHit extends ArtifactSummary {
  place: ListedPlace | null;
}

/** The fields a search looks into. */
export function searchFields(artifact: Artifact): string[] {
  return [artifact.title, artifact.titleEn, artifact.description, artifact.descriptionEn, ...artifact.variants.map((item) => item.fileName)];
}

function positionOf(artifact: Artifact, sort: ArtifactSort): Position {
  return { key: sort === 'title' ? normalizeText(artifact.title) : artifact.updatedAt, id: artifact.id };
}

/**
 * One page of the artifacts outside the trash that the person may see, by place, optionally
 * narrowed by a search text (S-79, S-80). There is no index: every call reads all artifacts and
 * workspaces, keeps what accessOf lets the person see, then matches, sorts and cuts the page here;
 * grants and views are read only for the rows of the page. Rows, total and cursor therefore never
 * contain or count an artifact without the right to view. A workspace the person may not see
 * answers not_found, like an unknown one.
 */
export async function listArtifactsPage(
  deps: AdminDeps, principal: Principal, place: ListPlace = 'all', options: ListOptions = {},
): Promise<Page<ArtifactHit>> {
  const now = deps.clock.now();
  const terms = searchTerms(options.q);
  const sort = options.sort ?? 'updated';
  // Folders a search inside a workspace covers; null means the whole workspace.
  let below: Set<string> | null = null;
  if (typeof place !== 'string') {
    const wanted = await deps.store.getWorkspace(place.workspaceId);
    if (workspaceLevel(principal, wanted) === null) throw new ShareError('not_found', 'workspace not found');
    if (terms.length > 0 && place.folderId !== null) {
      below = new Set(subtreeIds(await deps.store.listFolders(place.workspaceId), place.folderId));
    }
  }
  const visible = (await artifactsWithAccess(deps.store, principal)).filter(({ artifact, access, workspace }) => {
    // The right to view comes first; nothing below ever sees an artifact without it.
    if (artifact.deletedAt !== null || !access.view) return false;
    if (options.includeArchived === false && artifact.archivedAt !== null) return false;
    if (terms.length === 0 || typeof place === 'string') {
      if (!inPlace(place, principal, artifact, access, workspace)) return false;
    } else {
      if (artifact.workspaceId !== place.workspaceId) return false;
      if (below !== null && (artifact.folderId === null || !below.has(artifact.folderId))) return false;
    }
    return matchesSearch(terms, searchFields(artifact));
  });
  const page = paginate(visible, ({ artifact }) => positionOf(artifact, sort), sort, sort === 'title' ? 'asc' : 'desc', options);
  const folders = new Map<string, Folder[]>();
  const items: ArtifactHit[] = [];
  for (const { artifact, access, workspace } of page.items) {
    const grants = await deps.store.listGrantsByArtifact(artifact.id);
    const views = await deps.store.listViewsByArtifact(artifact.id);
    const activeGrants = grants.filter((grant) => grantStatus(grant, now) === 'active').length;
    if (workspace && !folders.has(workspace.id)) folders.set(workspace.id, await deps.store.listFolders(workspace.id));
    const listed: ListedPlace | null = workspace ? {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      folders: folderPath(folders.get(workspace.id) ?? [], artifact.folderId).map((folder) => folder.name),
    } : null;
    items.push({ ...artifact, ...summarize(artifact.variants), activeGrants, grants: grants.length, views: views.length, access, place: listed });
  }
  return { items, nextCursor: page.nextCursor, total: page.total };
}

/** Every artifact of a place in one list, last change first; for callers that need all of them. */
export async function listArtifacts(deps: AdminDeps, principal: Principal, place: ListPlace = 'all'): Promise<ArtifactHit[]> {
  return (await listArtifactsPage(deps, principal, place)).items;
}

export interface ArtifactTexts {
  title: string;
  description: string;
  titleEn?: string;
  descriptionEn?: string;
}

/** Where a new artifact goes: nothing or null is the person's private space. */
export interface NewPlace {
  workspaceId?: string | null | undefined;
  folderId?: string | null | undefined;
}

/**
 * Checks a target for a new or moved artifact: the person needs "edit" in the workspace, and the
 * folder must belong to it. A workspace the person may not see answers not_found.
 */
export async function requireTarget(
  store: ShareStore, principal: Principal, target: NewPlace,
): Promise<{ workspaceId: string | null; folderId: string | null }> {
  const workspaceId = target.workspaceId ?? null;
  const folderId = target.folderId ?? null;
  if (workspaceId === null) {
    if (folderId !== null) throw new ShareError('invalid', 'folders exist only in workspaces');
    return { workspaceId: null, folderId: null };
  }
  const level = workspaceLevel(principal, await store.getWorkspace(workspaceId));
  if (level === null) throw new ShareError('not_found', 'workspace not found');
  if (level !== 'edit') throw new ShareError('forbidden', 'no right to edit in this workspace');
  if (folderId !== null && (await store.getFolder(folderId))?.workspaceId !== workspaceId) {
    throw new ShareError('not_found', 'folder not found');
  }
  return { workspaceId, folderId };
}

/**
 * Every internal person may create artifacts. Without a place it goes into the creator's private
 * space and the creator is the owner; in a workspace it belongs to all members (needs "edit" there).
 */
export async function createArtifact(
  deps: AdminDeps, principal: Principal, input: ArtifactTexts & NewPlace,
): Promise<Artifact> {
  if (!isInternal(principal)) throw new ShareError('forbidden', 'only internal people create artifacts');
  const title = checkedTitle(input.title);
  const target = await requireTarget(deps.store, principal, input);
  const now = deps.clock.now().toISOString();
  const artifact: Artifact = {
    id: deps.ids.id(),
    title,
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
    workspaceId: target.workspaceId,
    folderId: target.folderId,
  };
  await deps.store.putArtifact(artifact);
  await recordActivity(deps, principal, 'artifact_created', artifact);
  return artifact;
}

export function sortVariants(variants: ArtifactVariant[]): ArtifactVariant[] {
  return [...variants].sort((a, b) => VARIANT_KEYS.indexOf(a.key) - VARIANT_KEYS.indexOf(b.key));
}

/**
 * Uploads or replaces the file of one variant (language × device). Existing grants stay; guests
 * see the new file on their next open. Every upload is inspected anew and the report is stored with
 * the variant (domain/inspect.ts); the report informs and never rejects a file. A file that is
 * replaced stays as an earlier file of its variant, the last ten of them (S-73).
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
  const now = deps.clock.now().toISOString();
  await keepCurrentFile(deps, artifact, variant, now, principal.email);
  await deps.store.putFile(artifactId, variant, { contentType, body });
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
  await pruneEarlierFiles(deps.store, artifactId, variant);
  const replaced = artifact.variants.some((item) => item.key === variant);
  await recordActivity(deps, principal, replaced ? 'version_replaced' : 'version_uploaded', updated, { variant, fileName: name });
  return updated;
}

/**
 * Takes a variant out of the artifact. Its file becomes an earlier file of the variant and can be
 * restored, as long as it is among the last ten (S-75); it is gone when the artifact is deleted for good.
 */
export async function removeVariant(
  deps: AdminDeps, principal: Principal, artifactId: string, variant: VariantKey,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
  const removed = artifact.variants.find((item) => item.key === variant);
  if (!removed) throw new ShareError('not_found', 'variant not found');
  const now = deps.clock.now().toISOString();
  await keepCurrentFile(deps, artifact, variant, now, principal.email);
  const updated: Artifact = {
    ...artifact,
    variants: artifact.variants.filter((item) => item.key !== variant),
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  await pruneEarlierFiles(deps.store, artifactId, variant);
  await recordActivity(deps, principal, 'version_removed', updated, { variant, fileName: removed.fileName });
  return updated;
}

const TEXT_FIELDS = ['title', 'description', 'titleEn', 'descriptionEn'] as const;

export async function updateArtifact(
  deps: AdminDeps, principal: Principal, artifactId: string,
  input: Partial<ArtifactTexts> & { archived?: boolean },
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
  const title = input.title === undefined ? artifact.title : checkedTitle(input.title);
  const now = deps.clock.now().toISOString();
  let archivedAt = artifact.archivedAt;
  if (input.archived === true && archivedAt === null) archivedAt = now;
  if (input.archived === false) archivedAt = null;
  const updated: Artifact = {
    ...artifact,
    title,
    description: input.description ?? artifact.description,
    titleEn: input.titleEn ?? artifact.titleEn,
    descriptionEn: input.descriptionEn ?? artifact.descriptionEn,
    archivedAt,
    updatedAt: now,
    updatedBy: principal.email,
  };
  const fields = TEXT_FIELDS.filter((field) => updated[field] !== artifact[field]);
  // A request that changes nothing (a second click, the same texts) leaves the record as it is.
  if (fields.length === 0 && archivedAt === artifact.archivedAt) return artifact;
  await deps.store.putArtifact(updated);
  if (fields.length > 0) await recordActivity(deps, principal, 'artifact_texts_changed', updated, { fields });
  if ((archivedAt === null) !== (artifact.archivedAt === null)) {
    await recordActivity(deps, principal, archivedAt === null ? 'artifact_activated' : 'artifact_deactivated', updated);
  }
  return updated;
}

/**
 * Admins hand an artifact to another internal address (a SQUER address, S-84). The previous owner stays a member with
 * the highest level ("edit"), so nobody loses access by surprise.
 */
export async function changeOwner(deps: AdminDeps, principal: Principal, artifactId: string, email: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  if (!isAdmin(principal)) throw new ShareError('forbidden', 'only admins change the owner');
  if (artifact.workspaceId !== null) throw new ShareError('invalid', 'artifacts in a workspace have no owner');
  const owner = checkedEmail(email);
  if (owner === artifact.ownerEmail) return artifact;
  requireInternalAddress(deps, owner);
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
  await recordActivity(deps, principal, 'owner_changed', updated, { email: owner, from: artifact.ownerEmail });
  return updated;
}

export async function artifactDetails(deps: AdminDeps, principal: Principal, artifactId: string): Promise<ArtifactDetails> {
  const now = deps.clock.now();
  const { artifact, access, workspace } = await requireAccess(deps.store, principal, artifactId, 'view');
  const folders = workspace ? await deps.store.listFolders(workspace.id) : [];
  const insider = workspaceLevel(principal, workspace) !== null;
  const place: ArtifactPlace = {
    workspace: workspace ? {
      id: workspace.id,
      name: workspace.name,
      memberCount: workspace.members.length,
      // Who else belongs to the workspace is shown only to those who belong to it themselves.
      memberEmails: insider ? workspace.members.map((member) => member.email) : [],
      // Preselects the expiry in the share dialog (S-76).
      defaultExpiry: workspace.defaultExpiry,
    } : null,
    folders: folderPath(folders, artifact.folderId).map((folder) => ({ id: folder.id, name: folder.name })),
  };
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
  return { artifact, access, place, grants: grantViews, views, invitations };
}

/**
 * Shares the artifact with the e-mail address of an external person; SQUER addresses are refused,
 * colleagues are members (S-85). There is at most one grant per address and artifact that is not
 * revoked: an active one only gets the new end, an expired one is renewed with it (S-86), so a
 * second request or a second invitation never adds a second grant. A revoked grant stays revoked;
 * after it a new grant is created.
 * The external account is created first if it does not exist yet (externals cannot sign up, S-2);
 * if that fails, nothing is shared.
 * Without an expiry (undefined) the default applies (S-76): that of the workspace the artifact lies
 * in, otherwise the standard of 30 days. An expiry that is given, also null for unlimited, wins.
 */
export async function grantAccess(
  deps: AdminDeps, principal: Principal, artifactId: string, input: { email: string; expiresAt?: string | null | undefined },
): Promise<Grant> {
  const { artifact, workspace } = await requireAccess(deps.store, principal, artifactId, 'share');
  const now = deps.clock.now();
  const email = checkedEmail(input.email);
  requireExternalAddress(deps, email);
  const expiresAt = checkedExpiry(input.expiresAt === undefined ? defaultExpiresAt(workspace?.defaultExpiry, now) : input.expiresAt, now);
  const existing = openGrantFor(await deps.store.listGrantsByArtifact(artifactId), email, now);
  await deps.directory.ensureGuest(email);
  if (existing) {
    if (existing.expiresAt === expiresAt) return existing;
    const updated: Grant = { ...existing, expiresAt };
    await deps.store.putGrant(updated);
    await recordActivity(deps, principal, 'grant_expiry_changed', artifact, { email, from: existing.expiresAt ?? '', to: expiresAt ?? '' });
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
  await recordActivity(deps, principal, 'grant_created', artifact, { email, to: expiresAt ?? '' });
  return grant;
}

export async function changeExpiry(
  deps: AdminDeps, principal: Principal, artifactId: string, grantId: string, expiresAt: string | null,
): Promise<Grant> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'share');
  const grant = await requireGrant(deps.store, artifactId, grantId);
  const now = deps.clock.now();
  if (grant.revokedAt !== null) throw new ShareError('invalid', 'grant is revoked');
  const updated: Grant = { ...grant, expiresAt: checkedExpiry(expiresAt, now) };
  if (updated.expiresAt === grant.expiresAt) return grant;
  await deps.store.putGrant(updated);
  await recordActivity(deps, principal, 'grant_expiry_changed', artifact, {
    email: grant.email, from: grant.expiresAt ?? '', to: updated.expiresAt ?? '',
  });
  return updated;
}

/** Revocation is final; a new grant is needed to share again. */
export async function revokeGrant(deps: AdminDeps, principal: Principal, artifactId: string, grantId: string): Promise<Grant> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'share');
  const grant = await requireGrant(deps.store, artifactId, grantId);
  if (grant.revokedAt !== null) return grant;
  const updated: Grant = { ...grant, revokedAt: deps.clock.now().toISOString(), revokedBy: principal.email };
  await deps.store.putGrant(updated);
  await recordActivity(deps, principal, 'grant_revoked', artifact, { email: grant.email });
  return updated;
}

/**
 * Records an invitation that the signed-in person sent from their own mailbox (Microsoft Graph,
 * delegated Mail.Send, in the browser). The API never sends mail and holds no mail permission.
 */
export async function recordInvitation(
  deps: AdminDeps, principal: Principal, artifactId: string, grantId: string,
): Promise<Invitation> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'share');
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
  await recordActivity(deps, principal, 'invitation_recorded', artifact, { email: grant.email });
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
