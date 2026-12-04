import { describe, expect, it } from 'vitest';
import type { Principal } from '../src/domain/types.js';
import * as adminService from '../src/services/admin.js';
import { fileForTicket } from '../src/services/content.js';
import { openArtifact } from '../src/services/guest.js';
import { moveToTrash } from '../src/services/trash.js';
import { openForInternal } from '../src/services/viewer.js';
import { admin, employee, guest, outsider, setup } from './helpers.js';

const text = (value: string) => new TextEncoder().encode(value);
const wish = { language: 'de', device: 'desktop' } as const;
const tokenOf = (url: string) => url.split('/').pop() ?? '';

/** An artifact that the employee owns; nobody else is a member. */
async function owned() {
  const deps = setup();
  const artifact = await adminService.createArtifact(deps, employee, { title: 'Bericht', description: '', titleEn: 'Report' });
  await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'b.html', text('<h1>DE</h1>'));
  await adminService.uploadFile(deps, employee, artifact.id, 'en-mobile', 'b.en-mobile.html', text('<h1>EN mobile</h1>'));
  return { deps, artifact };
}

describe('viewer for internal people', () => {
  it('opens for an employee with the right to view and tells the own rights', async () => {
    const { deps, artifact } = await owned();
    const opened = await openForInternal(deps, employee, artifact.id, wish);
    expect(opened).toMatchObject({ id: artifact.id, title: 'Bericht', titleEn: 'Report', variant: 'de-desktop' });
    expect(opened.variants).toEqual(['de-desktop', 'en-mobile']);
    expect(opened.access).toMatchObject({ view: true, edit: true, share: true, owner: true });
    const file = await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl));
    expect(new TextDecoder().decode(file?.body)).toBe('<h1>DE</h1>');
  });

  it('opens everything for an admin, without a grant and without recording a view', async () => {
    const { deps, artifact } = await owned();
    const opened = await openForInternal(deps, admin, artifact.id, { language: 'en', device: 'desktop' });
    expect(opened.variant).toBe('en-mobile');
    expect(opened.access).toMatchObject({ view: true, edit: true, owner: false });
    expect(await deps.store.listViewsByArtifact(artifact.id)).toEqual([]);
  });

  it('answers not_found to an employee without the right to view, exactly as for an unknown id', async () => {
    const { deps, artifact } = await owned();
    const unknown = '00000000-0000-4000-8000-999999999999';
    const denied = await openForInternal(deps, outsider, artifact.id, wish).catch((error: unknown) => error);
    const missing = await openForInternal(deps, outsider, unknown, wish).catch((error: unknown) => error);
    expect(denied).toMatchObject({ code: 'not_found', message: 'artifact not found' });
    expect(missing).toMatchObject({ code: 'not_found', message: 'artifact not found' });
  });

  it('never opens for a guest, not even with an active grant', async () => {
    const { deps, artifact } = await owned();
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    await expect(openForInternal(deps, guest, artifact.id, wish)).rejects.toMatchObject({ code: 'not_found' });
    // A role from the wrong sign-in does not count either.
    const forged: Principal = { ...guest, roles: ['guest', 'employee', 'share_admin'] };
    await expect(openForInternal(deps, forged, artifact.id, wish)).rejects.toMatchObject({ code: 'not_found' });
    // The guest's own way stays the grant.
    expect((await openArtifact(deps, guest, artifact.id, wish)).variant).toBe('de-desktop');
  });

  it('keeps internal people out of the guest endpoint', async () => {
    const { deps, artifact } = await owned();
    await expect(openArtifact(deps, employee, artifact.id, wish)).rejects.toMatchObject({ code: 'not_found' });
    await expect(openArtifact(deps, admin, artifact.id, wish)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('issues a fresh ticket on every call', async () => {
    const { deps, artifact } = await owned();
    const first = await openForInternal(deps, employee, artifact.id, wish);
    const second = await openForInternal(deps, employee, artifact.id, wish);
    expect(first.contentUrl).not.toBe(second.contentUrl);
  });

  it('says invalid when there is no file yet, and follows the trash rule of accessOf', async () => {
    const { deps, artifact } = await owned();
    const draft = await adminService.createArtifact(deps, employee, { title: 'Entwurf', description: '' });
    await expect(openForInternal(deps, employee, draft.id, wish)).rejects.toMatchObject({ code: 'invalid' });
    await moveToTrash(deps, employee, artifact.id);
    expect((await openForInternal(deps, employee, artifact.id, wish)).access).toMatchObject({ view: true, edit: false, share: false });
    await expect(openForInternal(deps, outsider, artifact.id, wish)).rejects.toMatchObject({ code: 'not_found' });
  });
});
