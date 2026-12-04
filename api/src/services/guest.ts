import { ShareError } from '../domain/errors.js';
import { isGrantActive } from '../domain/grants.js';
import { TICKET_LIFETIME_MS } from '../domain/content.js';
import type { Clock, Ids, ShareStore } from '../domain/ports.js';
import type { Principal } from '../domain/types.js';

export interface GuestArtifact {
  id: string;
  title: string;
  description: string;
  contentType: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface OpenedArtifact {
  id: string;
  title: string;
  contentType: string;
  contentUrl: string;
  ticketExpiresAt: string;
}

export interface GuestDeps {
  store: ShareStore;
  clock: Clock;
  ids: Ids;
  contentBaseUrl: string;
}

function isVisible(artifact: { hasFile: boolean; archivedAt: string | null }): boolean {
  return artifact.hasFile && artifact.archivedAt === null;
}

/** Artifacts that are shared with the signed-in guest right now. */
export async function listForGuest(deps: GuestDeps, principal: Principal): Promise<GuestArtifact[]> {
  const now = deps.clock.now();
  const grants = (await deps.store.listGrantsByEmail(principal.email)).filter((grant) => isGrantActive(grant, now));
  const result: GuestArtifact[] = [];
  for (const grant of grants) {
    const artifact = await deps.store.getArtifact(grant.artifactId);
    if (!artifact || !isVisible(artifact)) continue;
    result.push({
      id: artifact.id,
      title: artifact.title,
      description: artifact.description,
      contentType: artifact.contentType,
      updatedAt: artifact.updatedAt,
      expiresAt: grant.expiresAt,
    });
  }
  return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Checks the grant, records the view and issues a short-lived ticket for the content host.
 * Unknown, archived and not-granted artifacts all answer not_found, so nobody can probe ids.
 */
export async function openArtifact(deps: GuestDeps, principal: Principal, artifactId: string): Promise<OpenedArtifact> {
  const now = deps.clock.now();
  const artifact = await deps.store.getArtifact(artifactId);
  const grants = artifact ? await deps.store.listGrantsByArtifact(artifactId) : [];
  const grant = grants.find((item) => item.email === principal.email && isGrantActive(item, now));
  if (!artifact || !isVisible(artifact) || !grant) throw new ShareError('not_found', 'artifact not found');

  const token = deps.ids.token();
  const expiresAt = new Date(now.getTime() + TICKET_LIFETIME_MS).toISOString();
  await deps.store.putTicket({ token, artifactId, purpose: 'view', email: principal.email, expiresAt });
  await deps.store.addView({ id: deps.ids.id(), artifactId, grantId: grant.id, email: principal.email, at: now.toISOString() });
  return {
    id: artifact.id,
    title: artifact.title,
    contentType: artifact.contentType,
    contentUrl: `${deps.contentBaseUrl}/api/content/${token}`,
    ticketExpiresAt: expiresAt,
  };
}
