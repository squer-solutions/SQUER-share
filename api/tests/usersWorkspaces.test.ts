import { describe, expect, it } from 'vitest';
import type { MemberLevel } from '../src/domain/types.js';
import { handleRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { addMember } from '../src/services/members.js';
import { usersOverview, type UserPerson } from '../src/services/overview.js';
import { changeAllExpiries, extendExpiring, removeFromAll, revokeAllGrants } from '../src/services/people.js';
import { openForInternal } from '../src/services/viewer.js';
import * as ws from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<p>x</p>');
const DAY = 24 * 60 * 60 * 1000;
const LEVELS: MemberLevel[] = ['read', 'share', 'edit'];
const SINGLE = 'einzeln@squer.io';

/**
 * ben has the workspace "Kunde A" with the folder "Pitch"; "Drin" lies in that folder. eva is a
 * member of the workspace with the given level (or not at all). "Drin" has a grant for kunde that
 * ends in three days and a single member (read). ben also owns "Privat" outside the workspace.
 */
async function world(level: MemberLevel | null) {
  const deps = setup();
  const space = await ws.createWorkspace(deps, colleague, 'Kunde A');
  const folder = await ws.createFolder(deps, colleague, space.id, { name: 'Pitch' });
  if (level) await ws.setWorkspaceMember(deps, colleague, space.id, { email: employee.email, level });
  const inside = await adminService.createArtifact(deps, colleague, { title: 'Drin', description: '', workspaceId: space.id, folderId: folder.id });
  await adminService.uploadFile(deps, colleague, inside.id, 'de-desktop', 'x.html', html);
  const soon = new Date(deps.clock.now().getTime() + 3 * DAY).toISOString();
  const grant = await adminService.grantAccess(deps, colleague, inside.id, { email: guest.email, expiresAt: soon });
  await addMember(deps, colleague, inside.id, { email: SINGLE, level: 'read' });
  const outside = await adminService.createArtifact(deps, colleague, { title: 'Privat', description: '' });
  await adminService.grantAccess(deps, colleague, outside.id, { email: guest.email, expiresAt: null });
  return { deps, space, folder, inside, outside, grant };
}

const find = (people: UserPerson[], kind: UserPerson['kind'], email: string) =>
  people.find((person) => person.kind === kind && person.email === email);

describe('users overview with workspaces', () => {
  it.each(LEVELS)('shows a member of the workspace (%s) the people of its artifacts, with the place', async (level) => {
    const { deps, space, inside } = await world(level);
    const people = await usersOverview(deps.store, deps.clock, employee);
    const kunde = find(people, 'external', guest.email);
    // Only the grant in the workspace; ben's private artifact stays hidden.
    expect(kunde?.grants.map((item) => item.artifactId)).toEqual([inside.id]);
    expect(kunde?.grants[0]).toMatchObject({
      canShare: level !== 'read',
      place: { workspaceId: space.id, workspaceName: 'Kunde A', folders: ['Pitch'] },
    });

    const eva = find(people, 'internal', employee.email);
    expect(eva).toMatchObject({ artifactCount: 1, status: 'active' });
    expect(eva?.memberships).toMatchObject([
      { artifactId: inside.id, role: level, canManage: false, viaWorkspace: { id: space.id, name: 'Kunde A' } },
    ]);
    // In a workspace nobody is owner: ben appears as member with "edit" through the workspace.
    expect(find(people, 'internal', colleague.email)?.memberships).toMatchObject([
      { artifactId: inside.id, role: 'edit', canManage: false, viaWorkspace: { id: space.id, name: 'Kunde A' } },
    ]);
    // A single member of the artifact stays a single entry; only "edit" in the workspace manages it.
    expect(find(people, 'internal', SINGLE)?.memberships).toMatchObject([
      { artifactId: inside.id, role: 'read', viaWorkspace: null, canManage: level === 'edit' },
    ]);
  });

  it('shows nothing of a workspace to people outside it, and never anything to externals', async () => {
    const { deps } = await world('read');
    expect(await usersOverview(deps.store, deps.clock, outsider)).toEqual([]);
    expect(await usersOverview(deps.store, deps.clock, guest)).toEqual([]);
    // A forged role on the external sign-in changes nothing.
    expect(await usersOverview(deps.store, deps.clock, { ...guest, roles: ['guest', 'employee', 'share_admin'] })).toEqual([]);
    const without = await world(null);
    expect(await usersOverview(without.deps.store, without.deps.clock, employee)).toEqual([]);
  });

  it('shows an admin every workspace with its members', async () => {
    const { deps, space, inside, outside } = await world('share');
    const people = await usersOverview(deps.store, deps.clock, admin);
    expect(find(people, 'external', guest.email)?.grants.map((item) => item.artifactId).sort()).toEqual([inside.id, outside.id].sort());
    expect(find(people, 'internal', employee.email)?.memberships).toMatchObject([{ role: 'share', viaWorkspace: { id: space.id } }]);
    expect(find(people, 'internal', colleague.email)?.memberships.map((item) => [item.artifactTitle, item.role, item.viaWorkspace?.name ?? null]))
      .toEqual([['Drin', 'edit', 'Kunde A'], ['Privat', 'owner', null]]);
    expect(find(people, 'internal', SINGLE)?.memberships).toMatchObject([{ canManage: true, viaWorkspace: null, place: { folders: ['Pitch'] } }]);
  });

  it('hides the members of the workspace from somebody who is only a single member of one artifact in it', async () => {
    const { deps, inside } = await world('edit');
    const single = { id: 's', provider: 'aad', email: SINGLE, roles: ['employee'] };
    const people = await usersOverview(deps.store, deps.clock, single);
    expect(people.filter((person) => person.kind === 'internal').map((person) => person.email)).toEqual([SINGLE]);
    expect(find(people, 'internal', SINGLE)?.memberships).toMatchObject([{ artifactId: inside.id, role: 'read', viaWorkspace: null, canManage: false }]);
  });

  it('lists a person once per artifact, with the higher of the two levels', async () => {
    const { deps, space, inside } = await world('read');
    await addMember(deps, colleague, inside.id, { email: employee.email, level: 'share' });
    const higher = find(await usersOverview(deps.store, deps.clock, admin), 'internal', employee.email);
    expect(higher?.memberships).toMatchObject([{ artifactId: inside.id, role: 'share', viaWorkspace: null, canManage: true }]);
    await ws.setWorkspaceMember(deps, colleague, space.id, { email: employee.email, level: 'edit' });
    const viaSpace = find(await usersOverview(deps.store, deps.clock, admin), 'internal', employee.email);
    expect(viaSpace?.memberships).toMatchObject([{ artifactId: inside.id, role: 'edit', viaWorkspace: { id: space.id }, canManage: false }]);
  });
});

describe('actions on all artifacts of a person with workspaces', () => {
  it('skips what a member with "read" sees but may not share', async () => {
    const { deps, inside } = await world('read');
    expect(await revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 0, skipped: 1 });
    expect(await extendExpiring(deps, employee, guest.email, 30)).toEqual({ changed: 0, skipped: 1 });
    expect(await removeFromAll(deps, employee, SINGLE)).toEqual({ changed: 0, skipped: 1 });
    expect((await deps.store.listGrantsByArtifact(inside.id))[0]?.revokedAt).toBeNull();
  });

  it('lets a member with "share" change the grants, but not remove members', async () => {
    const { deps, inside, grant } = await world('share');
    expect(await extendExpiring(deps, employee, guest.email, 30)).toEqual({ changed: 1, skipped: 0 });
    const later = new Date(deps.clock.now().getTime() + 60 * DAY).toISOString();
    expect(await changeAllExpiries(deps, employee, guest.email, later)).toEqual({ changed: 1, skipped: 0 });
    expect((await deps.store.getGrant(grant.id))?.expiresAt).toBe(later);
    expect(await removeFromAll(deps, employee, SINGLE)).toEqual({ changed: 0, skipped: 1 });
    expect(await revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 1, skipped: 0 });
    expect((await deps.store.getArtifact(inside.id))?.members.map((member) => member.email)).toEqual([SINGLE]);
  });

  it('lets a member with "edit" remove single members; the membership in the workspace stays', async () => {
    const { deps, space, inside } = await world('edit');
    expect(await removeFromAll(deps, employee, SINGLE)).toEqual({ changed: 1, skipped: 0 });
    expect((await deps.store.getArtifact(inside.id))?.members).toEqual([]);
    // ben has access only through the workspace: nothing to remove, nothing skipped.
    expect(await removeFromAll(deps, employee, colleague.email)).toEqual({ changed: 0, skipped: 0 });
    expect((await deps.store.getWorkspace(space.id))?.members.map((member) => member.email)).toEqual([colleague.email, employee.email]);
  });

  it('neither changes nor counts anything for people outside the workspace and refuses externals', async () => {
    const { deps, grant } = await world(null);
    expect(await revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 0, skipped: 0 });
    expect(await removeFromAll(deps, outsider, SINGLE)).toEqual({ changed: 0, skipped: 0 });
    await expect(revokeAllGrants(deps, guest, guest.email)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(removeFromAll(deps, guest, SINGLE)).rejects.toMatchObject({ code: 'forbidden' });
    expect((await deps.store.getGrant(grant.id))?.revokedAt).toBeNull();
  });
});

describe('viewer and upload report inside a workspace', () => {
  it.each(LEVELS)('opens /a/<id> for a member of the workspace (%s)', async (level) => {
    const { deps, inside } = await world(level);
    const opened = await openForInternal(deps, employee, inside.id, { language: 'de', device: 'desktop' });
    expect(opened).toMatchObject({ variant: 'de-desktop', access: { view: true, level } });
  });

  it('answers not_found for everybody else', async () => {
    const { deps, inside } = await world(null);
    const wish = { language: 'de', device: 'desktop' } as const;
    await expect(openForInternal(deps, employee, inside.id, wish)).rejects.toMatchObject({ code: 'not_found' });
    await expect(openForInternal(deps, guest, inside.id, wish)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('returns the inspection report for an upload through the connector into a workspace', async () => {
    const { deps, space, folder } = await world('edit');
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await handleRpc(deps, employee, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
      if (!response || !('result' in response)) throw new Error('no result');
      const result = response.result as { content: { text: string }[]; isError: boolean };
      return { data: JSON.parse(result.content[0]?.text ?? 'null'), isError: result.isError };
    };
    const created = await call('create_artifact', { title: 'Neu', workspaceId: space.id, folderId: folder.id });
    expect(created.data).toMatchObject({ workspaceId: space.id, folderId: folder.id });
    const uploaded = await call('upload_version', {
      artifactId: created.data.id, variant: 'de-desktop', fileName: 'neu.de-desktop.html', text: '<p>ohne Gerüst</p>',
    });
    expect(uploaded.isError).toBe(false);
    expect(['ok', 'note', 'warning']).toContain(uploaded.data.report.verdict);
    expect(uploaded.data.report.findings.length).toBeGreaterThan(0);
    expect(uploaded.data.variants[0].inspection.verdict).toBe(uploaded.data.report.verdict);
    // The list of the workspace carries the worst verdict.
    const listed = await adminService.listArtifacts(deps, employee, { workspaceId: space.id, folderId: folder.id });
    expect(listed.find((item) => item.id === created.data.id)).toMatchObject({ verdict: uploaded.data.report.verdict, grants: 0 });
  });
});
