import type { ArtifactMember, Folder } from './types.js';

/** A workspace always keeps at least one member with "edit", so somebody can manage it (S-40). */
export function hasEditor(members: readonly ArtifactMember[]): boolean {
  return members.some((member) => member.level === 'edit');
}

/** Folders from the top level down to this one; empty for null or an unknown folder. Stops at cycles. */
export function folderPath(folders: readonly Folder[], folderId: string | null): Folder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path: Folder[] = [];
  let current = folderId === null ? undefined : byId.get(folderId);
  while (current && !path.includes(current)) {
    path.unshift(current);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return path;
}

/** The folder and everything below it. */
export function subtreeIds(folders: readonly Folder[], folderId: string): string[] {
  const result = [folderId];
  for (let index = 0; index < result.length; index += 1) {
    for (const folder of folders) {
      if (folder.parentId === result[index] && !result.includes(folder.id)) result.push(folder.id);
    }
  }
  return result;
}

/** Deepest allowed nesting; keeps the tree in the sidebar readable. */
export const MAX_FOLDER_DEPTH = 5;

/** How many levels the folder and its subfolders span: 1 without subfolders. */
function height(folders: readonly Folder[], folderId: string): number {
  const ids = subtreeIds(folders, folderId);
  return Math.max(...ids.map((id) => folderPath(folders, id).length)) - folderPath(folders, folderId).length + 1;
}

/**
 * Whether a folder may get this parent: not itself and none of its own descendants (otherwise the
 * tree would contain a cycle and the folder would vanish from every list), and not deeper than
 * MAX_FOLDER_DEPTH. The parent must be a folder of the same list.
 */
export function mayMoveFolder(folders: readonly Folder[], folderId: string, parentId: string | null): boolean {
  if (parentId === null) return true;
  const parents = folderPath(folders, parentId);
  if (parents.length === 0 || parents.some((folder) => folder.id === folderId)) return false;
  return parents.length + height(folders, folderId) <= MAX_FOLDER_DEPTH;
}

/** Whether a new folder may be created under this parent. */
export function mayCreateFolder(folders: readonly Folder[], parentId: string | null): boolean {
  if (parentId === null) return true;
  const depth = folderPath(folders, parentId).length;
  return depth > 0 && depth < MAX_FOLDER_DEPTH;
}

/** Used when the Function App sets no INTERNAL_DOMAINS; the same standard as the sign-in page (S-60). */
export const DEFAULT_INTERNAL_DOMAINS: readonly string[] = ['squer.io'];

/**
 * Whether a normalized address belongs to one of the internal mail domains: the exact domain only,
 * no subdomain. This is input hygiene for new workspace members in the connector (S-78), not a
 * right: rights come only from the sign-in through the SQUER tenant (domain/access.ts).
 */
export function isInternalAddress(email: string, domains: readonly string[]): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return false;
  return domains.includes(email.slice(at + 1));
}
