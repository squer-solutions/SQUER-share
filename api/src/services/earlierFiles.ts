import { earlierFileOf, overCap } from '../domain/fileHistory.js';
import type { Ids, ShareStore } from '../domain/ports.js';
import type { Artifact } from '../domain/types.js';
import type { VariantKey } from '../domain/variants.js';

/**
 * Keeps the current file of a variant as an earlier file, before it is replaced, removed or another
 * one is restored (S-73). Does nothing when the variant has no file. The copy is written before the
 * current file changes: if a later step fails, the history holds one file too many, never one too few.
 */
export async function keepCurrentFile(
  deps: { store: ShareStore; ids: Ids }, artifact: Artifact, key: VariantKey, at: string, by: string,
): Promise<void> {
  const variant = artifact.variants.find((item) => item.key === key);
  if (!variant) return;
  const file = await deps.store.getFile(artifact.id, key);
  if (!file) return;
  const entry = earlierFileOf(artifact.id, variant, deps.ids.id(), at, by);
  await deps.store.putEarlierFile(entry, { contentType: variant.contentType, body: file.body });
}

/**
 * Removes the earlier files of one variant beyond the last ten, record and file. This is the
 * consequence of the upload, removal or restore that just added one, not a job of its own (S-73).
 */
export async function pruneEarlierFiles(store: ShareStore, artifactId: string, key: VariantKey): Promise<void> {
  for (const entry of overCap(await store.listEarlierFiles(artifactId), key)) {
    await store.deleteEarlierFile(artifactId, entry.id);
  }
}
