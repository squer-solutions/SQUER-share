import { TICKET_REDEEM_WINDOW_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { sortEarlierFiles, variantOf, type EarlierFile } from '../domain/fileHistory.js';
import type { Artifact, Principal } from '../domain/types.js';
import type { VariantKey } from '../domain/variants.js';
import { requireAccess, sortVariants, type AdminDeps } from './admin.js';
import { recordActivity } from './activityLog.js';
import { keepCurrentFile, pruneEarlierFiles } from './earlierFiles.js';

/**
 * History of the files of an artifact (S-73, S-74): list, restore and preview of earlier files.
 * Everything here needs the right "edit" (accessOf); without "view" the answer is not_found, as
 * everywhere. Externals never reach it and never get an earlier file: they always see the current one.
 */

/** The earlier files of all variants, or of one, the most recently replaced first. */
export async function listEarlierFiles(
  deps: AdminDeps, principal: Principal, artifactId: string, variant?: VariantKey,
): Promise<EarlierFile[]> {
  await requireAccess(deps.store, principal, artifactId, 'edit');
  const entries = sortEarlierFiles(await deps.store.listEarlierFiles(artifactId));
  return variant === undefined ? entries : entries.filter((entry) => entry.key === variant);
}

async function requireEarlierFile(deps: AdminDeps, artifactId: string, earlierFileId: string): Promise<EarlierFile> {
  const entry = await deps.store.getEarlierFile(artifactId, earlierFileId);
  if (!entry) throw new ShareError('not_found', 'earlier file not found');
  return entry;
}

/**
 * Makes an earlier file the current one of its variant again. The file that was current until now
 * moves into the history, so restoring can itself be undone; the restored entry leaves the history.
 * Recipients see the restored file at their next open. The report of its upload stays as it was.
 */
export async function restoreEarlierFile(
  deps: AdminDeps, principal: Principal, artifactId: string, earlierFileId: string,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'edit');
  const entry = await requireEarlierFile(deps, artifactId, earlierFileId);
  const file = await deps.store.getEarlierFileContent(artifactId, entry.id);
  if (!file) throw new ShareError('not_found', 'earlier file not found');
  const now = deps.clock.now().toISOString();
  await keepCurrentFile(deps, artifact, entry.key, now, principal.email);
  await deps.store.putFile(artifactId, entry.key, { contentType: entry.contentType, body: file.body });
  const updated: Artifact = {
    ...artifact,
    variants: sortVariants([...artifact.variants.filter((item) => item.key !== entry.key), variantOf(entry, now, principal.email)]),
    updatedAt: now,
    updatedBy: principal.email,
  };
  await deps.store.putArtifact(updated);
  await deps.store.deleteEarlierFile(artifactId, entry.id);
  await pruneEarlierFiles(deps.store, artifactId, entry.key);
  await recordActivity(deps, principal, 'version_restored', updated, { variant: entry.key, fileName: entry.fileName });
  return updated;
}

export interface EarlierFilePreview {
  contentUrl: string;
  contentType: string;
  variant: VariantKey;
}

/**
 * One-time ticket for an earlier file, for the frame of the portal (S-74). The same content host,
 * sandbox and ticket rules as for every file (S-31); the ticket names the earlier file, and the
 * content host delivers it only on a preview ticket (services/content.ts).
 */
export async function previewEarlierFile(
  deps: AdminDeps & { contentBaseUrl: string }, principal: Principal, artifactId: string, earlierFileId: string,
): Promise<EarlierFilePreview> {
  await requireAccess(deps.store, principal, artifactId, 'edit');
  const entry = await requireEarlierFile(deps, artifactId, earlierFileId);
  const token = deps.ids.token();
  const expiresAt = new Date(deps.clock.now().getTime() + TICKET_REDEEM_WINDOW_MS).toISOString();
  await deps.store.putTicket({
    token, artifactId, purpose: 'preview', variant: entry.key, email: principal.email, expiresAt, firstUsedAt: null,
    earlierFileId: entry.id,
  });
  return { contentUrl: `${deps.contentBaseUrl}/api/content/${token}`, contentType: entry.contentType, variant: entry.key };
}
