import { describe, expect, it } from 'vitest';
import * as adminService from '../src/services/admin.js';
import { openArtifact } from '../src/services/guest.js';
import { externalOverview, internalOverview } from '../src/services/overview.js';
import { admin, guest, setup } from './helpers.js';

const html = new TextEncoder().encode('<p>x</p>');
const colleague = { ...admin, id: 'a2', email: 'ben@squer.io' };


describe('overviews', () => {
  it('shows per external what they can see and per internal what they shared', async () => {
    const deps = setup();
    const pitch = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    await adminService.uploadFile(deps, admin, pitch.id, 'de-desktop', 'p.html', html);
    const offer = await adminService.createArtifact(deps, colleague, { title: 'Angebot', description: '' });
    await adminService.uploadFile(deps, colleague, offer.id, 'de-desktop', 'a.html', html);

    const g1 = await adminService.grantAccess(deps, admin, pitch.id, { email: guest.email, expiresAt: null });
    await adminService.recordInvitation(deps, admin, pitch.id, g1.id);
    const g2 = await adminService.grantAccess(deps, colleague, offer.id, { email: guest.email, expiresAt: null });
    await adminService.revokeGrant(deps, colleague, offer.id, g2.id);
    await adminService.grantAccess(deps, colleague, pitch.id, { email: 'zweite@example.com', expiresAt: null });
    await openArtifact(deps, guest, pitch.id, { language: 'de', device: 'desktop' });

    const externals = await externalOverview(deps.store, deps.clock, admin);
    const kunde = externals.find((item) => item.email === guest.email);
    expect(kunde?.activeCount).toBe(1);
    expect(kunde?.access.map((item) => [item.artifactTitle, item.status, item.views])).toEqual(
      expect.arrayContaining([['Pitch', 'active', 1], ['Angebot', 'revoked', 0]]),
    );
    expect(kunde?.lastViewAt).not.toBeNull();

    const internals = await internalOverview(deps.store, deps.clock, admin);
    const anna = internals.find((item) => item.email === admin.email);
    const ben = internals.find((item) => item.email === colleague.email);
    expect(anna).toMatchObject({ artifactsCreated: 1, activeGrantsGiven: 1, invitationsSent: 1 });
    expect(ben).toMatchObject({ artifactsCreated: 1, activeGrantsGiven: 1, invitationsSent: 0 });
    expect(ben?.activities.map((item) => [item.artifactTitle, item.created])).toEqual([['Angebot', true], ['Pitch', false]]);
  });
});
