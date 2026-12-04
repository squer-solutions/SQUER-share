import type { Access } from '../domain/access.js';
import { TICKET_REDEEM_WINDOW_MS } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import type { Principal } from '../domain/types.js';
import { pickVariant, type Device, type Language } from '../domain/variants.js';
import { requireAccess } from './admin.js';
import type { GuestDeps, OpenedArtifact } from './guest.js';

/** What the viewer of the portal gets for an internal person: the same as a guest, plus the own rights. */
export interface InternalOpened extends OpenedArtifact {
  access: Access;
}

/**
 * Opens an artifact for an internal person in the viewer of the portal (link /a/<id>). The right
 * decides: `view` from accessOf, never a grant. Without it the answer is not_found, as for unknown
 * ids. Picks the variant like for guests and issues a preview ticket; no view is recorded, because
 * views count what externals open.
 */
export async function openForInternal(
  deps: GuestDeps, principal: Principal, artifactId: string, wish: { language: Language; device: Device },
): Promise<InternalOpened> {
  const { artifact, access } = await requireAccess(deps.store, principal, artifactId, 'view');
  const keys = artifact.variants.map((variant) => variant.key);
  const key = pickVariant(keys, wish.language, wish.device);
  const variant = artifact.variants.find((item) => item.key === key);
  if (!variant) throw new ShareError('invalid', 'artifact has no file yet');

  const token = deps.ids.token();
  const expiresAt = new Date(deps.clock.now().getTime() + TICKET_REDEEM_WINDOW_MS).toISOString();
  await deps.store.putTicket({ token, artifactId, purpose: 'preview', variant: variant.key, email: principal.email, expiresAt, firstUsedAt: null });
  return {
    id: artifact.id,
    title: artifact.title,
    titleEn: artifact.titleEn,
    variant: variant.key,
    variants: keys,
    contentType: variant.contentType,
    contentUrl: `${deps.contentBaseUrl}/api/content/${token}`,
    ticketExpiresAt: expiresAt,
    access,
  };
}
