import type { Artifact, FolderView, MemberLevel, WorkspaceView } from './types.js';

/** What the artifact list shows: a private space, a filter, the trash, or one level of a workspace. */
export type Place =
  | { kind: 'mine' }
  | { kind: 'shared' }
  | { kind: 'all' }
  | { kind: 'trash' }
  | { kind: 'workspace'; workspaceId: string; folderId: string | null };

/** Sub-views of the artifact page; without one it shows the preview. */
export type ArtifactView = 'edit' | 'share' | 'history';

const VIEW_PATH: Record<ArtifactView, string> = { edit: 'bearbeiten', share: 'teilen', history: 'verlauf' };

export function placePath(place: Place): string {
  if (place.kind === 'mine') return '/admin';
  if (place.kind === 'shared') return '/admin/geteilt';
  if (place.kind === 'all') return '/admin/alle';
  if (place.kind === 'trash') return '/admin/papierkorb';
  return place.folderId ? `/admin/w/${place.workspaceId}/o/${place.folderId}` : `/admin/w/${place.workspaceId}`;
}

export function artifactPath(id: string, view?: ArtifactView): string {
  return view ? `/admin/a/${id}/${VIEW_PATH[view]}` : `/admin/a/${id}`;
}

export function samePlace(a: Place, b: Place): boolean {
  return placePath(a) === placePath(b);
}

/** Folders from the top level down to this one; empty for null or an unknown folder. */
export function folderTrail<T extends { id: string; parentId: string | null }>(folders: readonly T[], folderId: string | null): T[] {
  const trail: T[] = [];
  let current = folders.find((folder) => folder.id === folderId);
  while (current && !trail.includes(current)) {
    trail.unshift(current);
    const parentId: string | null = current.parentId;
    current = folders.find((folder) => folder.id === parentId);
  }
  return trail;
}

export interface TreeEntry {
  folder: FolderView;
  depth: number;
}

/** The folders of a workspace in the order of a tree, each with its depth (0 = top level). */
export function folderTree(folders: readonly FolderView[], parentId: string | null = null, depth = 0): TreeEntry[] {
  if (depth > 20) return [];
  return folders
    .filter((folder) => folder.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((folder) => [{ folder, depth }, ...folderTree(folders, folder.id, depth + 1)]);
}

/** A folder may move anywhere in its workspace except into itself or below itself. */
export function folderTargets(folders: readonly FolderView[], folderId: string): TreeEntry[] {
  return folderTree(folders).filter((entry) => !folderTrail(folders, entry.folder.id).some((item) => item.id === folderId));
}

/** One status instead of an archive (S-44). */
export type ArtifactStatus = 'trash' | 'inactive' | 'draft' | 'active';

/**
 * trash: in the trash. inactive: deactivated, externals do not see it. draft: no file yet, or never
 * shared with anybody (no grant ever, no single member, not in a workspace). active: everything else.
 */
export function statusOf(artifact: Pick<Artifact, 'deletedAt' | 'archivedAt' | 'variants' | 'members' | 'workspaceId'>, grants: number): ArtifactStatus {
  if (artifact.deletedAt !== null) return 'trash';
  if (artifact.archivedAt !== null) return 'inactive';
  if (artifact.variants.length === 0) return 'draft';
  if (grants === 0 && artifact.members.length === 0 && artifact.workspaceId === null) return 'draft';
  return 'active';
}

/** Two letters for an avatar from an address: "anna.kollegin@squer.io" gives "AK", "eva@…" gives "EV". */
export function initials(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter((part) => part !== '');
  const first = parts[0] ?? '';
  const second = parts.length > 1 ? parts[parts.length - 1] ?? '' : '';
  const letters = second !== '' ? `${first.charAt(0)}${second.charAt(0)}` : first.slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** A readable name from an address: "anna.kollegin@squer.io" gives "Anna Kollegin". */
export function displayName(email: string): string {
  const local = email.split('@')[0] ?? email;
  const words = local.split(/[._]+/).filter((part) => part !== '');
  if (words.length === 0) return email;
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/** A stable colour index (0–5) per address, so the same person always has the same avatar colour. */
export function avatarTone(email: string): number {
  let sum = 0;
  for (const char of email) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return sum % 6;
}

/** Whether the person may move an artifact: edit on it, and edit in the workspace it lies in. */
export function mayMove(artifact: Pick<Artifact, 'workspaceId'>, edit: boolean, workspaces: readonly WorkspaceView[]): boolean {
  if (!edit) return false;
  if (artifact.workspaceId === null) return workspaces.some((workspace) => workspace.level === 'edit');
  return workspaces.find((workspace) => workspace.id === artifact.workspaceId)?.level === 'edit';
}

export const LEVEL_RANK: Record<MemberLevel, number> = { read: 1, share: 2, edit: 3 };

/** The icon of an artifact from the type of its first file. */
export function fileKind(contentType: string | undefined): 'html' | 'pdf' | 'image' | 'none' {
  if (!contentType) return 'none';
  if (contentType.startsWith('text/html')) return 'html';
  if (contentType.startsWith('application/pdf')) return 'pdf';
  return 'image';
}
