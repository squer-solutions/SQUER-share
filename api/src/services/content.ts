import { isDirectNavigation, ticketState } from '../domain/content.js';
import { isGrantActive } from '../domain/grants.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import type { StoredFile } from '../domain/types.js';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

/**
 * Resolves a ticket to the file of its variant. A ticket is delivered once: the first delivery must
 * happen within its redeem window and marks it as used; after that only the short grace period
 * counts (S-31, domain/content.ts). For guests the grant is checked again, so a revocation, an
 * archived artifact or one in the trash takes effect at once, also for tickets issued before. Preview
 * tickets are only issued to internal people who may see the artifact (services/admin.ts) and
 * skip the grant check. Only a request that gets the file uses the ticket up.
 */
export async function fileForTicket(store: ShareStore, clock: Clock, token: string): Promise<StoredFile | undefined> {
  if (!TOKEN_PATTERN.test(token)) return undefined;
  const now = clock.now();
  const ticket = await store.getTicket(token);
  if (!ticket || ticketState(ticket, now) === 'dead') return undefined;
  const artifact = await store.getArtifact(ticket.artifactId);
  if (!artifact) return undefined;
  const earlierFileId = ticket.earlierFileId;
  if (earlierFileId !== undefined) {
    // An earlier file (S-74) goes only to an internal person with "edit", who gets a preview ticket
    // (services/fileHistory.ts); never on a guest's ticket and not for an artifact in the trash.
    if (ticket.purpose !== 'preview' || artifact.deletedAt !== null) return undefined;
  } else if (!artifact.variants.some((variant) => variant.key === ticket.variant)) return undefined;
  if (ticket.purpose === 'view') {
    if (artifact.archivedAt !== null || artifact.deletedAt !== null) return undefined;
    const grants = await store.listGrantsByArtifact(ticket.artifactId);
    if (!grants.some((grant) => grant.email === ticket.email && isGrantActive(grant, now))) return undefined;
  }
  const file = earlierFileId !== undefined
    ? await store.getEarlierFileContent(ticket.artifactId, earlierFileId)
    : await store.getFile(ticket.artifactId, ticket.variant);
  if (!file) return undefined;
  // The store decides which request was first; the grace period counts from that one, also for a
  // request that lost the race or read the ticket before another one marked it.
  const firstUsedAt = await store.markTicketUsed(token, now.toISOString());
  if (firstUsedAt === undefined || ticketState({ ...ticket, firstUsedAt }, now) === 'dead') return undefined;
  return file;
}

export type Delivery = { outcome: 'direct' } | { outcome: 'gone' } | { outcome: 'file'; file: StoredFile };

/**
 * What the content host answers. A top-level navigation (Sec-Fetch-Dest: document) gets nothing and
 * the store is not touched, so the ticket stays unused for the frame of the portal.
 */
export async function deliver(
  store: ShareStore, clock: Clock, token: string, secFetchDest: string | null | undefined,
): Promise<Delivery> {
  if (isDirectNavigation(secFetchDest)) return { outcome: 'direct' };
  const file = await fileForTicket(store, clock, token);
  return file ? { outcome: 'file', file } : { outcome: 'gone' };
}
