import type { Artifact } from './types.js';

/** Days an artifact stays in the trash before it is deleted for good (Johannes, 04.12.2026). */
export const TRASH_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** When an artifact deleted at this moment is deleted for good. */
export function purgeAt(deletedAt: string): string {
  return new Date(new Date(deletedAt).getTime() + TRASH_RETENTION_DAYS * DAY_MS).toISOString();
}

/** True once the retention has passed; never for artifacts outside the trash. */
export function isPurgeDue(artifact: Artifact, now: Date): boolean {
  if (artifact.deletedAt === null) return false;
  return new Date(purgeAt(artifact.deletedAt)).getTime() <= now.getTime();
}
