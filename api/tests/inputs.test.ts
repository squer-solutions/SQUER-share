import { describe, expect, it } from 'vitest';
import { isInternalAddress } from '../src/domain/addresses.js';
import { cleanName, nameKey } from '../src/domain/names.js';
import type { Artifact, Workspace } from '../src/domain/types.js';
import { handleRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { inviteExternal, prepareInvitation } from '../src/services/invitations.js';
import { addMember, changeMember, removeMember } from '../src/services/members.js';
import { usersOverview } from '../src/services/overview.js';
import * as people from '../src/services/people.js';
import { moveToTrash } from '../src/services/trash.js';
import * as ws from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, seedMember, seedWorkspaceMember, setup } from './helpers.js';

/**
 * Inputs of the administration area (S-84 to S-89): what happens with a wrong address, the same
 * thing twice, names that collide and requests that are sent twice. Every case goes through the
 * services, the layer the portal and the connector share.
 */
const DAY = 24 * 60 * 60 * 1000;
const html = new TextEncoder().encode('<h1>x</h1>');
const EXTERNAL = 'someone@gmail.com';

type Deps = ReturnType<typeof setup> & { internalDomains?: readonly string[] };

async function artifactOf(deps: Deps, title = 'Angebot'): Promise<Artifact> {
  const artifact = await adminService.createArtifact(deps, employee, { title, description: '' });
  return adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'a.html', html);
}

async function stored(deps: Deps, id: string): Promise<Artifact> {
  const artifact = await deps.store.getArtifact(id);
  if (!artifact) throw new Error('artifact missing');
  return artifact;
}

async function storedWorkspace(deps: Deps, id: string): Promise<Workspace> {
  const workspace = await deps.store.getWorkspace(id);
  if (!workspace) throw new Error('workspace missing');
  return workspace;
}

const notInternal = { code: 'invalid', reason: 'address_not_internal' };
const isInternal = { code: 'invalid', reason: 'address_internal' };

describe('isInternalAddress', () => {
  it('takes the exact domain only, whatever the case or the spaces around it', () => {
    expect(isInternalAddress('eva@squer.io', ['squer.io'])).toBe(true);
    expect(isInternalAddress('  Eva@SQUER.io ', ['squer.io'])).toBe(true);
    expect(isInternalAddress('eva@nook.example', ['squer.io', 'nook.example'])).toBe(true);
  });

  it('refuses subdomains, look-alikes and anything that is no address', () => {
    for (const email of [
      'eva@mail.squer.io', 'eva@squer.io.evil.example', 'eva@notsquer.io', 'eva@squer.io.', 'eva@squer.com', 'eva@squer.i0',
      'eva@squer.io@gmail.com', 'squer.io', '@squer.io', 'eva@', '', 'eva@squer.io​', 'eva@squer.io.example',
    ]) {
      expect(isInternalAddress(email, ['squer.io']), email).toBe(false);
    }
    expect(isInternalAddress('eva@squer.io', [])).toBe(false);
  });
});

describe('internal sharing takes SQUER addresses only (S-84)', () => {
  it('refuses an external address as member of an artifact and stores nothing', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    for (const principal of [employee, admin]) {
      await expect(addMember(deps, principal, artifact.id, { email: EXTERNAL, level: 'read' })).rejects.toMatchObject(notInternal);
    }
    await expect(addMember(deps, employee, artifact.id, { email: 'eva@mail.squer.io', level: 'read' })).rejects.toMatchObject(notInternal);
    expect((await stored(deps, artifact.id)).members).toEqual([]);
    expect([...deps.directory.emails]).toEqual([]);
  });

  it('refuses an external address as member of a workspace, in the portal and in the connector alike', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await expect(ws.setWorkspaceMember(deps, employee, workspace.id, { email: EXTERNAL, level: 'read' })).rejects.toMatchObject(notInternal);
    await expect(ws.setWorkspaceMember(deps, admin, workspace.id, { email: EXTERNAL, level: 'edit' }, 'add')).rejects.toMatchObject(notInternal);
    const answer = await handleRpc(deps, employee, {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'add_workspace_member', arguments: { workspaceId: workspace.id, email: EXTERNAL, level: 'read' } },
    });
    expect(JSON.stringify(answer)).toContain('invalid');
    expect((await storedWorkspace(deps, workspace.id)).members.map((member) => member.email)).toEqual([employee.email]);
  });

  it('uses the configured domains: another domain of the tenant counts once it is listed', async () => {
    const deps: Deps = { ...setup(), internalDomains: ['squer.io', 'nook.example'] };
    const artifact = await artifactOf(deps);
    await addMember(deps, employee, artifact.id, { email: 'kim@nook.example', level: 'read' });
    await expect(addMember(deps, employee, artifact.id, { email: 'kim@other.example', level: 'read' })).rejects.toMatchObject(notInternal);
  });

  it('hands an artifact only to a SQUER address', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await expect(adminService.changeOwner(deps, admin, artifact.id, EXTERNAL)).rejects.toMatchObject(notInternal);
    expect((await stored(deps, artifact.id)).ownerEmail).toBe(employee.email);
  });

  it('keeps old entries removable and changeable, on artifacts and in workspaces', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await seedMember(deps.store, artifact.id, EXTERNAL);
    await changeMember(deps, employee, artifact.id, { email: EXTERNAL, level: 'share' });
    // The portal's "add" on somebody who is a member already is a change of level, not a new entry.
    await addMember(deps, employee, artifact.id, { email: EXTERNAL, level: 'read' });
    expect((await removeMember(deps, employee, artifact.id, EXTERNAL)).members).toEqual([]);

    await seedMember(deps.store, artifact.id, EXTERNAL);
    expect(await people.removeFromAll(deps, employee, EXTERNAL)).toEqual({ changed: 1, skipped: 0 });

    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await seedWorkspaceMember(deps.store, workspace.id, EXTERNAL);
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: EXTERNAL, level: 'share' }, 'change');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: EXTERNAL, level: 'read' });
    expect((await ws.removeWorkspaceMember(deps, employee, workspace.id, EXTERNAL)).members.map((member) => member.email)).toEqual([employee.email]);
  });

  it('marks old internal entries without a SQUER address in the user list, and nobody else', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    await seedMember(deps.store, artifact.id, EXTERNAL);
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    const list = await usersOverview(deps.store, deps.clock, employee);
    const flags = Object.fromEntries(list.map((person) => [`${person.kind}:${person.email}`, person.notInternal]));
    expect(flags).toEqual({
      [`internal:${employee.email}`]: false,
      [`internal:${colleague.email}`]: false,
      [`internal:${EXTERNAL}`]: true,
      [`external:${guest.email}`]: false,
    });
  });
});

describe('external sharing refuses SQUER addresses (S-85)', () => {
  it('creates neither a grant nor a guest account for an internal address', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    for (const email of [colleague.email, ' Ben@SQUER.io ', employee.email]) {
      await expect(adminService.grantAccess(deps, employee, artifact.id, { email })).rejects.toMatchObject(isInternal);
    }
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([]);
    expect([...deps.directory.emails]).toEqual([]);
  });

  it('refuses in both steps of the connector with the same reason', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const input = { artifactId: artifact.id, email: colleague.email, language: 'de' as const };
    await expect(prepareInvitation(deps, employee, input)).rejects.toMatchObject(isInternal);
    await expect(inviteExternal(deps, employee, input)).rejects.toMatchObject(isInternal);
    expect([...deps.directory.emails]).toEqual([]);
  });

  it('still lets an old grant of an internal address be revoked and ended', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const now = deps.clock.now();
    await deps.store.putGrant({
      id: deps.ids.id(), artifactId: artifact.id, email: colleague.email, expiresAt: new Date(now.getTime() + 3 * DAY).toISOString(),
      createdAt: now.toISOString(), createdBy: employee.email, revokedAt: null, revokedBy: null,
    });
    expect(await people.extendExpiring(deps, employee, colleague.email, 30)).toEqual({ changed: 1, skipped: 0 });
    expect(await people.revokeAllGrants(deps, employee, colleague.email)).toEqual({ changed: 1, skipped: 0 });
  });
});

describe('the same address twice', () => {
  it('keeps one member for the same address in another spelling', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await addMember(deps, employee, artifact.id, { email: 'Ben@Squer.io', level: 'read' });
    await addMember(deps, employee, artifact.id, { email: '  ben@squer.IO ', level: 'read' });
    expect((await stored(deps, artifact.id)).members.map((member) => member.email)).toEqual([colleague.email]);
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: 'Ben@Squer.io', level: 'read' });
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: ' BEN@squer.io', level: 'read' });
    expect((await storedWorkspace(deps, workspace.id)).members.map((member) => member.email)).toEqual([employee.email, colleague.email]);
  });

  it('keeps one grant for the same address in another spelling, also when the request comes twice', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const first = await adminService.grantAccess(deps, employee, artifact.id, { email: 'Kunde@Example.com' });
    const second = await adminService.grantAccess(deps, employee, artifact.id, { email: ' kunde@example.COM ' });
    expect(second.id).toBe(first.id);
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toHaveLength(1);
    expect([...deps.directory.emails]).toEqual([guest.email]);
  });

  it('refuses the own address and the owner as member, with a reason', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await expect(addMember(deps, employee, artifact.id, { email: employee.email, level: 'read' }))
      .rejects.toMatchObject({ code: 'invalid', reason: 'owner_has_access' });
    await expect(addMember(deps, admin, artifact.id, { email: ' EVA@squer.io', level: 'edit' }))
      .rejects.toMatchObject({ code: 'invalid', reason: 'owner_has_access' });
    expect((await stored(deps, artifact.id)).members).toEqual([]);
  });

  it('says so when the connector adds somebody who is a member of the workspace already', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' }, 'add');
    await expect(ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'edit' }, 'add'))
      .rejects.toMatchObject({ code: 'invalid', reason: 'already_member' });
  });

  it('allows a single member entry next to the membership in the workspace: the higher level wins (S-40)', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' });
    const artifact = await adminService.createArtifact(deps, employee, { title: 'T', description: '', workspaceId: workspace.id });
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'edit' });
    const person = (await usersOverview(deps.store, deps.clock, employee)).filter((item) => item.email === colleague.email);
    expect(person).toHaveLength(1);
    expect(person[0]?.memberships.map((item) => item.role)).toEqual(['edit']);
  });
});

describe('inviting again (S-86)', () => {
  it('changes only the end of an active grant', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const first = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    const later = new Date(deps.clock.now().getTime() + 90 * DAY).toISOString();
    const second = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: later });
    expect(second).toEqual({ ...first, expiresAt: later });
  });

  it('renews an expired grant instead of adding a second one', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const first = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: new Date(deps.clock.now().getTime() + DAY).toISOString() });
    deps.advance(2 * DAY);
    const second = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(first.createdAt);
    expect(new Date(second.expiresAt ?? 0).getTime()).toBe(deps.clock.now().getTime() + 30 * DAY);
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toHaveLength(1);
  });

  it('creates a new grant after a revocation, which stays final', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const first = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    await adminService.revokeGrant(deps, employee, artifact.id, first.id);
    const second = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    expect(second.id).not.toBe(first.id);
    const grants = await deps.store.listGrantsByArtifact(artifact.id);
    expect(grants.map((grant) => grant.revokedAt !== null).sort()).toEqual([false, true]);
    await expect(adminService.changeExpiry(deps, employee, artifact.id, first.id, null)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('refuses an end that is past or no date, and writes nothing', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const past = new Date(deps.clock.now().getTime() - DAY).toISOString();
    for (const expiresAt of [past, deps.clock.now().toISOString(), 'morgen', '']) {
      await expect(adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt }))
        .rejects.toMatchObject({ code: 'invalid', reason: 'expiry_invalid' });
    }
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([]);
    expect([...deps.directory.emails]).toEqual([]);
    await expect(people.changeAllExpiries(deps, employee, guest.email, past)).rejects.toMatchObject({ code: 'invalid', reason: 'expiry_invalid' });
  });
});

describe('names (S-87)', () => {
  it('cleans a name: trimmed, inner spaces collapsed, composed form', () => {
    expect(cleanName('  Kunde   A  B ', 80)).toBe('Kunde A B');
    expect(cleanName('Müller', 80)).toBe('Müller');
    expect(cleanName('x'.repeat(80), 80)).toBe('x'.repeat(80));
  });

  it('refuses empty, invisible, over-long names and control characters', () => {
    for (const name of ['', '   ', ' ', '​', '​ ﻿', 'x'.repeat(81), 'a\u0000b', 'a\nb', 'a\tb', 'a‮b', 'a b', 'a\u007fb']) {
      expect(cleanName(name, 80), JSON.stringify(name)).toBeNull();
    }
  });

  it('compares names without case, spaces around and diacritics', () => {
    expect(nameKey('  KUNDE  Müller ')).toBe(nameKey('kunde muller'));
    expect(nameKey('Café')).toBe(nameKey('CAFÉ'));
    expect(nameKey('Straße')).toBe(nameKey('STRASSE'));
    expect(nameKey('Kunde A')).not.toBe(nameKey('Kunde B'));
  });

  it('refuses a workspace name the person already sees, on create and on rename', async () => {
    const deps = setup();
    const first = await ws.createWorkspace(deps, employee, 'Kunde Müller');
    for (const name of ['Kunde Müller', ' kunde  MÜLLER ', 'Kunde Muller']) {
      await expect(ws.createWorkspace(deps, employee, name)).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
    }
    const second = await ws.createWorkspace(deps, employee, 'Intern');
    await expect(ws.renameWorkspace(deps, employee, second.id, 'kunde müller')).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
    // Its own name in another spelling is a rename, not a collision.
    expect((await ws.renameWorkspace(deps, employee, first.id, 'KUNDE Müller')).name).toBe('KUNDE Müller');
    expect(await deps.store.listWorkspaces()).toHaveLength(2);
  });

  it('does not reveal a workspace the person cannot see: its name can be used; admins see all', async () => {
    const deps = setup();
    await ws.createWorkspace(deps, employee, 'Geheim');
    expect((await ws.createWorkspace(deps, outsider, 'Geheim')).name).toBe('Geheim');
    await expect(ws.createWorkspace(deps, admin, 'geheim')).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
  });

  it('refuses a folder name that exists on the same level, on create, rename and move', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    const offers = await ws.createFolder(deps, employee, workspace.id, { name: 'Angebote' });
    for (const name of ['Angebote', ' angebote ', 'ANGEBOTE']) {
      await expect(ws.createFolder(deps, employee, workspace.id, { name })).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
    }
    // The same name on another level is fine.
    const inner = await ws.createFolder(deps, employee, workspace.id, { name: 'Angebote', parentId: offers.id });
    const other = await ws.createFolder(deps, employee, workspace.id, { name: 'Verträge' });
    await expect(ws.updateFolder(deps, employee, workspace.id, other.id, { name: 'angebote' })).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
    await expect(ws.updateFolder(deps, employee, workspace.id, inner.id, { parentId: null })).rejects.toMatchObject({ code: 'invalid', reason: 'name_taken' });
    expect((await ws.updateFolder(deps, employee, workspace.id, offers.id, { name: 'ANGEBOTE' })).name).toBe('ANGEBOTE');
    expect(await deps.store.listFolders(workspace.id)).toHaveLength(3);
  });

  it('refuses names that are empty or carry control characters in the service, not only in the contract', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, '  Kunde   A ');
    expect(workspace.name).toBe('Kunde A');
    for (const name of ['', '  ', 'a\u0000b', 'a\nb', 'x'.repeat(81), '​']) {
      await expect(ws.createWorkspace(deps, employee, name)).rejects.toMatchObject({ code: 'invalid', reason: 'name_invalid' });
      await expect(ws.renameWorkspace(deps, employee, workspace.id, name)).rejects.toMatchObject({ code: 'invalid', reason: 'name_invalid' });
      await expect(ws.createFolder(deps, employee, workspace.id, { name })).rejects.toMatchObject({ code: 'invalid', reason: 'name_invalid' });
    }
    expect(await deps.store.listFolders(workspace.id)).toEqual([]);
  });

  it('checks the title of an artifact in the service and allows the same title twice', async () => {
    const deps = setup();
    const first = await adminService.createArtifact(deps, employee, { title: '  Angebot   2027 ', description: '' });
    expect(first.title).toBe('Angebot 2027');
    const second = await adminService.createArtifact(deps, employee, { title: 'Angebot 2027', description: '' });
    expect(second.id).not.toBe(first.id);
    for (const title of ['', '   ', 'a\u0000b', 'a\nb', 'x'.repeat(201)]) {
      await expect(adminService.createArtifact(deps, employee, { title, description: '' })).rejects.toMatchObject({ code: 'invalid', reason: 'name_invalid' });
      await expect(adminService.updateArtifact(deps, employee, first.id, { title })).rejects.toMatchObject({ code: 'invalid', reason: 'name_invalid' });
    }
    expect((await stored(deps, first.id)).title).toBe('Angebot 2027');
  });
});

describe('folders and workspaces keep their shape', () => {
  it('refuses to move a folder into itself or below itself, and to delete one that is not empty', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    const top = await ws.createFolder(deps, employee, workspace.id, { name: 'A' });
    const below = await ws.createFolder(deps, employee, workspace.id, { name: 'B', parentId: top.id });
    for (const parentId of [top.id, below.id]) {
      await expect(ws.updateFolder(deps, employee, workspace.id, top.id, { parentId })).rejects.toMatchObject({ code: 'invalid', reason: 'folder_target' });
    }
    await expect(ws.deleteFolder(deps, employee, workspace.id, top.id)).rejects.toMatchObject({ code: 'invalid', reason: 'not_empty' });
    await adminService.createArtifact(deps, employee, { title: 'T', description: '', workspaceId: workspace.id, folderId: below.id });
    await expect(ws.deleteFolder(deps, employee, workspace.id, below.id)).rejects.toMatchObject({ code: 'invalid', reason: 'not_empty' });
    await expect(ws.deleteWorkspace(deps, employee, workspace.id)).rejects.toMatchObject({ code: 'invalid', reason: 'not_empty' });
  });

  it('keeps one member with edit, whoever asks', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' });
    for (const principal of [employee, admin]) {
      await expect(ws.removeWorkspaceMember(deps, principal, workspace.id, employee.email)).rejects.toMatchObject({ code: 'invalid', reason: 'last_editor' });
      await expect(ws.setWorkspaceMember(deps, principal, workspace.id, { email: employee.email, level: 'share' })).rejects.toMatchObject({ code: 'invalid', reason: 'last_editor' });
    }
  });
});

describe('a request that changes nothing writes nothing', () => {
  it('leaves the artifact untouched when a level or the texts stay the same', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    const before = await stored(deps, artifact.id);
    deps.advance(1000);
    await changeMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    await adminService.updateArtifact(deps, employee, artifact.id, { title: before.title, archived: false });
    expect(await stored(deps, artifact.id)).toEqual(before);
  });

  it('leaves the workspace and the grant untouched when level, name or end stay the same', async () => {
    const deps = setup();
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' });
    const before = await storedWorkspace(deps, workspace.id);
    const artifact = await artifactOf(deps);
    const grant = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    deps.advance(1000);
    await ws.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' });
    await ws.renameWorkspace(deps, employee, workspace.id, 'Kunde');
    expect(await storedWorkspace(deps, workspace.id)).toEqual(before);
    expect(await adminService.changeExpiry(deps, employee, artifact.id, grant.id, grant.expiresAt)).toEqual(grant);
  });
});

describe('the trash', () => {
  it('lets nobody share, change or move an artifact in the trash', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const grant = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'edit' });
    const workspace = await ws.createWorkspace(deps, employee, 'Kunde');
    await moveToTrash(deps, employee, artifact.id);
    const before = await stored(deps, artifact.id);
    const forbidden = { code: 'forbidden' };
    for (const principal of [employee, admin]) {
      await expect(adminService.grantAccess(deps, principal, artifact.id, { email: 'neu@example.com' })).rejects.toMatchObject(forbidden);
      await expect(adminService.changeExpiry(deps, principal, artifact.id, grant.id, null)).rejects.toMatchObject(forbidden);
      await expect(adminService.revokeGrant(deps, principal, artifact.id, grant.id)).rejects.toMatchObject(forbidden);
      await expect(adminService.recordInvitation(deps, principal, artifact.id, grant.id)).rejects.toMatchObject(forbidden);
      await expect(addMember(deps, principal, artifact.id, { email: outsider.email, level: 'read' })).rejects.toMatchObject(forbidden);
      await expect(removeMember(deps, principal, artifact.id, colleague.email)).rejects.toMatchObject(forbidden);
      await expect(adminService.updateArtifact(deps, principal, artifact.id, { title: 'Neu' })).rejects.toMatchObject(forbidden);
      await expect(adminService.uploadFile(deps, principal, artifact.id, 'en-desktop', 'a.html', html)).rejects.toMatchObject(forbidden);
      await expect(ws.moveArtifact(deps, principal, artifact.id, { workspaceId: workspace.id })).rejects.toMatchObject(forbidden);
    }
    await expect(adminService.changeOwner(deps, admin, artifact.id, colleague.email)).rejects.toMatchObject(forbidden);
    expect(await people.removeFromAll(deps, employee, colleague.email)).toEqual({ changed: 0, skipped: 0 });
    expect(await people.revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 0, skipped: 1 });
    expect(await stored(deps, artifact.id)).toEqual(before);
    expect((await moveToTrash(deps, employee, artifact.id)).deletedAt).toBe(before.deletedAt);
  });
});
