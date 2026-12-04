import { describe, expect, it } from 'vitest';
import { ShareError } from '../src/domain/errors.js';
import * as adminService from '../src/services/admin.js';
import { TICKET_GRACE_MS, TICKET_REDEEM_WINDOW_MS } from '../src/domain/content.js';
import { deliver, fileForTicket } from '../src/services/content.js';
import { listForGuest, openArtifact } from '../src/services/guest.js';
import { admin, guest, otherGuest, setup } from './helpers.js';

const html = new TextEncoder().encode('<h1>Pitch</h1>');
const wish = { language: 'de', device: 'desktop' } as const;

async function sharedArtifact(expiresAt: string | null = null) {
  const deps = setup();
  const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
  await adminService.uploadFile(deps, admin, artifact.id, 'de-desktop', 'pitch.html', html);
  const grant = await adminService.grantAccess(deps, admin, artifact.id, { email: 'Kunde@Example.com', expiresAt });
  return { deps, artifact, grant };
}

function tokenOf(url: string): string {
  return url.split('/').pop() ?? '';
}

describe('guest access', () => {
  it('lists and opens exactly the artifacts shared with the address', async () => {
    const { deps, artifact } = await sharedArtifact();
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([artifact.id]);
    expect(await listForGuest(deps, otherGuest)).toEqual([]);
    await expect(openArtifact(deps, otherGuest, artifact.id, wish)).rejects.toThrow(ShareError);

    const opened = await openArtifact(deps, guest, artifact.id, wish);
    const file = await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl));
    expect(new TextDecoder().decode(file?.body)).toBe('<h1>Pitch</h1>');
    expect(await deps.store.listViewsByArtifact(artifact.id)).toHaveLength(1);
  });

  it('hides artifacts without file and archived ones', async () => {
    const { deps, artifact } = await sharedArtifact();
    const draft = await adminService.createArtifact(deps, admin, { title: 'Entwurf', description: '' });
    await adminService.grantAccess(deps, admin, draft.id, { email: guest.email, expiresAt: null });
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([artifact.id]);

    await adminService.updateArtifact(deps, admin, artifact.id, { archived: true });
    expect(await listForGuest(deps, guest)).toEqual([]);
    await expect(openArtifact(deps, guest, artifact.id, wish)).rejects.toThrow(ShareError);
  });

  it('ends access when the grant expires', async () => {
    const { deps, artifact } = await sharedArtifact('2026-12-02T10:00:00.000Z');
    expect(await listForGuest(deps, guest)).toHaveLength(1);
    deps.advance(25 * 60 * 60 * 1000);
    expect(await listForGuest(deps, guest)).toEqual([]);
    await expect(openArtifact(deps, guest, artifact.id, wish)).rejects.toThrow(ShareError);
  });

  it('invalidates issued tickets at once on revocation', async () => {
    const { deps, artifact, grant } = await sharedArtifact();
    const opened = await openArtifact(deps, guest, artifact.id, wish);
    await adminService.revokeGrant(deps, admin, artifact.id, grant.id);
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl))).toBeUndefined();
  });

  it('rejects a ticket that was not redeemed within 60 seconds', async () => {
    const { deps, artifact } = await sharedArtifact();
    const late = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    deps.advance(TICKET_REDEEM_WINDOW_MS);
    expect(await fileForTicket(deps.store, deps.clock, late)).toBeUndefined();
    expect((await deps.store.getTicket(late))?.firstUsedAt).toBeNull();

    const inTime = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    deps.advance(TICKET_REDEEM_WINDOW_MS - 1);
    expect(await fileForTicket(deps.store, deps.clock, inTime)).toBeDefined();
  });

  it('delivers a ticket once, with a grace period of 20 seconds after the first delivery', async () => {
    const { deps, artifact } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    deps.advance(50 * 1000);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeDefined();
    const firstUsedAt = deps.clock.now().toISOString();
    expect((await deps.store.getTicket(token))?.firstUsedAt).toBe(firstUsedAt);

    // Past the redeem window, but within the grace period: range requests and double requests pass.
    deps.advance(TICKET_GRACE_MS - 1);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeDefined();
    expect((await deps.store.getTicket(token))?.firstUsedAt).toBe(firstUsedAt);

    deps.advance(1);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
    deps.advance(60 * 60 * 1000);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
  });

  it('marks a ticket once when it is redeemed in parallel', async () => {
    const { deps, artifact } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    const files = await Promise.all(Array.from({ length: 8 }, () => fileForTicket(deps.store, deps.clock, token)));
    expect(files.every((file) => file !== undefined)).toBe(true);
    const firstUsedAt = (await deps.store.getTicket(token))?.firstUsedAt;
    expect(firstUsedAt).toBe(deps.clock.now().toISOString());

    // A later mark never moves the first use, so the grace period cannot be extended.
    deps.advance(5 * 1000);
    expect(await deps.store.markTicketUsed(token, deps.clock.now().toISOString())).toBe(firstUsedAt);
    expect(await deps.store.markTicketUsed('unknown', deps.clock.now().toISOString())).toBeUndefined();
    deps.advance(TICKET_GRACE_MS - 5 * 1000);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
  });

  it('counts the grace period from the first use the store reports, not from the own request', async () => {
    const { deps, artifact } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    // Another instance redeemed the ticket long ago, after this request had read it as unused.
    deps.store.markTicketUsed = async () => '2026-12-01T09:00:00.000Z';
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
  });

  it('delivers nothing to a top-level navigation and leaves the ticket unused', async () => {
    const { deps, artifact } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    expect(await deliver(deps.store, deps.clock, token, 'document')).toEqual({ outcome: 'direct' });
    expect((await deps.store.getTicket(token))?.firstUsedAt).toBeNull();

    deps.advance(30 * 1000);
    expect((await deliver(deps.store, deps.clock, token, 'iframe')).outcome).toBe('file');
    // Also a used ticket is not delivered directly, and older browsers without the header are checked normally.
    expect(await deliver(deps.store, deps.clock, token, 'document')).toEqual({ outcome: 'direct' });
    expect((await deliver(deps.store, deps.clock, token, null)).outcome).toBe('file');
    expect((await deliver(deps.store, deps.clock, token, 'empty')).outcome).toBe('file');
    deps.advance(TICKET_GRACE_MS);
    expect(await deliver(deps.store, deps.clock, token, undefined)).toEqual({ outcome: 'gone' });
    expect(await deliver(deps.store, deps.clock, 'y'.repeat(43), 'document')).toEqual({ outcome: 'direct' });
  });

  it('does not use up a ticket when nothing is delivered', async () => {
    const { deps, artifact, grant } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    await adminService.revokeGrant(deps, admin, artifact.id, grant.id);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
    expect((await deps.store.getTicket(token))?.firstUsedAt).toBeNull();
  });

  it('checks the grant again within the grace period', async () => {
    const { deps, artifact, grant } = await sharedArtifact();
    const token = tokenOf((await openArtifact(deps, guest, artifact.id, wish)).contentUrl);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeDefined();
    await adminService.revokeGrant(deps, admin, artifact.id, grant.id);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
  });

  it('rejects malformed and unknown tickets', async () => {
    const { deps } = await sharedArtifact();
    expect(await fileForTicket(deps.store, deps.clock, '../../x')).toBeUndefined();
    expect(await fileForTicket(deps.store, deps.clock, 'y'.repeat(43))).toBeUndefined();
  });
});

describe('administration', () => {
  it('keeps one active grant per address and updates its expiry', async () => {
    const { deps, artifact, grant } = await sharedArtifact();
    const again = await adminService.grantAccess(deps, admin, artifact.id, {
      email: 'kunde@example.com', expiresAt: '2027-03-01T00:00:00.000Z',
    });
    expect(again.id).toBe(grant.id);
    expect(again.expiresAt).toBe('2027-03-01T00:00:00.000Z');
    const unlimited = await adminService.changeExpiry(deps, admin, artifact.id, grant.id, null);
    expect(unlimited.expiresAt).toBeNull();
  });

  it('rejects past expiry, bad addresses and disallowed files', async () => {
    const { deps, artifact } = await sharedArtifact();
    await expect(adminService.grantAccess(deps, admin, artifact.id, { email: 'x@example.com', expiresAt: '2026-01-01T00:00:00Z' }))
      .rejects.toThrow('expiry');
    await expect(adminService.grantAccess(deps, admin, artifact.id, { email: 'kein-mail', expiresAt: null }))
      .rejects.toThrow('e-mail');
    await expect(adminService.uploadFile(deps, admin, artifact.id, 'de-desktop', 'tool.exe', html)).rejects.toThrow('file type');
  });

  it('records invitations only for active grants', async () => {
    const { deps, artifact, grant } = await sharedArtifact();
    const invitation = await adminService.recordInvitation(deps, admin, artifact.id, grant.id);
    expect(invitation.sentBy).toBe(admin.email);
    const details = await adminService.artifactDetails(deps, admin, artifact.id);
    expect(details.grants[0]?.lastInvitationAt).toBe(invitation.sentAt);
    await adminService.revokeGrant(deps, admin, artifact.id, grant.id);
    await expect(adminService.recordInvitation(deps, admin, artifact.id, grant.id)).rejects.toThrow('not active');
  });

  it('previews archived artifacts without a grant', async () => {
    const { deps, artifact } = await sharedArtifact();
    await adminService.updateArtifact(deps, admin, artifact.id, { archived: true });
    const url = await adminService.previewTicket(deps, admin, artifact.id, 'de-desktop');
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(url))).toBeDefined();
    deps.advance(TICKET_GRACE_MS);
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(url))).toBeUndefined();
  });
});

describe('variants', () => {
  it('serves the variant for language and device, with fallbacks', async () => {
    const { deps, artifact } = await sharedArtifact();
    const text = (value: string) => new TextEncoder().encode(value);
    await adminService.uploadFile(deps, admin, artifact.id, 'en-mobile', 'pitch-en-mobile.html', text('<h1>EN mobile</h1>'));
    const read = async (language: 'de' | 'en', device: 'desktop' | 'mobile') => {
      const opened = await openArtifact(deps, guest, artifact.id, { language, device });
      const file = await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl));
      return { variant: opened.variant, body: new TextDecoder().decode(file?.body) };
    };
    expect(await read('en', 'mobile')).toEqual({ variant: 'en-mobile', body: '<h1>EN mobile</h1>' });
    expect((await read('en', 'desktop')).variant).toBe('en-mobile');
    expect((await read('de', 'mobile')).variant).toBe('de-desktop');
    const views = await deps.store.listViewsByArtifact(artifact.id);
    expect(views.map((view) => view.variant)).toEqual(['en-mobile', 'en-mobile', 'de-desktop']);
  });

  it('keeps variants ordered and lets a removed variant no longer be served', async () => {
    const { deps, artifact } = await sharedArtifact();
    await adminService.uploadFile(deps, admin, artifact.id, 'en-desktop', 'en.html', html);
    const updated = await adminService.uploadFile(deps, admin, artifact.id, 'de-mobile', 'm.html', html);
    expect(updated.variants.map((item) => item.key)).toEqual(['de-desktop', 'de-mobile', 'en-desktop']);
    const opened = await openArtifact(deps, guest, artifact.id, { language: 'en', device: 'desktop' });
    await adminService.removeVariant(deps, admin, artifact.id, 'en-desktop');
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl))).toBeUndefined();
    expect((await openArtifact(deps, guest, artifact.id, { language: 'en', device: 'desktop' })).variant).toBe('de-desktop');
  });

  it('hides an artifact whose last variant was removed', async () => {
    const { deps, artifact } = await sharedArtifact();
    await adminService.removeVariant(deps, admin, artifact.id, 'de-desktop');
    expect(await listForGuest(deps, guest)).toEqual([]);
  });
});
