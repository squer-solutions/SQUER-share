import { TICKET_REDEEM_WINDOW_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { currentSince } from '../domain/fileHistory.js';
import { isGrantActive } from '../domain/grants.js';
import { compareGuestItems, expiresSoon, guestMark, lastOpening, latestUpload, type GuestMark } from '../domain/guestList.js';
import type { Clock, Ids, ShareStore } from '../domain/ports.js';
import type { Artifact, Grant, Principal } from '../domain/types.js';
import { pickVariant, type Device, type Language, type VariantKey } from '../domain/variants.js';

export interface GuestArtifact {
  id: string;
  title: string;
  description: string;
  titleEn: string;
  descriptionEn: string;
  variants: VariantKey[];
  updatedAt: string;
  expiresAt: string | null;
  /** True when the own grant ends within seven days. */
  expiresSoon: boolean;
  /** Who shared it with this address: sender of the latest invitation of the own grant, else who created the grant. */
  sharedBy: string;
  /** Last time this address opened the artifact; null when never. */
  lastOpenedAt: string | null;
  /** Latest upload among the versions. */
  contentUpdatedAt: string;
  mark: GuestMark | null;
}

export interface OpenedArtifact {
  id: string;
  title: string;
  titleEn: string;
  variant: VariantKey;
  variants: VariantKey[];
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

function isVisible(artifact: Artifact): boolean {
  return artifact.variants.length > 0 && artifact.archivedAt === null && artifact.deletedAt === null;
}

/** Sender of the latest invitation that belongs to exactly this grant; without one, who created the grant. */
async function sharedBy(store: ShareStore, grant: Grant): Promise<string> {
  const own = (await store.listInvitationsByArtifact(grant.artifactId)).filter((invitation) => invitation.grantId === grant.id);
  const latest = own.reduce<(typeof own)[number] | undefined>(
    (found, invitation) => (found === undefined || invitation.sentAt > found.sentAt ? invitation : found), undefined);
  return latest?.sentBy ?? grant.createdBy;
}

/**
 * Artifacts that are shared with the signed-in guest right now, new and updated ones first. Every
 * value comes from the own grant, the own openings or the artifact itself; nothing tells who else
 * has access.
 */
export async function listForGuest(deps: GuestDeps, principal: Principal): Promise<GuestArtifact[]> {
  const now = deps.clock.now();
  const grants = (await deps.store.listGrantsByEmail(principal.email)).filter((grant) => isGrantActive(grant, now));
  const result: GuestArtifact[] = [];
  for (const grant of grants) {
    const artifact = await deps.store.getArtifact(grant.artifactId);
    if (!artifact || !isVisible(artifact)) continue;
    const uploads = artifact.variants.map(currentSince);
    const openings = (await deps.store.listViewsByArtifact(artifact.id))
      .filter((view) => view.email === principal.email)
      .map((view) => view.at);
    const lastOpenedAt = lastOpening(openings);
    result.push({
      id: artifact.id,
      title: artifact.title,
      description: artifact.description,
      titleEn: artifact.titleEn,
      descriptionEn: artifact.descriptionEn,
      variants: artifact.variants.map((variant) => variant.key),
      updatedAt: artifact.updatedAt,
      expiresAt: grant.expiresAt,
      expiresSoon: expiresSoon(grant.expiresAt, now),
      sharedBy: await sharedBy(deps.store, grant),
      lastOpenedAt,
      contentUpdatedAt: latestUpload(uploads) ?? artifact.updatedAt,
      mark: guestMark(lastOpenedAt, uploads),
    });
  }
  return result.sort(compareGuestItems);
}

/**
 * Checks the grant, picks the variant for language and device, records the view and issues a
 * short-lived ticket for the content host. Unknown, archived, deleted and not-granted artifacts all answer
 * not_found, so nobody can probe ids.
 */
export async function openArtifact(
  deps: GuestDeps, principal: Principal, artifactId: string, wish: { language: Language; device: Device },
): Promise<OpenedArtifact> {
  const now = deps.clock.now();
  const artifact = await deps.store.getArtifact(artifactId);
  const grants = artifact ? await deps.store.listGrantsByArtifact(artifactId) : [];
  const grant = grants.find((item) => item.email === principal.email && isGrantActive(item, now));
  if (!artifact || !isVisible(artifact) || !grant) throw new ShareError('not_found', 'artifact not found');

  const keys = artifact.variants.map((variant) => variant.key);
  const key = pickVariant(keys, wish.language, wish.device);
  const variant = artifact.variants.find((item) => item.key === key);
  if (!variant) throw new ShareError('not_found', 'artifact not found');

  const token = deps.ids.token();
  const expiresAt = new Date(now.getTime() + TICKET_REDEEM_WINDOW_MS).toISOString();
  await deps.store.putTicket({ token, artifactId, purpose: 'view', variant: variant.key, email: principal.email, expiresAt, firstUsedAt: null });
  await deps.store.addView({
    id: deps.ids.id(), artifactId, grantId: grant.id, variant: variant.key, email: principal.email, at: now.toISOString(),
  });
  return {
    id: artifact.id,
    title: artifact.title,
    titleEn: artifact.titleEn,
    variant: variant.key,
    variants: keys,
    contentType: variant.contentType,
    contentUrl: `${deps.contentBaseUrl}/api/content/${token}`,
    ticketExpiresAt: expiresAt,
  };
}
