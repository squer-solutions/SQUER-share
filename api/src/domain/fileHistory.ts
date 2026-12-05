/**
 * History of the files of an artifact (S-73). Replacing or removing the file of a variant keeps it
 * as an "earlier file"; restoring makes an earlier file the current one again. Pure rules, no storage.
 */
import type { ArtifactVariant, Inspection } from './types.js';
import { VARIANT_KEYS, type VariantKey } from './variants.js';

/** Earlier files kept per variant; an upload beyond that removes the oldest (S-73). */
export const MAX_EARLIER_FILES = 10;

/** A file that was the current one of a variant before. Recipients never get it. */
export interface EarlierFile {
  id: string;
  artifactId: string;
  key: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  /** Report of its upload; missing on files uploaded before the check existed. */
  inspection?: Inspection;
  /** When and by whom it stopped being the current file (replaced, removed, or another one restored). */
  replacedAt: string;
  replacedBy: string;
}

/** The history entry for a file that stops being the current one now. */
export function earlierFileOf(
  artifactId: string, variant: ArtifactVariant, id: string, replacedAt: string, replacedBy: string,
): EarlierFile {
  const entry: EarlierFile = {
    id, artifactId, key: variant.key, fileName: variant.fileName, contentType: variant.contentType,
    sizeBytes: variant.sizeBytes, uploadedAt: variant.uploadedAt, uploadedBy: variant.uploadedBy, replacedAt, replacedBy,
  };
  return variant.inspection ? { ...entry, inspection: variant.inspection } : entry;
}

/** The variant an earlier file becomes when it is restored. Upload time and person stay those of the file. */
export function variantOf(entry: EarlierFile, restoredAt: string, restoredBy: string): ArtifactVariant {
  const variant: ArtifactVariant = {
    key: entry.key, fileName: entry.fileName, contentType: entry.contentType, sizeBytes: entry.sizeBytes,
    uploadedAt: entry.uploadedAt, uploadedBy: entry.uploadedBy, restoredAt, restoredBy,
  };
  return entry.inspection ? { ...variant, inspection: entry.inspection } : variant;
}

/** Since when recipients get this file: its upload, or the later moment it was restored. */
export function currentSince(variant: Pick<ArtifactVariant, 'uploadedAt' | 'restoredAt'>): string {
  return variant.restoredAt !== undefined && variant.restoredAt > variant.uploadedAt ? variant.restoredAt : variant.uploadedAt;
}

function newestFirst(a: EarlierFile, b: EarlierFile): number {
  return b.replacedAt.localeCompare(a.replacedAt) || b.uploadedAt.localeCompare(a.uploadedAt) || b.id.localeCompare(a.id);
}

/** In the order of the variants, within one variant the most recently replaced first. */
export function sortEarlierFiles(entries: readonly EarlierFile[]): EarlierFile[] {
  return [...entries].sort((a, b) => VARIANT_KEYS.indexOf(a.key) - VARIANT_KEYS.indexOf(b.key) || newestFirst(a, b));
}

/** The earlier files of one variant beyond the newest MAX_EARLIER_FILES: these are removed. */
export function overCap(entries: readonly EarlierFile[], key: VariantKey, cap = MAX_EARLIER_FILES): EarlierFile[] {
  return entries.filter((entry) => entry.key === key).sort(newestFirst).slice(cap);
}
