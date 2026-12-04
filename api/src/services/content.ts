import { isGrantActive } from '../domain/grants.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import type { StoredFile } from '../domain/types.js';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

/**
 * Resolves a ticket to the file of its variant. For guests the grant is checked again, so a
 * revocation or an archived artifact takes effect at once, also for tickets issued before. Preview
 * tickets are only issued to share_admin (services/admin.ts) and skip the grant check.
 */
export async function fileForTicket(store: ShareStore, clock: Clock, token: string): Promise<StoredFile | undefined> {
  if (!TOKEN_PATTERN.test(token)) return undefined;
  const now = clock.now();
  const ticket = await store.getTicket(token);
  if (!ticket || new Date(ticket.expiresAt).getTime() <= now.getTime()) return undefined;
  const artifact = await store.getArtifact(ticket.artifactId);
  if (!artifact || !artifact.variants.some((variant) => variant.key === ticket.variant)) return undefined;
  if (ticket.purpose === 'view') {
    if (artifact.archivedAt !== null) return undefined;
    const grants = await store.listGrantsByArtifact(ticket.artifactId);
    if (!grants.some((grant) => grant.email === ticket.email && isGrantActive(grant, now))) return undefined;
  }
  return store.getFile(ticket.artifactId, ticket.variant);
}
