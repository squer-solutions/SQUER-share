import { describe, expect, it } from 'vitest';
import { accessOf, workspaceLevel } from '../src/domain/access.js';
import type { Artifact, Folder, MemberLevel, Principal, Workspace } from '../src/domain/types.js';
import { folderPath, hasEditor, MAX_FOLDER_DEPTH, mayCreateFolder, mayMoveFolder, subtreeIds } from '../src/domain/workspaces.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { listForGuest } from '../src/services/guest.js';
import { addMember, changeMember } from '../src/services/members.js';
import { listTrash, moveToTrash, restoreFromTrash } from '../src/services/trash.js';
import { openForInternal } from '../src/services/viewer.js';
import * as ws from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<h1>x</h1>');
const LEVELS: MemberLevel[] = ['read', 'share', 'edit'];
const person = (email: string): Principal => ({ id: email, provider: 'aad', email, roles: ['employee'] });
const stamp = '2026-12-01T00:00:00Z';

function workspace(members: [string, MemberLevel][]): Workspace {
  return {
    id: 'w1', name: 'Kunde', defaultExpiry: null, createdAt: stamp, createdBy: 'x@squer.io', updatedAt: stamp, updatedBy: 'x@squer.io',
    members: members.map(([email, level]) => ({ email, level, addedAt: stamp, addedBy: 'x@squer.io' })),
  };
}

function artifact(changes: Partial<Artifact> = {}): Artifact {
  return {
    id: 'a', title: 'T', description: '', titleEn: '', descriptionEn: '', variants: [], createdAt: stamp, createdBy: 'owner@squer.io',
    updatedAt: stamp, updatedBy: 'owner@squer.io', archivedAt: null, ownerEmail: 'owner@squer.io', members: [],
    deletedAt: null, deletedBy: null, workspaceId: 'w1', folderId: null, ...changes,
  };
}

describe('accessOf with a workspace', () => {
  const space = workspace([['read@squer.io', 'read'], ['share@squer.io', 'share'], ['edit@squer.io', 'edit'], [guest.email, 'edit']]);
  /** given null: no workspace is passed to accessOf. */
  const rights = (principal: Principal, item = artifact(), given: Workspace | null = space) => {
    const { view, share, edit, delete: del, manageMembers, owner, level } = accessOf(principal, item, given ?? undefined);
    return { view, share, edit, del, manageMembers, owner, level };
  };

  it('gives every level of the workspace its rights on the artifact', () => {
    expect(rights(person('read@squer.io'))).toEqual({ view: true, share: false, edit: false, del: false, manageMembers: false, owner: false, level: 'read' });
    expect(rights(person('share@squer.io'))).toEqual({ view: true, share: true, edit: false, del: false, manageMembers: false, owner: false, level: 'share' });
    expect(rights(person('edit@squer.io'))).toEqual({ view: true, share: true, edit: true, del: true, manageMembers: true, owner: false, level: 'edit' });
    expect(rights(admin)).toEqual({ view: true, share: true, edit: true, del: true, manageMembers: true, owner: false, level: 'edit' });
    expect(rights(outsider).view).toBe(false);
  });

  it('never gives externals anything, also as member of the workspace or with forged roles', () => {
    const forged: Principal = { ...guest, roles: ['guest', 'employee', 'share_admin'] };
    for (const principal of [guest, forged]) {
      expect(workspaceLevel(principal, space)).toBeNull();
      expect(rights(principal)).toEqual({ view: false, share: false, edit: false, del: false, manageMembers: false, owner: false, level: null });
    }
    // A SQUER sign-in without an internal role is no member either.
    expect(workspaceLevel({ ...person('edit@squer.io'), roles: [] }, space)).toBeNull();
  });

  it('has no owner inside a workspace: who brought it in has only the level of the workspace', () => {
    expect(rights(person('owner@squer.io')).view).toBe(false);
    const withOwner = workspace([['owner@squer.io', 'read']]);
    expect(rights(person('owner@squer.io'), artifact(), withOwner)).toMatchObject({ view: true, edit: false, owner: false });
  });

  it('adds a single member entry on the artifact; the higher level wins', () => {
    const single = (level: MemberLevel) => artifact({ members: [{ email: 'read@squer.io', level, addedAt: stamp, addedBy: 'x' }] });
    expect(rights(person('read@squer.io'), single('edit'))).toMatchObject({ edit: true, del: true, manageMembers: false, level: 'edit' });
    const outside = artifact({ members: [{ email: outsider.email, level: 'share', addedAt: stamp, addedBy: 'x' }] });
    expect(rights(outsider, outside)).toMatchObject({ view: true, share: true, edit: false, level: 'share' });
    const lower = artifact({ members: [{ email: 'share@squer.io', level: 'read', addedAt: stamp, addedBy: 'x' }] });
    expect(rights(person('share@squer.io'), lower).level).toBe('share');
  });

  it('gives nothing through a workspace that is missing or another one', () => {
    expect(rights(person('edit@squer.io'), artifact(), null).view).toBe(false);
    expect(rights(person('edit@squer.io'), artifact({ workspaceId: 'w2' })).view).toBe(false);
    expect(rights(admin, artifact(), null).edit).toBe(true);
  });

  it('shows the trash of a workspace only to its members with edit and to admins', () => {
    const deleted = artifact({ deletedAt: stamp, deletedBy: 'edit@squer.io' });
    expect(rights(person('edit@squer.io'), deleted)).toMatchObject({ view: true, del: true, edit: false, share: false });
    expect(rights(admin, deleted)).toMatchObject({ view: true, del: true, edit: false });
    expect(rights(person('share@squer.io'), deleted).view).toBe(false);
    expect(rights(person('read@squer.io'), deleted).view).toBe(false);
  });

  it('keeps private spaces as before: owner everything, strangers nothing', () => {
    const own = artifact({ workspaceId: null });
    expect(rights(person('owner@squer.io'), own, null)).toMatchObject({ edit: true, owner: true, level: 'edit' });
    expect(rights(person('edit@squer.io'), own, space).view).toBe(false);
  });
});

describe('folder tree', () => {
  const folder = (id: string, parentId: string | null): Folder => ({ id, workspaceId: 'w1', parentId, name: id, createdAt: stamp, createdBy: 'x' });
  const tree = [folder('a', null), folder('b', 'a'), folder('c', 'b'), folder('d', null)];

  it('builds the path and the subtree', () => {
    expect(folderPath(tree, 'c').map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(folderPath(tree, null)).toEqual([]);
    expect(folderPath(tree, 'unknown')).toEqual([]);
    expect(subtreeIds(tree, 'a').sort()).toEqual(['a', 'b', 'c']);
  });

  it('prevents cycles: not into itself or a subfolder, not under an unknown folder', () => {
    expect(mayMoveFolder(tree, 'a', 'a')).toBe(false);
    expect(mayMoveFolder(tree, 'a', 'c')).toBe(false);
    expect(mayMoveFolder(tree, 'a', 'unknown')).toBe(false);
    expect(mayMoveFolder(tree, 'c', 'd')).toBe(true);
    expect(mayMoveFolder(tree, 'a', 'd')).toBe(true);
    expect(mayMoveFolder(tree, 'b', null)).toBe(true);
  });

  it('survives a cycle already stored and limits the depth', () => {
    const broken = [folder('x', 'y'), folder('y', 'x')];
    expect(folderPath(broken, 'x').length).toBeLessThanOrEqual(2);
    const chain = Array.from({ length: MAX_FOLDER_DEPTH }, (_, index) => folder(`f${index}`, index === 0 ? null : `f${index - 1}`));
    expect(mayCreateFolder(chain, `f${MAX_FOLDER_DEPTH - 2}`)).toBe(true);
    expect(mayCreateFolder(chain, `f${MAX_FOLDER_DEPTH - 1}`)).toBe(false);
    expect(mayCreateFolder(chain, 'unknown')).toBe(false);
    expect(mayMoveFolder([...chain, ...tree], 'a', `f${MAX_FOLDER_DEPTH - 3}`)).toBe(false);
    expect(mayMoveFolder([...chain, ...tree], 'd', `f${MAX_FOLDER_DEPTH - 2}`)).toBe(true);
  });

  it('needs one member with edit', () => {
    expect(hasEditor(workspace([['a@squer.io', 'share'], ['b@squer.io', 'edit']]).members)).toBe(true);
    expect(hasEditor(workspace([['a@squer.io', 'share']]).members)).toBe(false);
  });
});

/** employee creates a workspace; colleague is member with the given level, outsider is none. */
async function world(level: MemberLevel = 'read') {
  const deps = setup();
  const space = await ws.createWorkspace(deps, employee, ' Kunde A ');
  await ws.setWorkspaceMember(deps, employee, space.id, { email: colleague.email, level });
  const folder = await ws.createFolder(deps, employee, space.id, { name: 'Pitch' });
  const inside = await adminService.createArtifact(deps, employee, { title: 'Im Workspace', description: '', workspaceId: space.id, folderId: folder.id });
  await adminService.uploadFile(deps, employee, inside.id, 'de-desktop', 'x.html', html);
  const own = await adminService.createArtifact(deps, employee, { title: 'Eigenes', description: '' });
  return { deps, space, folder, inside, own };
}

const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();

describe('workspaces: members and names', () => {
  it('makes the creator the first member with edit and trims the name', async () => {
    const { space } = await world();
    expect(space.name).toBe('Kunde A');
    expect(space.members[0]).toMatchObject({ email: employee.email, level: 'edit' });
  });

  it('lets only members with edit and admins manage; others get forbidden, strangers not_found', async () => {
    const { deps, space } = await world('share');
    await expect(ws.renameWorkspace(deps, colleague, space.id, 'Neu')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.setWorkspaceMember(deps, colleague, space.id, { email: 'x@squer.io', level: 'read' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.createFolder(deps, colleague, space.id, { name: 'X' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.renameWorkspace(deps, outsider, space.id, 'Neu')).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.renameWorkspace(deps, guest, space.id, 'Neu')).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.createWorkspace(deps, guest, 'Fremd')).rejects.toMatchObject({ code: 'forbidden' });
    expect((await ws.renameWorkspace(deps, admin, space.id, 'Admin war da')).name).toBe('Admin war da');
    await expect(ws.renameWorkspace(deps, employee, space.id, '  ')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('keeps at least one member with edit', async () => {
    const { deps, space } = await world('share');
    await expect(ws.removeWorkspaceMember(deps, employee, space.id, employee.email)).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.setWorkspaceMember(deps, employee, space.id, { email: employee.email, level: 'share' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.removeWorkspaceMember(deps, admin, space.id, employee.email)).rejects.toMatchObject({ code: 'invalid' });
    await ws.setWorkspaceMember(deps, employee, space.id, { email: colleague.email, level: 'edit' });
    const left = await ws.removeWorkspaceMember(deps, employee, space.id, employee.email);
    expect(left.members.map((member) => member.email)).toEqual([colleague.email]);
    await expect(ws.removeWorkspaceMember(deps, colleague, space.id, 'nobody@squer.io')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('deletes a workspace only when no artifact lies in it, the trash included', async () => {
    const { deps, space, inside } = await world();
    await expect(ws.deleteWorkspace(deps, employee, space.id)).rejects.toMatchObject({ code: 'invalid' });
    await moveToTrash(deps, employee, inside.id);
    await expect(ws.deleteWorkspace(deps, employee, space.id)).rejects.toMatchObject({ code: 'invalid' });
    await restoreFromTrash(deps, employee, inside.id);
    await ws.moveArtifact(deps, employee, inside.id, { workspaceId: null });
    await expect(ws.deleteWorkspace(deps, colleague, space.id)).rejects.toMatchObject({ code: 'forbidden' });
    await ws.deleteWorkspace(deps, employee, space.id);
    expect(await deps.store.getWorkspace(space.id)).toBeUndefined();
    expect(await deps.store.listFolders(space.id)).toEqual([]);
  });
});

describe('workspaces: rights of members on the artifacts in it', () => {
  for (const level of LEVELS) {
    it(`level ${level}`, async () => {
      const { deps, inside } = await world(level);
      const details = await adminService.artifactDetails(deps, colleague, inside.id);
      expect(details.access.level).toBe(level);
      expect(details.place.workspace?.name).toBe('Kunde A');
      expect(details.place.folders.map((item) => item.name)).toEqual(['Pitch']);
      expect((await openForInternal(deps, colleague, inside.id, { language: 'de', device: 'desktop' })).variant).toBe('de-desktop');
      const share = adminService.grantAccess(deps, colleague, inside.id, { email: 'kunde@example.com', expiresAt: null });
      const change = adminService.updateArtifact(deps, colleague, inside.id, { title: 'Neu' });
      if (level === 'read') await expect(share).rejects.toMatchObject({ code: 'forbidden' }); else await share;
      if (level === 'edit') await change; else await expect(change).rejects.toMatchObject({ code: 'forbidden' });
      const trash = moveToTrash(deps, colleague, inside.id);
      if (level === 'edit') await trash; else await expect(trash).rejects.toMatchObject({ code: 'forbidden' });
    });
  }

  it('hides the workspace and its artifacts from non-members; admins see them', async () => {
    const { deps, space, inside } = await world();
    await expect(adminService.artifactDetails(deps, outsider, inside.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.listArtifacts(deps, outsider, { workspaceId: space.id, folderId: null })).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.artifactDetails(deps, guest, inside.id)).rejects.toMatchObject({ code: 'not_found' });
    expect(await listForGuest(deps, guest)).toEqual([]);
    expect((await adminService.artifactDetails(deps, admin, inside.id)).access.edit).toBe(true);
    expect((await ws.sidebar(deps, outsider)).workspaces).toEqual([]);
    expect((await ws.sidebar(deps, guest)).workspaces).toEqual([]);
    expect((await ws.sidebar(deps, admin)).workspaces.map((item) => item.id)).toEqual([space.id]);
  });

  it('lets workspace members with share add single members up to their level; edit manages them', async () => {
    const { deps, inside } = await world('share');
    await addMember(deps, colleague, inside.id, { email: 'neu@squer.io', level: 'share' });
    await expect(addMember(deps, colleague, inside.id, { email: 'mehr@squer.io', level: 'edit' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(changeMember(deps, colleague, inside.id, { email: 'neu@squer.io', level: 'read' })).rejects.toMatchObject({ code: 'forbidden' });
    await changeMember(deps, employee, inside.id, { email: 'neu@squer.io', level: 'read' });
    expect((await adminService.artifactDetails(deps, person('neu@squer.io'), inside.id)).place.workspace).toMatchObject({ memberCount: 2, memberEmails: [] });
    await expect(adminService.changeOwner(deps, admin, inside.id, colleague.email)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('creates in a workspace only with edit there, and only in its own folders', async () => {
    const { deps, space, folder } = await world('share');
    const other = await ws.createWorkspace(deps, colleague, 'Anderer');
    const create = (principal: Principal, workspaceId: string | null, folderId: string | null) =>
      adminService.createArtifact(deps, principal, { title: 'X', description: '', workspaceId, folderId });
    await expect(create(colleague, space.id, null)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(create(outsider, space.id, null)).rejects.toMatchObject({ code: 'not_found' });
    await expect(create(colleague, other.id, folder.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(create(employee, null, folder.id)).rejects.toMatchObject({ code: 'invalid' });
    expect(await create(admin, space.id, folder.id)).toMatchObject({ workspaceId: space.id, folderId: folder.id });
  });
});

describe('lists by place', () => {
  it('lists a workspace level by level, the private space and what was shared one by one', async () => {
    const { deps, space, folder, inside, own } = await world('read');
    const top = await adminService.createArtifact(deps, employee, { title: 'Oben', description: '', workspaceId: space.id });
    const foreign = await adminService.createArtifact(deps, colleague, { title: 'Von Ben', description: '' });
    await addMember(deps, colleague, foreign.id, { email: employee.email, level: 'read' });
    const list = async (principal: Principal, place: adminService.ListPlace) => ids(await adminService.listArtifacts(deps, principal, place));

    expect(await list(employee, { workspaceId: space.id, folderId: null })).toEqual([top.id]);
    expect(await list(employee, { workspaceId: space.id, folderId: folder.id })).toEqual([inside.id]);
    expect(await list(colleague, { workspaceId: space.id, folderId: folder.id })).toEqual([inside.id]);
    expect(await list(employee, 'mine')).toEqual([own.id]);
    expect(await list(employee, 'shared')).toEqual([foreign.id]);
    expect(await list(employee, 'all')).toEqual(ids([top, inside, own, foreign]));
    // What lies in a workspace the person belongs to is not "shared with me", and not "mine".
    expect(await list(colleague, 'shared')).toEqual([]);
    expect(await list(colleague, 'mine')).toEqual([foreign.id]);
    expect(await list(colleague, 'all')).toEqual(ids([top, inside, foreign]));
    expect(await list(admin, 'all')).toEqual(ids([top, inside, own, foreign]));
    expect(await list(admin, 'shared')).toEqual([]);
    expect(await list(admin, 'mine')).toEqual([]);
    expect(await list(guest, 'all')).toEqual([]);
  });

  it('lists an artifact of a foreign workspace under "shared" when it was shared one by one', async () => {
    const { deps, inside } = await world();
    await addMember(deps, employee, inside.id, { email: outsider.email, level: 'read' });
    expect(ids(await adminService.listArtifacts(deps, outsider, 'shared'))).toEqual([inside.id]);
    // The same entry for a member of the workspace does not move it into "shared".
    await addMember(deps, employee, inside.id, { email: colleague.email, level: 'edit' });
    expect(await adminService.listArtifacts(deps, colleague, 'shared')).toEqual([]);
  });

  it('counts for the sidebar what each list shows', async () => {
    const { deps, space, folder, inside } = await world('edit');
    const gone = await adminService.createArtifact(deps, employee, { title: 'Weg', description: '', workspaceId: space.id });
    await moveToTrash(deps, employee, gone.id);
    const mine = await ws.sidebar(deps, employee);
    expect(mine.counts).toEqual({ mine: 1, shared: 0, all: 2, trash: 1 });
    expect(mine.workspaces[0]).toMatchObject({ id: space.id, level: 'edit', artifacts: 1 });
    expect(mine.workspaces[0]?.folders).toMatchObject([{ id: folder.id, artifacts: 1 }]);
    const theirs = await ws.sidebar(deps, colleague);
    expect(theirs.counts).toEqual({ mine: 0, shared: 0, all: 1, trash: 1 });
    expect(ids(await listTrash(deps, colleague))).toEqual([gone.id]);
    expect(await listTrash(deps, outsider)).toEqual([]);
    expect(inside.workspaceId).toBe(space.id);
  });
});

describe('moving artifacts', () => {
  it('moves into a workspace only with edit on the artifact and edit in the target', async () => {
    const { deps, space, folder, own } = await world('share');
    await addMember(deps, employee, own.id, { email: colleague.email, level: 'edit' });
    await expect(ws.moveArtifact(deps, colleague, own.id, { workspaceId: space.id })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.moveArtifact(deps, outsider, own.id, { workspaceId: space.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.moveArtifact(deps, employee, own.id, { workspaceId: null })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.moveArtifact(deps, employee, own.id, { workspaceId: space.id, folderId: '00000000-0000-4000-8000-00000000ffff' })).rejects.toMatchObject({ code: 'not_found' });
    const grant = await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: null });
    const moved = await ws.moveArtifact(deps, employee, own.id, { workspaceId: space.id, folderId: folder.id });
    expect(moved).toMatchObject({ workspaceId: space.id, folderId: folder.id });
    // Single members and external grants stay on the artifact.
    expect(moved.members.map((member) => member.email)).toEqual([colleague.email]);
    expect((await deps.store.getGrant(grant.id))?.revokedAt).toBeNull();
  });

  it('keeps the previous owner as member with edit when somebody else moves it into a workspace', async () => {
    const { deps, space } = await world('edit');
    const theirs = await adminService.createArtifact(deps, outsider, { title: 'Von Olaf', description: '' });
    await addMember(deps, outsider, theirs.id, { email: colleague.email, level: 'edit' });
    const moved = await ws.moveArtifact(deps, colleague, theirs.id, { workspaceId: space.id });
    expect(moved.members.find((member) => member.email === outsider.email)?.level).toBe('edit');
    expect((await adminService.artifactDetails(deps, outsider, theirs.id)).access).toMatchObject({ edit: true, manageMembers: false, owner: false });
  });

  it('moves between folders and out only with edit in the workspace it lies in', async () => {
    const { deps, space, folder, inside } = await world('share');
    await addMember(deps, employee, inside.id, { email: outsider.email, level: 'edit' });
    // Edit on the artifact alone does not take it out of the workspace or rearrange it.
    await expect(ws.moveArtifact(deps, outsider, inside.id, { workspaceId: null })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.moveArtifact(deps, colleague, inside.id, { workspaceId: space.id })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await ws.moveArtifact(deps, employee, inside.id, { workspaceId: space.id })).folderId).toBeNull();
    expect((await ws.moveArtifact(deps, admin, inside.id, { workspaceId: space.id, folderId: folder.id })).folderId).toBe(folder.id);
    const out = await ws.moveArtifact(deps, employee, inside.id, { workspaceId: null });
    expect(out).toMatchObject({ workspaceId: null, folderId: null, ownerEmail: employee.email });
    await expect(adminService.artifactDetails(deps, colleague, inside.id)).rejects.toMatchObject({ code: 'not_found' });
    expect((await adminService.artifactDetails(deps, outsider, inside.id)).access.edit).toBe(true);
  });

  it('does not move artifacts in the trash', async () => {
    const { deps, space, own } = await world();
    await moveToTrash(deps, employee, own.id);
    await expect(ws.moveArtifact(deps, employee, own.id, { workspaceId: space.id })).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('folders', () => {
  it('renames, nests and refuses cycles and foreign parents', async () => {
    const { deps, space, folder } = await world();
    const child = await ws.createFolder(deps, employee, space.id, { name: 'Unterordner', parentId: folder.id });
    expect((await ws.updateFolder(deps, employee, space.id, child.id, { name: 'Neu' })).name).toBe('Neu');
    await expect(ws.updateFolder(deps, employee, space.id, folder.id, { parentId: child.id })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.updateFolder(deps, employee, space.id, folder.id, { parentId: folder.id })).rejects.toMatchObject({ code: 'invalid' });
    expect((await ws.updateFolder(deps, employee, space.id, child.id, { parentId: null })).parentId).toBeNull();
    const other = await ws.createWorkspace(deps, employee, 'Anderer');
    const foreign = await ws.createFolder(deps, employee, other.id, { name: 'Fremd' });
    await expect(ws.updateFolder(deps, employee, space.id, child.id, { parentId: foreign.id })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.updateFolder(deps, employee, other.id, child.id, { name: 'X' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.createFolder(deps, employee, space.id, { name: 'X', parentId: foreign.id })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.updateFolder(deps, colleague, space.id, child.id, { name: 'X' })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('deletes only empty folders; artifacts in the trash come back at the top level', async () => {
    const { deps, space, folder, inside } = await world();
    const child = await ws.createFolder(deps, employee, space.id, { name: 'Unterordner', parentId: folder.id });
    await expect(ws.deleteFolder(deps, employee, space.id, folder.id)).rejects.toMatchObject({ code: 'invalid' });
    await ws.deleteFolder(deps, employee, space.id, child.id);
    await expect(ws.deleteFolder(deps, employee, space.id, folder.id)).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.deleteFolder(deps, colleague, space.id, folder.id)).rejects.toMatchObject({ code: 'forbidden' });
    await moveToTrash(deps, employee, inside.id);
    await ws.deleteFolder(deps, employee, space.id, folder.id);
    expect(await deps.store.getFolder(folder.id)).toBeUndefined();
    const restored = await restoreFromTrash(deps, employee, inside.id);
    expect(restored).toMatchObject({ workspaceId: space.id, folderId: null });
  });
});

describe('artifacts written before workspaces existed', () => {
  it('are read as lying in the private space of their owner', async () => {
    const { deps } = await world();
    const { workspaceId: _w, folderId: _f, ...old } = artifact({ id: 'old', ownerEmail: employee.email });
    await deps.store.putArtifact(old as Artifact);
    const read = await deps.store.getArtifact('old');
    expect(read).toMatchObject({ workspaceId: null, folderId: null });
    expect((await adminService.artifactDetails(deps, employee, 'old')).access.owner).toBe(true);
    expect((await adminService.listArtifacts(deps, employee, 'mine')).map((item) => item.id)).toContain('old');
    // A folder without a workspace is dropped on read.
    await deps.store.putArtifact({ ...(old as Artifact), workspaceId: null, folderId: 'f' });
    expect((await deps.store.getArtifact('old'))?.folderId).toBeNull();
  });
});

describe('MCP tools with workspaces', () => {
  const rpc = (name: string, args: Record<string, unknown>) =>
    parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  async function call(deps: ReturnType<typeof setup>, principal: Principal, name: string, args: Record<string, unknown> = {}) {
    const message = rpc(name, args);
    const answer = message ? await handleRpc(deps, principal, message) : undefined;
    const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
    return { isError: result?.isError ?? true, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? 'null') : undefined };
  }

  it('lists workspaces, creates in one and lists by place, with the rights of the person', async () => {
    const { deps, space, folder, inside } = await world('read');
    const spaces = await call(deps, colleague, 'list_workspaces');
    expect(spaces.data).toMatchObject([{ id: space.id, name: 'Kunde A', level: 'read', folders: [{ id: folder.id, name: 'Pitch' }] }]);
    expect((await call(deps, outsider, 'list_workspaces')).data).toEqual([]);

    const listed = await call(deps, colleague, 'list_artifacts', { workspaceId: space.id, folderId: folder.id });
    expect(listed.data.map((item: { id: string }) => item.id)).toEqual([inside.id]);
    expect((await call(deps, outsider, 'list_artifacts', { workspaceId: space.id })).isError).toBe(true);
    expect((await call(deps, colleague, 'get_artifact', { artifactId: inside.id })).data.access.level).toBe('read');

    expect((await call(deps, colleague, 'create_artifact', { title: 'X', workspaceId: space.id })).isError).toBe(true);
    const created = await call(deps, employee, 'create_artifact', { title: 'Neu', workspaceId: space.id, folderId: folder.id });
    expect(created.data).toMatchObject({ workspaceId: space.id, folderId: folder.id });
    expect((await call(deps, colleague, 'delete_artifact', { artifactId: inside.id })).isError).toBe(true);
    expect((await call(deps, employee, 'delete_artifact', { artifactId: inside.id })).isError).toBe(false);
  });

  it('speaks of deactivating, not of an archive', async () => {
    const { deps } = await world();
    const message = parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const answer = message ? await handleRpc(deps, employee, message) : undefined;
    expect(JSON.stringify(answer).toLowerCase()).not.toContain('archiv');
  });
});
