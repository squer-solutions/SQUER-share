import { describe, expect, it } from 'vitest';
import { compareGuestItems, expiresSoon, guestMark, lastOpening, latestUpload } from '../src/domain/guestList.js';
import * as adminService from '../src/services/admin.js';
import { addMember } from '../src/services/members.js';
import { listForGuest, openArtifact } from '../src/services/guest.js';
import { admin, employee, guest, otherGuest, setup } from './helpers.js';

const html = new TextEncoder().encode('<h1>Pitch</h1>');
const wish = { language: 'de', device: 'desktop' } as const;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('marks of the guest list (domain)', () => {
  it('marks an artifact as new until the person opened it', () => {
    expect(guestMark(null, ['2026-11-01T10:00:00.000Z'])).toBe('new');
    expect(guestMark('2026-11-02T10:00:00.000Z', ['2026-11-01T10:00:00.000Z'])).toBeNull();
  });

  it('marks an artifact as updated when a version was uploaded after the last own opening', () => {
    const opened = '2026-11-02T10:00:00.000Z';
    expect(guestMark(opened, ['2026-11-01T10:00:00.000Z', '2026-11-03T08:00:00.000Z'])).toBe('updated');
    expect(guestMark(opened, [opened])).toBeNull();
    expect(guestMark(opened, [])).toBeNull();
  });

  it('finds the latest upload and the latest opening', () => {
    expect(latestUpload(['2026-11-03T08:00:00.000Z', '2026-11-05T08:00:00.000Z', '2026-11-04T08:00:00.000Z'])).toBe('2026-11-05T08:00:00.000Z');
    expect(latestUpload([])).toBeUndefined();
    expect(lastOpening(['2026-11-03T08:00:00.000Z', '2026-11-02T08:00:00.000Z'])).toBe('2026-11-03T08:00:00.000Z');
    expect(lastOpening([])).toBeNull();
  });

  it('flags a grant that ends within seven days, never an unlimited or ended one', () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(expiresSoon(null, now)).toBe(false);
    expect(expiresSoon('2026-12-08T10:00:00.000Z', now)).toBe(true);
    expect(expiresSoon('2026-12-02T10:00:00.000Z', now)).toBe(true);
    expect(expiresSoon('2026-12-08T10:00:00.001Z', now)).toBe(false);
    expect(expiresSoon('2026-12-01T10:00:00.000Z', now)).toBe(false);
    expect(expiresSoon('2026-11-30T10:00:00.000Z', now)).toBe(false);
  });

  it('sorts new and updated first, then by the latest upload', () => {
    const items = [
      { id: 'seen-late', mark: null, contentUpdatedAt: '2026-11-20T00:00:00.000Z' },
      { id: 'new-early', mark: 'new' as const, contentUpdatedAt: '2026-11-01T00:00:00.000Z' },
      { id: 'seen-early', mark: null, contentUpdatedAt: '2026-11-02T00:00:00.000Z' },
      { id: 'updated-late', mark: 'updated' as const, contentUpdatedAt: '2026-11-10T00:00:00.000Z' },
    ];
    expect(items.sort(compareGuestItems).map((item) => item.id)).toEqual(['updated-late', 'new-early', 'seen-late', 'seen-early']);
  });
});

describe('guest list (service)', () => {
  async function shared() {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    await adminService.uploadFile(deps, admin, artifact.id, 'de-desktop', 'pitch.html', html);
    const grant = await adminService.grantAccess(deps, admin, artifact.id, { email: guest.email, expiresAt: null });
    return { deps, artifact, grant };
  }

  it('turns from new to seen to updated with the own openings and later uploads', async () => {
    const { deps, artifact } = await shared();
    const [fresh] = await listForGuest(deps, guest);
    expect(fresh).toMatchObject({ mark: 'new', lastOpenedAt: null, expiresSoon: false });

    deps.advance(HOUR);
    await openArtifact(deps, guest, artifact.id, wish);
    const [seen] = await listForGuest(deps, guest);
    expect(seen).toMatchObject({ mark: null, lastOpenedAt: '2026-12-01T11:00:00.000Z' });

    deps.advance(HOUR);
    await adminService.uploadFile(deps, admin, artifact.id, 'de-desktop', 'pitch-v2.html', html);
    const [updated] = await listForGuest(deps, guest);
    expect(updated).toMatchObject({ mark: 'updated', contentUpdatedAt: '2026-12-01T12:00:00.000Z' });

    deps.advance(HOUR);
    await openArtifact(deps, guest, artifact.id, wish);
    expect((await listForGuest(deps, guest))[0]?.mark).toBeNull();
  });

  it('names who shared it: the sender of the latest own invitation, otherwise who created the grant', async () => {
    const { deps, artifact, grant } = await shared();
    expect((await listForGuest(deps, guest))[0]?.sharedBy).toBe(admin.email);

    await addMember(deps, admin, artifact.id, { email: employee.email, level: 'share' });
    deps.advance(HOUR);
    await adminService.recordInvitation(deps, employee, artifact.id, grant.id);
    expect((await listForGuest(deps, guest))[0]?.sharedBy).toBe(employee.email);
  });

  it('flags a grant that ends within seven days', async () => {
    const { deps, artifact } = await shared();
    await adminService.grantAccess(deps, admin, artifact.id, { email: guest.email, expiresAt: '2026-12-05T10:00:00.000Z' });
    expect((await listForGuest(deps, guest))[0]).toMatchObject({ expiresAt: '2026-12-05T10:00:00.000Z', expiresSoon: true });
    await adminService.grantAccess(deps, admin, artifact.id, { email: guest.email, expiresAt: '2026-12-31T10:00:00.000Z' });
    expect((await listForGuest(deps, guest))[0]?.expiresSoon).toBe(false);
  });

  it('puts new and updated artifacts first', async () => {
    const { deps, artifact } = await shared();
    await openArtifact(deps, guest, artifact.id, wish);
    deps.advance(DAY);
    const older = await adminService.createArtifact(deps, admin, { title: 'Angebot', description: '' });
    await adminService.uploadFile(deps, admin, older.id, 'de-desktop', 'angebot.html', html);
    await adminService.grantAccess(deps, admin, older.id, { email: guest.email, expiresAt: null });
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([older.id, artifact.id]);

    await openArtifact(deps, guest, older.id, wish);
    deps.advance(DAY);
    await adminService.uploadFile(deps, admin, artifact.id, 'de-desktop', 'pitch-v2.html', html);
    expect((await listForGuest(deps, guest)).map((item) => [item.id, item.mark])).toEqual([[artifact.id, 'updated'], [older.id, null]]);
  });

  it('uses only the own grant, the own invitation and the own openings', async () => {
    const { deps, artifact } = await shared();
    await addMember(deps, admin, artifact.id, { email: employee.email, level: 'share' });
    deps.advance(HOUR);
    const foreign = await adminService.grantAccess(deps, employee, artifact.id, { email: otherGuest.email, expiresAt: '2026-12-03T10:00:00.000Z' });
    await adminService.recordInvitation(deps, employee, artifact.id, foreign.id);
    await openArtifact(deps, otherGuest, artifact.id, wish);
    const secret = await adminService.createArtifact(deps, employee, { title: 'Nur für andere', description: '' });
    await adminService.uploadFile(deps, employee, secret.id, 'de-desktop', 'secret.html', html);
    await adminService.grantAccess(deps, employee, secret.id, { email: otherGuest.email, expiresAt: null });

    const own = await listForGuest(deps, guest);
    expect(own.map((item) => item.id)).toEqual([artifact.id]);
    // The other person's opening, invitation and expiry leave the own entry untouched.
    expect(own[0]).toMatchObject({ mark: 'new', lastOpenedAt: null, sharedBy: admin.email, expiresAt: null, expiresSoon: false });
    expect(JSON.stringify(own)).not.toContain(otherGuest.email);
    expect(JSON.stringify(own)).not.toContain(employee.email);

    const theirs = await listForGuest(deps, otherGuest);
    expect(theirs.map((item) => item.id).sort()).toEqual([artifact.id, secret.id].sort());
    expect(theirs.find((item) => item.id === artifact.id)).toMatchObject({ mark: null, sharedBy: employee.email, expiresSoon: true });
    expect(JSON.stringify(theirs)).not.toContain(guest.email);
  });

  it('lists nothing for a revoked grant or an address without grants', async () => {
    const { deps, artifact, grant } = await shared();
    expect(await listForGuest(deps, otherGuest)).toEqual([]);
    await adminService.revokeGrant(deps, admin, artifact.id, grant.id);
    expect(await listForGuest(deps, guest)).toEqual([]);
  });
});
