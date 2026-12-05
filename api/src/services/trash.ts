import { ShareError } from '../domain/errors.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import { isPurgeDue, purgeAt } from '../domain/trash.js';
import type { Artifact, Principal } from '../domain/types.js';
import { artifactsWithAccess, requireAccess, type AdminDeps } from './admin.js';
import { recordActivity } from './activityLog.js';

/**
 * Trash (Johannes, 04.12.2026): "delete" moves an artifact here. Externals lose access at once,
 * also with tickets already issued (services/content.ts). Owner, members with edit and admins can
 * restore it for 30 days; then the daily timer (functions/purge.ts) deletes it for good.
 */
export interface TrashItem extends Artifact {
  purgeAt: string;
}

export async function moveToTrash(deps: AdminDeps, principal: Principal, artifactId: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'delete');
  if (artifact.deletedAt !== null) return artifact;
  const updated: Artifact = { ...artifact, deletedAt: deps.clock.now().toISOString(), deletedBy: principal.email };
  await deps.store.putArtifact(updated);
  await recordActivity(deps, principal, 'artifact_trashed', updated);
  return updated;
}

export async function restoreFromTrash(deps: AdminDeps, principal: Principal, artifactId: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'delete');
  if (artifact.deletedAt === null) throw new ShareError('invalid', 'artifact is not in the trash');
  // A folder deleted in the meantime: the artifact comes back at the top level of its workspace.
  const folder = artifact.folderId === null ? undefined : await deps.store.getFolder(artifact.folderId);
  const updated: Artifact = {
    ...artifact, deletedAt: null, deletedBy: null, folderId: folder ? artifact.folderId : null,
    updatedAt: deps.clock.now().toISOString(), updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  await recordActivity(deps, principal, 'artifact_restored', updated);
  return updated;
}

/** Artifacts in the trash that the person may restore, the soonest final deletion first. */
export async function listTrash(deps: AdminDeps, principal: Principal): Promise<TrashItem[]> {
  return (await artifactsWithAccess(deps.store, principal))
    .filter(({ artifact, access }) => artifact.deletedAt !== null && access.delete)
    .map(({ artifact }) => ({ ...artifact, purgeAt: purgeAt(artifact.deletedAt ?? '') }))
    .sort((a, b) => a.purgeAt.localeCompare(b.purgeAt));
}

/**
 * Deletes for good every artifact whose 30 days in the trash have passed: files with all versions
 * and all earlier files (S-73), tickets, views, invitations, grants, its activity log and, last, the
 * record itself, so a failed run is repeated the next day. Returns the ids deleted.
 */
export async function purgeExpiredTrash(store: ShareStore, clock: Clock): Promise<string[]> {
  const now = clock.now();
  const due = (await store.listArtifacts()).filter((artifact) => isPurgeDue(artifact, now));
  for (const artifact of due) {
    await store.deleteFiles(artifact.id);
    await store.deleteEarlierFilesByArtifact(artifact.id);
    await store.deleteTicketsByArtifact(artifact.id);
    await store.deleteViewsByArtifact(artifact.id);
    await store.deleteInvitationsByArtifact(artifact.id);
    await store.deleteGrantsByArtifact(artifact.id);
    await store.deleteActivity({ type: 'artifact', id: artifact.id });
    await store.deleteArtifact(artifact.id);
  }
  return due.map((artifact) => artifact.id);
}
