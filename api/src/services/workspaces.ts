import { isInternal, workspaceLevel } from '../domain/access.js';
import { ShareError } from '../domain/errors.js';
import { isDefaultExpiry, storedDefaultExpiry } from '../domain/expiry.js';
import { cleanName, MAX_NAME_LENGTH, nameKey } from '../domain/names.js';
import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ArtifactMember, DefaultExpiry, Folder, MemberLevel, Principal, Workspace } from '../domain/types.js';
import { folderNameTaken, folderPath, hasEditor, mayCreateFolder, mayMoveFolder } from '../domain/workspaces.js';
import { artifactsWithAccess, checkedEmail, inPlace, requireAccess, requireInternalAddress, requireTarget, type AdminDeps, type NewPlace } from './admin.js';
import { recordActivity } from './activityLog.js';

/**
 * Workspaces (S-40): shared spaces for internal people with folders. The level of a member in the
 * workspace is the level on everything in it. Members with "edit" and admins manage the workspace:
 * rename, members, folders, moving artifacts in and out. Externals never get anything from here;
 * every function checks through workspaceLevel, which gives them nothing.
 */
export interface FolderView extends Folder {
  /** Artifacts outside the trash that lie directly in this folder. */
  artifacts: number;
}

export interface WorkspaceView extends Workspace {
  /** The person's own level; admins have "edit". */
  level: MemberLevel;
  folders: FolderView[];
  /** Artifacts outside the trash in the whole workspace. */
  artifacts: number;
}

/** Everything the sidebar of the administration area needs, in one answer. */
export interface Sidebar {
  workspaces: WorkspaceView[];
  counts: { mine: number; shared: number; all: number; trash: number };
}

/** The name as it is stored (domain/names.ts): trimmed, single spaces, no control characters, 1 to 80 characters. */
function checkedName(value: string): string {
  const name = cleanName(value, MAX_NAME_LENGTH);
  if (name === null) {
    throw new ShareError('invalid', `name must have 1 to ${MAX_NAME_LENGTH} characters, without line breaks or control characters`, 'name_invalid');
  }
  return name;
}

/**
 * A workspace name exists once among the workspaces the person sees: their own, for admins all
 * (S-87). Compared without case, diacritics and spaces. A workspace the person cannot see is not
 * compared, so the answer never reveals that it exists.
 */
async function requireFreeWorkspaceName(store: ShareStore, principal: Principal, name: string, exceptId?: string): Promise<void> {
  const key = nameKey(name);
  const taken = (await store.listWorkspaces()).some((workspace) =>
    workspace.id !== exceptId && workspaceLevel(principal, workspace) !== null && nameKey(workspace.name) === key);
  if (taken) throw new ShareError('invalid', 'a workspace with this name exists already', 'name_taken');
}

function requireFreeFolderName(folders: readonly Folder[], parentId: string | null, name: string, exceptId?: string): void {
  if (folderNameTaken(folders, parentId, name, exceptId)) {
    throw new ShareError('invalid', 'a folder with this name exists already on this level', 'name_taken');
  }
}

const LAST_EDITOR = ['invalid', 'at least one member with edit must remain', 'last_editor'] as const;

/** Loads a workspace the person belongs to; unknown and foreign ones answer not_found alike. */
async function requireWorkspace(
  store: ShareStore, principal: Principal, id: string, need: 'view' | 'edit',
): Promise<Workspace> {
  const workspace = await store.getWorkspace(id);
  const level = workspaceLevel(principal, workspace);
  if (!workspace || level === null) throw new ShareError('not_found', 'workspace not found');
  if (need === 'edit' && level !== 'edit') throw new ShareError('forbidden', 'no right to edit this workspace');
  return workspace;
}

async function requireFolder(store: ShareStore, workspaceId: string, folderId: string): Promise<Folder> {
  const folder = await store.getFolder(folderId);
  if (!folder || folder.workspaceId !== workspaceId) throw new ShareError('not_found', 'folder not found');
  return folder;
}

/** Workspaces the person belongs to (admins: all) with their folders, and the counts of every list. */
export async function sidebar(deps: AdminDeps, principal: Principal): Promise<Sidebar> {
  const all = await artifactsWithAccess(deps.store, principal);
  const live = all.filter((item) => item.artifact.deletedAt === null);
  const count = (place: 'mine' | 'shared' | 'all') =>
    live.filter((item) => inPlace(place, principal, item.artifact, item.access, item.workspace)).length;
  const workspaces: WorkspaceView[] = [];
  for (const workspace of await deps.store.listWorkspaces()) {
    const level = workspaceLevel(principal, workspace);
    if (level === null) continue;
    const inside = live.filter((item) => item.artifact.workspaceId === workspace.id);
    const folders = (await deps.store.listFolders(workspace.id))
      .map((folder) => ({ ...folder, artifacts: inside.filter((item) => item.artifact.folderId === folder.id).length }))
      .sort((a, b) => a.name.localeCompare(b.name));
    workspaces.push({ ...workspace, level, folders, artifacts: inside.length });
  }
  workspaces.sort((a, b) => a.name.localeCompare(b.name));
  return {
    workspaces,
    counts: {
      mine: count('mine'),
      shared: count('shared'),
      all: count('all'),
      trash: all.filter((item) => item.artifact.deletedAt !== null && item.access.delete).length,
    },
  };
}

/** Every internal person may create a workspace and is then its first member, with "edit". */
export async function createWorkspace(deps: AdminDeps, principal: Principal, name: string): Promise<Workspace> {
  if (!isInternal(principal)) throw new ShareError('forbidden', 'only internal people create workspaces');
  const checked = checkedName(name);
  await requireFreeWorkspaceName(deps.store, principal, checked);
  const now = deps.clock.now().toISOString();
  const workspace: Workspace = {
    id: deps.ids.id(),
    name: checked,
    members: [{ email: principal.email, level: 'edit', addedAt: now, addedBy: principal.email }],
    defaultExpiry: null,
    createdAt: now,
    createdBy: principal.email,
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putWorkspace(workspace);
  await recordActivity(deps, principal, 'workspace_created', { workspaceId: workspace.id }, { name: workspace.name });
  return workspace;
}

async function save(deps: AdminDeps, principal: Principal, workspace: Workspace, changes: Partial<Workspace>): Promise<Workspace> {
  const updated: Workspace = { ...workspace, ...changes, updatedAt: deps.clock.now().toISOString(), updatedBy: principal.email };
  await deps.store.putWorkspace(updated);
  return updated;
}

export async function renameWorkspace(deps: AdminDeps, principal: Principal, id: string, name: string): Promise<Workspace> {
  const workspace = await requireWorkspace(deps.store, principal, id, 'edit');
  const checked = checkedName(name);
  if (checked === workspace.name) return workspace;
  await requireFreeWorkspaceName(deps.store, principal, checked, id);
  const updated = await save(deps, principal, workspace, { name: checked });
  await recordActivity(deps, principal, 'workspace_renamed', { workspaceId: id }, { from: workspace.name, to: updated.name });
  return updated;
}

/**
 * Sets the default expiry of new external grants for artifacts in this workspace (S-76): days,
 * "unlimited" or null for the standard. Members with "edit" and admins. Existing grants keep
 * their expiry; the default only preselects, a single grant may still get any other expiry.
 */
export async function setWorkspaceDefaultExpiry(
  deps: AdminDeps, principal: Principal, id: string, defaultExpiry: DefaultExpiry,
): Promise<Workspace> {
  const workspace = await requireWorkspace(deps.store, principal, id, 'edit');
  if (!isDefaultExpiry(defaultExpiry)) throw new ShareError('invalid', 'default expiry must be 1 to 730 days, unlimited or null', 'expiry_invalid');
  if (defaultExpiry === workspace.defaultExpiry) return workspace;
  const updated = await save(deps, principal, workspace, { defaultExpiry });
  await recordActivity(deps, principal, 'workspace_default_expiry_changed', { workspaceId: id }, {
    from: storedDefaultExpiry(workspace.defaultExpiry), to: storedDefaultExpiry(updated.defaultExpiry),
  });
  return updated;
}

/**
 * Deletes a workspace only when no artifact lies in it; artifacts in the trash count, so nothing
 * can lose its place while it is still restorable. Its (then empty) folders and its activity log
 * go with it (S-72): the person deletes the workspace, the system deletes nothing by itself.
 */
export async function deleteWorkspace(deps: AdminDeps, principal: Principal, id: string): Promise<void> {
  await requireWorkspace(deps.store, principal, id, 'edit');
  const used = (await deps.store.listArtifacts()).some((artifact) => artifact.workspaceId === id);
  if (used) throw new ShareError('invalid', 'workspace is not empty', 'not_empty');
  for (const folder of await deps.store.listFolders(id)) await deps.store.deleteFolder(folder.id);
  await deps.store.deleteActivity({ type: 'workspace', id });
  await deps.store.deleteWorkspace(id);
}

/**
 * Adds a member or changes the level of one. At least one member with "edit" must remain. New
 * members are SQUER addresses only (S-84), in the portal and in the connector alike; somebody who
 * is a member already can get another level whatever the address, so old entries can be cleaned up.
 * mode "add" refuses an address that is a member already, "change" one that is not; the connector
 * uses them so that a typo never adds somebody by accident. The right is checked first in any mode.
 */
export async function setWorkspaceMember(
  deps: AdminDeps, principal: Principal, id: string, input: { email: string; level: MemberLevel },
  mode: 'set' | 'add' | 'change' = 'set',
): Promise<Workspace> {
  const workspace = await requireWorkspace(deps.store, principal, id, 'edit');
  const email = checkedEmail(input.email);
  const existing = workspace.members.find((member) => member.email === email);
  if (mode === 'add' && existing) throw new ShareError('invalid', 'already a member; change the level instead', 'already_member');
  if (mode === 'change' && !existing) throw new ShareError('not_found', 'member not found');
  if (!existing) requireInternalAddress(deps, email);
  if (existing?.level === input.level) return workspace;
  const member: ArtifactMember = {
    email,
    level: input.level,
    addedAt: existing?.addedAt ?? deps.clock.now().toISOString(),
    addedBy: existing?.addedBy ?? principal.email,
  };
  const members = existing
    ? workspace.members.map((item) => (item.email === email ? member : item))
    : [...workspace.members, member];
  if (!hasEditor(members)) throw new ShareError(...LAST_EDITOR);
  const updated = await save(deps, principal, workspace, { members });
  if (!existing) await recordActivity(deps, principal, 'workspace_member_added', { workspaceId: id }, { email, to: member.level });
  else await recordActivity(deps, principal, 'workspace_member_changed', { workspaceId: id }, { email, from: existing.level, to: member.level });
  return updated;
}

export async function removeWorkspaceMember(deps: AdminDeps, principal: Principal, id: string, email: string): Promise<Workspace> {
  const workspace = await requireWorkspace(deps.store, principal, id, 'edit');
  const wanted = checkedEmail(email);
  const existing = workspace.members.find((member) => member.email === wanted);
  if (!existing) throw new ShareError('not_found', 'member not found');
  const members = workspace.members.filter((member) => member.email !== wanted);
  if (!hasEditor(members)) throw new ShareError(...LAST_EDITOR);
  const updated = await save(deps, principal, workspace, { members });
  await recordActivity(deps, principal, 'workspace_member_removed', { workspaceId: id }, { email: wanted, from: existing.level });
  return updated;
}

export async function createFolder(
  deps: AdminDeps, principal: Principal, workspaceId: string, input: { name: string; parentId?: string | null | undefined },
): Promise<Folder> {
  await requireWorkspace(deps.store, principal, workspaceId, 'edit');
  const parentId = input.parentId ?? null;
  const name = checkedName(input.name);
  const folders = await deps.store.listFolders(workspaceId);
  if (!mayCreateFolder(folders, parentId)) {
    throw new ShareError('invalid', 'parent folder not found or nested too deep', 'folder_target');
  }
  requireFreeFolderName(folders, parentId, name);
  const folder: Folder = {
    id: deps.ids.id(),
    workspaceId,
    parentId,
    name,
    createdAt: deps.clock.now().toISOString(),
    createdBy: principal.email,
  };
  await deps.store.putFolder(folder);
  await recordActivity(deps, principal, 'folder_created', { workspaceId }, { name: folder.name });
  return folder;
}

/**
 * A place as text for the activity log: "Workspace › Folder › Subfolder", "" for a private space.
 * Names, not ids, so the entry stays readable after a folder is renamed or deleted.
 */
async function placeLabel(store: ShareStore, workspaceId: string | null, folderId: string | null, withWorkspace = true): Promise<string> {
  if (workspaceId === null) return '';
  const names = folderPath(await store.listFolders(workspaceId), folderId).map((folder) => folder.name);
  if (withWorkspace) names.unshift((await store.getWorkspace(workspaceId))?.name ?? '');
  return names.join(' › ');
}

/** Renames a folder and/or moves it under another folder of the same workspace (null: top level). */
export async function updateFolder(
  deps: AdminDeps, principal: Principal, workspaceId: string, folderId: string,
  input: { name?: string | undefined; parentId?: string | null | undefined },
): Promise<Folder> {
  await requireWorkspace(deps.store, principal, workspaceId, 'edit');
  const folder = await requireFolder(deps.store, workspaceId, folderId);
  const parentId = input.parentId === undefined ? folder.parentId : input.parentId;
  const name = input.name === undefined ? folder.name : checkedName(input.name);
  if (parentId === folder.parentId && name === folder.name) return folder;
  const folders = await deps.store.listFolders(workspaceId);
  if (parentId !== folder.parentId && !mayMoveFolder(folders, folderId, parentId)) {
    throw new ShareError('invalid', 'a folder cannot move into itself, into its subfolders or too deep', 'folder_target');
  }
  // The name must be free where the folder ends up: on its level after a rename, on the new one after a move.
  requireFreeFolderName(folders, parentId, name, folderId);
  const updated: Folder = { ...folder, parentId, name };
  await deps.store.putFolder(updated);
  if (updated.name !== folder.name) {
    await recordActivity(deps, principal, 'folder_renamed', { workspaceId }, { from: folder.name, to: updated.name });
  }
  if (updated.parentId !== folder.parentId) {
    await recordActivity(deps, principal, 'folder_moved', { workspaceId }, async () => ({
      name: updated.name,
      from: await placeLabel(deps.store, workspaceId, folder.parentId, false),
      to: await placeLabel(deps.store, workspaceId, updated.parentId, false),
    }));
  }
  return updated;
}

/**
 * Deletes a folder only when it is empty: no subfolder and no artifact outside the trash. Artifacts
 * of this folder that are in the trash stay there and lose only the folder, so restoring one brings
 * it back at the top level of the workspace.
 */
export async function deleteFolder(deps: AdminDeps, principal: Principal, workspaceId: string, folderId: string): Promise<void> {
  await requireWorkspace(deps.store, principal, workspaceId, 'edit');
  const folder = await requireFolder(deps.store, workspaceId, folderId);
  const folders = await deps.store.listFolders(workspaceId);
  const inside = (await deps.store.listArtifacts()).filter((artifact) => artifact.folderId === folderId);
  if (folders.some((folder) => folder.parentId === folderId) || inside.some((artifact) => artifact.deletedAt === null)) {
    throw new ShareError('invalid', 'folder is not empty', 'not_empty');
  }
  for (const artifact of inside) await deps.store.putArtifact({ ...artifact, folderId: null });
  await deps.store.deleteFolder(folderId);
  await recordActivity(deps, principal, 'folder_deleted', { workspaceId }, { name: folder.name });
}

/**
 * Moves an artifact between a private space and a workspace, or between folders (S-41). Needs
 * "edit" on the artifact and "edit" in every workspace involved: the one it leaves and the one it
 * enters. External grants and single members stay on the artifact.
 * Into a workspace: the previous owner, if somebody else moves it, stays a single member with
 * "edit" so nobody loses access by surprise. Out of a workspace it lands in the private space of
 * the person who moves it, who becomes the owner. Between two private spaces nothing moves here;
 * that is a change of owner (services/admin.ts).
 */
export async function moveArtifact(deps: AdminDeps, principal: Principal, artifactId: string, to: NewPlace): Promise<Artifact> {
  const { artifact, workspace } = await requireAccess(deps.store, principal, artifactId, 'edit');
  if (artifact.workspaceId !== null && workspaceLevel(principal, workspace) !== 'edit') {
    throw new ShareError('forbidden', 'no right to move artifacts out of this workspace');
  }
  const target = await requireTarget(deps.store, principal, to);
  const now = deps.clock.now().toISOString();
  let { ownerEmail, members } = artifact;
  if (target.workspaceId === null) {
    if (artifact.workspaceId === null) throw new ShareError('invalid', 'artifact already lies in a private space');
    ownerEmail = principal.email;
    members = members.filter((member) => member.email !== principal.email);
  } else if (artifact.workspaceId === null && ownerEmail !== principal.email) {
    const previous: ArtifactMember = { email: ownerEmail, level: 'edit', addedAt: now, addedBy: principal.email };
    members = [...members.filter((member) => member.email !== ownerEmail), previous];
  }
  const updated: Artifact = {
    ...artifact, ...target, ownerEmail, members, updatedAt: now, updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  await recordActivity(deps, principal, 'artifact_moved', updated, async () => ({
    from: await placeLabel(deps.store, artifact.workspaceId, artifact.folderId),
    to: await placeLabel(deps.store, updated.workspaceId, updated.folderId),
  }));
  return updated;
}
