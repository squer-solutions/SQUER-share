import { describe, expect, it } from 'vitest';
import { createGrant, updateWorkspace } from '../src/contracts/schemas.js';
import { defaultExpiresAt, isDefaultExpiry, parseDefaultExpiry, storedDefaultExpiry, STANDARD_GRANT_DAYS } from '../src/domain/expiry.js';
import type { Principal } from '../src/domain/types.js';
import { isInternalAddress } from '../src/domain/workspaces.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { TOOLS } from '../src/mcp/tools.js';
import * as adminService from '../src/services/admin.js';
import * as ws from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const html = new TextEncoder().encode('<h1>x</h1>');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

type Deps = ReturnType<typeof setup> & { internalDomains?: readonly string[] };

/** Calls a tool as the connector does; data is the parsed answer, or the error text ("code: message"). */
async function call(deps: Deps, principal: Principal, name: string, args: Record<string, unknown> = {}) {
  const answer = await handleRpc(deps, principal, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })!);
  const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
  const text = result?.content[0]?.text ?? '';
  return { isError: result?.isError ?? true, error: result?.isError ? text : '', data: result && !result.isError ? JSON.parse(text) : undefined };
}

/** A workspace of the colleague (edit) with the employee at the given level; the outsider is no member. */
async function space(deps: Deps, level: 'read' | 'share' | 'edit' = 'read') {
  const created = await ws.createWorkspace(deps, colleague, 'Kunde A');
  await ws.setWorkspaceMember(deps, colleague, created.id, { email: employee.email, level });
  return created;
}

describe('default expiry of a workspace (S-76)', () => {
  it('reads and writes the setting as one column', () => {
    for (const value of [null, 'unlimited', 1, 30, 730] as const) expect(parseDefaultExpiry(storedDefaultExpiry(value))).toBe(value);
    for (const stored of ['0', '731', '-5', '3.5', 'forever', '9999']) expect(parseDefaultExpiry(stored)).toBeNull();
    expect([0, 731, 1.5, '30', undefined, 'never'].some(isDefaultExpiry)).toBe(false);
  });

  it('computes the expiry of a new grant from the setting, otherwise the standard', () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(defaultExpiresAt('unlimited', now)).toBeNull();
    expect(defaultExpiresAt(7, now)).toBe('2026-12-08T10:00:00.000Z');
    expect(STANDARD_GRANT_DAYS).toBe(30);
    expect(defaultExpiresAt(null, now)).toBe('2026-12-31T10:00:00.000Z');
    expect(defaultExpiresAt(undefined, now)).toBe('2026-12-31T10:00:00.000Z');
  });

  it('is changed by members with edit and admins only', async () => {
    const deps = setup();
    const created = await space(deps, 'share');
    expect(created.defaultExpiry).toBeNull();
    expect((await ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 14)).defaultExpiry).toBe(14);
    expect((await ws.setWorkspaceDefaultExpiry(deps, admin, created.id, 'unlimited')).defaultExpiry).toBe('unlimited');
    await expect(ws.setWorkspaceDefaultExpiry(deps, employee, created.id, 7)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ws.setWorkspaceDefaultExpiry(deps, outsider, created.id, 7)).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.setWorkspaceDefaultExpiry(deps, guest, created.id, 7)).rejects.toMatchObject({ code: 'not_found' });
    await expect(ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 0)).rejects.toMatchObject({ code: 'invalid' });
    await expect(ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 731)).rejects.toMatchObject({ code: 'invalid' });
    expect((await deps.store.getWorkspace(created.id))?.defaultExpiry).toBe('unlimited');
    expect((await ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, null)).defaultExpiry).toBeNull();
  });

  it('applies to a new grant without expiry, never to a given expiry and never to existing grants', async () => {
    const deps = setup();
    const created = await space(deps, 'share');
    const inside = await adminService.createArtifact(deps, colleague, { title: 'Im Workspace', description: '', workspaceId: created.id });
    const own = await adminService.createArtifact(deps, colleague, { title: 'Privat', description: '' });
    const now = deps.clock.now().getTime();
    const days = (expiresAt: string | null) => (expiresAt === null ? null : (new Date(expiresAt).getTime() - now) / DAY);

    // Not set: the standard of 30 days, in a workspace and in a private space.
    const first = await adminService.grantAccess(deps, employee, inside.id, { email: 'a@example.com' });
    expect(days(first.expiresAt)).toBe(30);
    expect(days((await adminService.grantAccess(deps, colleague, own.id, { email: 'a@example.com' })).expiresAt)).toBe(30);

    await ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 7);
    expect(days((await adminService.grantAccess(deps, employee, inside.id, { email: 'b@example.com' })).expiresAt)).toBe(7);
    // A chosen expiry wins, also "unlimited" (null).
    expect((await adminService.grantAccess(deps, employee, inside.id, { email: 'c@example.com', expiresAt: null })).expiresAt).toBeNull();
    expect(days((await adminService.grantAccess(deps, employee, inside.id, { email: 'd@example.com', expiresAt: new Date(now + 90 * DAY).toISOString() })).expiresAt)).toBe(90);
    // The private space does not follow any workspace.
    expect(days((await adminService.grantAccess(deps, colleague, own.id, { email: 'b@example.com' })).expiresAt)).toBe(30);

    await ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 'unlimited');
    expect((await adminService.grantAccess(deps, employee, inside.id, { email: 'e@example.com' })).expiresAt).toBeNull();
    // The grants given before keep their expiry.
    const grants = await deps.store.listGrantsByArtifact(inside.id);
    expect(days(grants.find((grant) => grant.id === first.id)?.expiresAt ?? null)).toBe(30);
    expect(days(grants.find((grant) => grant.email === 'b@example.com')?.expiresAt ?? null)).toBe(7);

    // After moving out, the default of the workspace no longer applies.
    await ws.moveArtifact(deps, colleague, inside.id, { workspaceId: null });
    expect(days((await adminService.grantAccess(deps, colleague, inside.id, { email: 'f@example.com' })).expiresAt)).toBe(30);
  });

  it('shows the setting with the place of an artifact and validates the request bodies', async () => {
    const deps = setup();
    const created = await space(deps);
    await ws.setWorkspaceDefaultExpiry(deps, colleague, created.id, 90);
    const inside = await adminService.createArtifact(deps, colleague, { title: 'T', description: '', workspaceId: created.id });
    expect((await adminService.artifactDetails(deps, employee, inside.id)).place.workspace?.defaultExpiry).toBe(90);

    expect(createGrant.parse({ email: 'a@example.com' }).expiresAt).toBeUndefined();
    expect(createGrant.parse({ email: 'a@example.com', expiresAt: null }).expiresAt).toBeNull();
    expect(updateWorkspace.safeParse({}).success).toBe(false);
    expect(updateWorkspace.safeParse({ defaultExpiry: 0 }).success).toBe(false);
    expect(updateWorkspace.safeParse({ defaultExpiry: 'forever' }).success).toBe(false);
    expect(updateWorkspace.parse({ defaultExpiry: null })).toEqual({ defaultExpiry: null });
    expect(updateWorkspace.parse({ name: ' Neu ', defaultExpiry: 'unlimited' })).toEqual({ name: 'Neu', defaultExpiry: 'unlimited' });
  });
});

describe('internal addresses (S-78)', () => {
  it('accepts only the exact internal domains', () => {
    expect(isInternalAddress('eva@squer.io', ['squer.io'])).toBe(true);
    expect(isInternalAddress('eva@nook.example', ['squer.io', 'nook.example'])).toBe(true);
    for (const email of ['kunde@example.com', 'eva@mail.squer.io', 'eva@squer.io.example.com', 'squer.io', '@squer.io', 'eva@notsquer.io']) {
      expect(isInternalAddress(email, ['squer.io'])).toBe(false);
    }
  });
});

describe('workspace tools of the connector (S-77)', () => {
  it('offers no workspace tool that invites or sends mail, and marks the destructive ones', () => {
    const names = TOOLS.map((tool) => tool.name);
    for (const name of ['create_workspace', 'rename_workspace', 'set_workspace_default_expiry', 'create_folder', 'rename_folder',
      'delete_folder', 'move_artifact', 'add_workspace_member', 'change_workspace_member_level', 'remove_workspace_member']) {
      expect(names).toContain(name);
    }
    // Externals are invited to single artifacts only, by the three tools of S-83 (invitations.test.ts); nothing sends mail.
    expect(names.filter((name) => /invit|mail|send|grant_access|create_grant|add_grant/.test(name)))
      .toEqual(['prepare_invitation', 'invite_external', 'record_invitation_sent']);
    const spec = (name: string) => TOOLS.find((tool) => tool.name === name);
    for (const name of ['delete_folder', 'remove_workspace_member']) expect(spec(name)?.destructive).toBe(true);
    for (const name of ['delete_folder', 'remove_workspace_member', 'move_artifact']) expect(spec(name)?.description).toContain('Confirm with the person first');
    expect(TOOLS.filter((tool) => tool.name.includes('workspace') || tool.name.includes('folder') || tool.name === 'move_artifact')
      .filter((tool) => tool.readOnly).map((tool) => tool.name)).toEqual(['list_workspaces']);
  });

  it('creates and renames a workspace', async () => {
    const deps = setup();
    const created = await call(deps, employee, 'create_workspace', { name: ' Kunde B ' });
    expect(created.data).toMatchObject({ name: 'Kunde B', defaultExpiry: null, members: [{ email: employee.email, level: 'edit' }] });
    const id = created.data.id as string;
    expect((await call(deps, employee, 'rename_workspace', { workspaceId: id, name: 'Kunde C' })).data.name).toBe('Kunde C');
    expect((await call(deps, admin, 'rename_workspace', { workspaceId: id, name: 'Kunde D' })).data.name).toBe('Kunde D');
    expect((await call(deps, employee, 'list_workspaces')).data).toMatchObject([{ id, name: 'Kunde D', level: 'edit', defaultExpiry: null }]);

    expect((await call(deps, employee, 'create_workspace', { name: '  ' })).error).toMatch(/^invalid/);
    expect((await call(deps, guest, 'create_workspace', { name: 'Extern' })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'rename_workspace', { workspaceId: id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'rename_workspace', { workspaceId: id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, employee, 'rename_workspace', { workspaceId: UNKNOWN, name: 'x' })).error).toMatch(/^not_found/);
    expect((await deps.store.getWorkspace(id))?.name).toBe('Kunde D');
  });

  it('sets the default expiry with the workspace rights', async () => {
    const deps = setup();
    const { id } = await space(deps, 'share');
    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id, days: 14 })).data.defaultExpiry).toBe(14);
    expect((await call(deps, admin, 'set_workspace_default_expiry', { workspaceId: id, unlimited: true })).data.defaultExpiry).toBe('unlimited');
    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id, standard: true })).data.defaultExpiry).toBeNull();

    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id })).error).toMatch(/^invalid/);
    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id, days: 7, unlimited: true })).error).toMatch(/^invalid/);
    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id, days: 0 })).error).toMatch(/^invalid/);
    expect((await call(deps, colleague, 'set_workspace_default_expiry', { workspaceId: id, days: 731 })).error).toMatch(/^invalid/);
    expect((await call(deps, employee, 'set_workspace_default_expiry', { workspaceId: id, days: 7 })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'set_workspace_default_expiry', { workspaceId: id, days: 7 })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'set_workspace_default_expiry', { workspaceId: id, days: 7 })).error).toMatch(/^not_found/);
    expect((await deps.store.getWorkspace(id))?.defaultExpiry).toBeNull();
  });

  it('creates, renames and deletes folders, only empty ones', async () => {
    const deps = setup();
    const { id } = await space(deps, 'share');
    const top = (await call(deps, colleague, 'create_folder', { workspaceId: id, name: 'Pitch' })).data;
    const sub = (await call(deps, colleague, 'create_folder', { workspaceId: id, name: 'Anhang', parentId: top.id })).data;
    expect(top).toMatchObject({ workspaceId: id, parentId: null, name: 'Pitch' });
    expect(sub.parentId).toBe(top.id);
    expect((await call(deps, colleague, 'rename_folder', { workspaceId: id, folderId: sub.id, name: 'Anlagen' })).data)
      .toMatchObject({ id: sub.id, name: 'Anlagen', parentId: top.id });

    // Refusals: member without edit, no member, external, unknown folder or parent, folder of another workspace.
    const other = await ws.createWorkspace(deps, colleague, 'Kunde B');
    expect((await call(deps, employee, 'create_folder', { workspaceId: id, name: 'x' })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'create_folder', { workspaceId: id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'create_folder', { workspaceId: id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'create_folder', { workspaceId: id, name: 'x', parentId: UNKNOWN })).error).toMatch(/^invalid/);
    expect((await call(deps, employee, 'rename_folder', { workspaceId: id, folderId: top.id, name: 'x' })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'rename_folder', { workspaceId: id, folderId: top.id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'rename_folder', { workspaceId: other.id, folderId: top.id, name: 'x' })).error).toMatch(/^not_found/);
    expect((await call(deps, employee, 'delete_folder', { workspaceId: id, folderId: sub.id })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'delete_folder', { workspaceId: id, folderId: sub.id })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'delete_folder', { workspaceId: id, folderId: sub.id })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'delete_folder', { workspaceId: id, folderId: UNKNOWN })).error).toMatch(/^not_found/);

    // Not empty: a subfolder, then an artifact.
    expect((await call(deps, colleague, 'delete_folder', { workspaceId: id, folderId: top.id })).error).toMatch(/^invalid: folder is not empty/);
    const inside = await adminService.createArtifact(deps, colleague, { title: 'T', description: '', workspaceId: id, folderId: sub.id });
    expect((await call(deps, colleague, 'delete_folder', { workspaceId: id, folderId: sub.id })).error).toMatch(/^invalid: folder is not empty/);
    expect((await deps.store.listFolders(id)).map((folder) => folder.name).sort()).toEqual(['Anlagen', 'Pitch']);

    await call(deps, colleague, 'move_artifact', { artifactId: inside.id, workspaceId: id });
    expect((await call(deps, colleague, 'delete_folder', { workspaceId: id, folderId: sub.id })).data).toEqual({ deleted: true });
    expect((await call(deps, admin, 'delete_folder', { workspaceId: id, folderId: top.id })).data).toEqual({ deleted: true });
    expect(await deps.store.listFolders(id)).toEqual([]);
  });

  it('moves an artifact with the rules of the portal', async () => {
    const deps = setup();
    const { id } = await space(deps, 'share');
    const folder = await ws.createFolder(deps, colleague, id, { name: 'Pitch' });
    const artifact = await adminService.createArtifact(deps, colleague, { title: 'Pitch', description: '' });
    await adminService.uploadFile(deps, colleague, artifact.id, 'de-desktop', 'p.html', html);
    const grant = await adminService.grantAccess(deps, colleague, artifact.id, { email: guest.email, expiresAt: null });

    // Into a folder of the workspace: the member sees it, the grant stays.
    const moved = await call(deps, colleague, 'move_artifact', { artifactId: artifact.id, workspaceId: id, folderId: folder.id });
    expect(moved.data).toMatchObject({ workspaceId: id, folderId: folder.id });
    expect((await call(deps, employee, 'get_artifact', { artifactId: artifact.id })).data.access).toMatchObject({ view: true, share: true, edit: false });
    expect((await deps.store.listGrantsByArtifact(artifact.id)).map((item) => item.id)).toEqual([grant.id]);

    // Refusals: member without edit, no member (not found), external, unknown target, folder of another workspace.
    const other = await ws.createWorkspace(deps, colleague, 'Kunde B');
    expect((await call(deps, employee, 'move_artifact', { artifactId: artifact.id, workspaceId: null })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'move_artifact', { artifactId: artifact.id, workspaceId: null })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'move_artifact', { artifactId: artifact.id, workspaceId: null })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'move_artifact', { artifactId: artifact.id, workspaceId: UNKNOWN })).isError).toBe(true);
    expect((await call(deps, colleague, 'move_artifact', { artifactId: artifact.id, workspaceId: other.id, folderId: folder.id })).isError).toBe(true);
    expect((await call(deps, colleague, 'move_artifact', { artifactId: artifact.id })).error).toMatch(/^invalid/);
    expect(await deps.store.getArtifact(artifact.id)).toMatchObject({ workspaceId: id, folderId: folder.id });

    // Into a workspace where the person has no edit: an own artifact of the employee stays where it is.
    const own = await adminService.createArtifact(deps, employee, { title: 'Eigenes', description: '' });
    expect((await call(deps, employee, 'move_artifact', { artifactId: own.id, workspaceId: id })).isError).toBe(true);
    expect((await call(deps, outsider, 'move_artifact', { artifactId: own.id, workspaceId: id })).error).toMatch(/^not_found/);
    expect((await deps.store.getArtifact(own.id))?.workspaceId).toBeNull();

    // Back into the own private space: the person becomes the owner, the member loses access.
    const back = await call(deps, colleague, 'move_artifact', { artifactId: artifact.id, workspaceId: null });
    expect(back.data).toMatchObject({ workspaceId: null, folderId: null, ownerEmail: colleague.email });
    expect((await call(deps, employee, 'get_artifact', { artifactId: artifact.id })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'move_artifact', { artifactId: artifact.id, workspaceId: null })).error).toMatch(/^invalid/);
  });

  it('adds members with SQUER addresses only', async () => {
    const deps = setup();
    const { id } = await space(deps, 'share');
    const added = await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email: ' Olaf@SQUER.io ', level: 'read' });
    expect(added.data.members.map((member: { email: string; level: string }) => [member.email, member.level]))
      .toEqual([[colleague.email, 'edit'], [employee.email, 'share'], [outsider.email, 'read']]);

    // External and look-alike addresses are refused, for admins too; nothing is stored and no account is created.
    for (const email of [guest.email, 'eva@mail.squer.io', 'eva@squer.io.example.com', 'keine-adresse']) {
      expect((await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email, level: 'read' })).error).toMatch(/^invalid/);
      expect((await call(deps, admin, 'add_workspace_member', { workspaceId: id, email, level: 'edit' })).error).toMatch(/^invalid/);
    }
    expect((await deps.store.getWorkspace(id))?.members).toHaveLength(3);
    expect([...deps.directory.emails]).toEqual([]);

    // Already a member: not changed by "add".
    expect((await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email: employee.email, level: 'edit' })).error).toMatch(/^invalid: already a member/);
    expect((await deps.store.getWorkspace(id))?.members.find((member) => member.email === employee.email)?.level).toBe('share');

    // Rights: member without edit, no member, external.
    expect((await call(deps, employee, 'add_workspace_member', { workspaceId: id, email: 'neu@squer.io', level: 'read' })).error).toMatch(/^forbidden/);
    expect((await call(deps, { ...outsider, email: 'fremd@squer.io' }, 'add_workspace_member', { workspaceId: id, email: 'neu@squer.io', level: 'read' })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'add_workspace_member', { workspaceId: id, email: 'neu@squer.io', level: 'read' })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email: 'neu@squer.io', level: 'owner' })).error).toMatch(/^invalid/);
    expect((await deps.store.getWorkspace(id))?.members).toHaveLength(3);
  });

  it('uses the configured internal domains', async () => {
    const deps: Deps = { ...setup(), internalDomains: ['squer.io', 'nook.example'] };
    const { id } = await space(deps);
    expect((await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email: 'nina@nook.example', level: 'read' })).isError).toBe(false);
    expect((await call(deps, colleague, 'add_workspace_member', { workspaceId: id, email: guest.email, level: 'read' })).error).toMatch(/^invalid/);
  });

  it('changes the level of members and removes them, keeping one with edit', async () => {
    const deps = setup();
    const { id } = await space(deps, 'read');
    const level = async (email: string) => (await deps.store.getWorkspace(id))?.members.find((member) => member.email === email)?.level;

    expect((await call(deps, colleague, 'change_workspace_member_level', { workspaceId: id, email: employee.email, level: 'share' })).isError).toBe(false);
    expect(await level(employee.email)).toBe('share');
    // Not a member: nobody is added by "change".
    expect((await call(deps, colleague, 'change_workspace_member_level', { workspaceId: id, email: outsider.email, level: 'read' })).error).toMatch(/^not_found/);
    expect((await call(deps, colleague, 'change_workspace_member_level', { workspaceId: id, email: guest.email, level: 'read' })).error).toMatch(/^not_found/);
    expect((await deps.store.getWorkspace(id))?.members).toHaveLength(2);
    // The last member with edit stays.
    expect((await call(deps, colleague, 'change_workspace_member_level', { workspaceId: id, email: colleague.email, level: 'read' })).error).toMatch(/^invalid/);
    expect((await call(deps, colleague, 'remove_workspace_member', { workspaceId: id, email: colleague.email })).error).toMatch(/^invalid/);
    // Rights.
    expect((await call(deps, employee, 'change_workspace_member_level', { workspaceId: id, email: employee.email, level: 'edit' })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'change_workspace_member_level', { workspaceId: id, email: employee.email, level: 'edit' })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'change_workspace_member_level', { workspaceId: id, email: employee.email, level: 'edit' })).error).toMatch(/^not_found/);
    expect((await call(deps, employee, 'remove_workspace_member', { workspaceId: id, email: colleague.email })).error).toMatch(/^forbidden/);
    expect((await call(deps, outsider, 'remove_workspace_member', { workspaceId: id, email: employee.email })).error).toMatch(/^not_found/);
    expect((await call(deps, guest, 'remove_workspace_member', { workspaceId: id, email: employee.email })).error).toMatch(/^not_found/);
    expect(await level(employee.email)).toBe('share');
    expect(await level(colleague.email)).toBe('edit');

    // Removing works for members with edit and admins; the removed person loses the workspace.
    const inside = await adminService.createArtifact(deps, colleague, { title: 'T', description: '', workspaceId: id });
    expect((await call(deps, employee, 'get_artifact', { artifactId: inside.id })).isError).toBe(false);
    expect((await call(deps, admin, 'remove_workspace_member', { workspaceId: id, email: employee.email })).data.members).toHaveLength(1);
    expect((await call(deps, employee, 'get_artifact', { artifactId: inside.id })).error).toMatch(/^not_found/);
    expect((await call(deps, employee, 'list_workspaces')).data).toEqual([]);
    expect((await call(deps, colleague, 'remove_workspace_member', { workspaceId: id, email: employee.email })).error).toMatch(/^not_found/);
    // An external address that was entered as a member earlier (portal) can still be removed here.
    await ws.setWorkspaceMember(deps, colleague, id, { email: guest.email, level: 'read' });
    expect((await call(deps, colleague, 'remove_workspace_member', { workspaceId: id, email: guest.email })).data.members).toHaveLength(1);
  });
});
