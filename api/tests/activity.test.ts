import { describe, expect, it, vi } from 'vitest';
import { activityQuery } from '../src/contracts/schemas.js';
import {
  ACTIVITY_CURSOR, ACTIVITY_PAGE_MAX, activityKey, clampLimit, cleanDetail, isActivityKind, pageOf, scopeOf, type ActivityEvent,
} from '../src/domain/activity.js';
import { ShareError } from '../src/domain/errors.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { artifactActivity, workspaceActivity } from '../src/services/activity.js';
import * as adminService from '../src/services/admin.js';
import { addMember, changeMember, removeMember } from '../src/services/members.js';
import { revokeAllGrants } from '../src/services/people.js';
import { moveToTrash, purgeExpiredTrash, restoreFromTrash } from '../src/services/trash.js';
import * as workspaces from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<!doctype html><h1>x</h1>');
const DAY = 24 * 60 * 60 * 1000;

function event(over: Partial<ActivityEvent>): ActivityEvent {
  return { id: 'e1', at: '2026-12-01T10:00:00.000Z', actor: 'eva@squer.io', kind: 'artifact_created', artifactId: 'a1', workspaceId: null, detail: {}, ...over };
}

/** A world whose clock moves one second after every step, so the order of the log is fixed. */
function world() {
  const deps = setup();
  const step = async <T>(action: Promise<T>): Promise<T> => {
    const result = await action;
    deps.advance(1000);
    return result;
  };
  const kinds = async (artifactId: string, principal = employee) =>
    (await artifactActivity(deps, principal, artifactId)).items.map((item) => item.kind);
  return { deps, step, kinds };
}

async function rejection(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    return error instanceof ShareError ? error.code : 'other';
  }
  return 'none';
}

describe('activity domain', () => {
  it('sorts newer events first and breaks ties by id', () => {
    const older = activityKey({ id: 'b', at: '2026-12-01T10:00:00.000Z' });
    const newer = activityKey({ id: 'a', at: '2026-12-01T10:00:00.001Z' });
    expect(newer < older).toBe(true);
    expect(activityKey({ id: 'a', at: '2026-12-01T10:00:00.000Z' }) < older).toBe(true);
    expect(older).toMatch(ACTIVITY_CURSOR);
    expect(activityKey({ id: 'x', at: 'no date' })).toMatch(ACTIVITY_CURSOR);
  });

  it('puts an event into the log of its artifact, else of its workspace', () => {
    expect(scopeOf(event({ artifactId: 'a1', workspaceId: 'w1' }))).toEqual({ type: 'artifact', id: 'a1' });
    expect(scopeOf(event({ artifactId: null, workspaceId: 'w1' }))).toEqual({ type: 'workspace', id: 'w1' });
    expect(scopeOf(event({ artifactId: null, workspaceId: null }))).toBeUndefined();
  });

  it('keeps only known, short details', () => {
    expect(cleanDetail({ email: 'a@b.c', to: 'edit', secret: 'x', from: 5, fields: ['title', 7] })).toEqual({ email: 'a@b.c', to: 'edit', fields: ['title'] });
    expect(cleanDetail({ fileName: 'x'.repeat(1000) }).fileName).toHaveLength(300);
    expect(cleanDetail('text')).toEqual({});
    expect(cleanDetail(null)).toEqual({});
    expect(isActivityKind('grant_revoked')).toBe(true);
    expect(isActivityKind('something_else')).toBe(false);
  });

  it('pages newest first with a continuation', () => {
    const events = [1, 2, 3, 4, 5].map((n) => event({ id: `e${n}`, at: `2026-12-01T10:00:0${n}.000Z` }));
    const first = pageOf(events, { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(['e5', 'e4']);
    const second = pageOf(events, { limit: 2, after: first.next ?? undefined });
    expect(second.items.map((item) => item.id)).toEqual(['e3', 'e2']);
    const third = pageOf(events, { limit: 2, after: second.next ?? undefined });
    expect(third.items.map((item) => item.id)).toEqual(['e1']);
    expect(third.next).toBeNull();
    expect(pageOf(events, { limit: 5 }).next).toBeNull();
    expect(pageOf([], { limit: 5 })).toEqual({ items: [], next: null });
    expect(clampLimit(100000)).toBe(ACTIVITY_PAGE_MAX);
    expect(clampLimit(0)).toBe(1);
  });

  it('accepts only well-formed paging input', () => {
    expect(activityQuery.parse({})).toEqual({ limit: 50 });
    expect(activityQuery.parse({ limit: '20', after: activityKey(event({})) }).limit).toBe(20);
    expect(activityQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(activityQuery.safeParse({ limit: '201' }).success).toBe(false);
    expect(activityQuery.safeParse({ after: "x' or PartitionKey ne '" }).success).toBe(false);
  });
});

describe('activity of an artifact', () => {
  it('records what happens to an artifact, with actor and detail, newest first', async () => {
    const { deps, step, kinds } = world();
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' }));
    const id = artifact.id;
    await step(adminService.uploadFile(deps, employee, id, 'de-desktop', 'pitch.html', html));
    await step(adminService.uploadFile(deps, employee, id, 'de-desktop', 'pitch-2.html', html));
    await step(adminService.updateArtifact(deps, employee, id, { title: 'Pitch 2', description: '' }));
    await step(adminService.updateArtifact(deps, employee, id, { archived: true }));
    await step(adminService.updateArtifact(deps, employee, id, { archived: true, title: 'Pitch 2' }));
    await step(adminService.updateArtifact(deps, employee, id, { archived: false }));
    await step(addMember(deps, employee, id, { email: 'Ben@squer.io', level: 'read' }));
    await step(changeMember(deps, employee, id, { email: colleague.email, level: 'share' }));
    await step(changeMember(deps, employee, id, { email: colleague.email, level: 'share' }));
    const grant = await step(adminService.grantAccess(deps, colleague, id, { email: 'Kunde@Example.com', expiresAt: null }));
    await step(adminService.recordInvitation(deps, colleague, id, grant.id));
    await step(adminService.changeExpiry(deps, employee, id, grant.id, '2027-01-31T00:00:00.000Z'));
    await step(adminService.grantAccess(deps, employee, id, { email: guest.email, expiresAt: null }));
    await step(adminService.revokeGrant(deps, employee, id, grant.id));
    await step(adminService.revokeGrant(deps, employee, id, grant.id));
    await step(removeMember(deps, employee, id, colleague.email));
    await step(adminService.removeVariant(deps, employee, id, 'de-desktop'));
    await step(adminService.changeOwner(deps, admin, id, colleague.email));
    await step(moveToTrash(deps, colleague, id));
    await step(restoreFromTrash(deps, colleague, id));

    // Calls that change nothing (same texts, same level, second revocation) leave no entry.
    expect(await kinds(id, admin)).toEqual([
      'artifact_restored', 'artifact_trashed', 'owner_changed', 'version_removed', 'member_removed', 'grant_revoked',
      'grant_expiry_changed', 'grant_expiry_changed', 'invitation_recorded', 'grant_created', 'member_level_changed', 'member_added',
      'artifact_activated', 'artifact_deactivated', 'artifact_texts_changed', 'version_replaced', 'version_uploaded', 'artifact_created',
    ]);

    const { items } = await artifactActivity(deps, admin, id);
    const by = (kind: string) => items.filter((item) => item.kind === kind);
    expect(by('artifact_created')[0]).toMatchObject({ actor: employee.email, artifactId: id, workspaceId: null, at: '2026-12-01T10:00:00.000Z', detail: {} });
    expect(by('version_replaced')[0]?.detail).toEqual({ variant: 'de-desktop', fileName: 'pitch-2.html' });
    expect(by('artifact_texts_changed')[0]?.detail).toEqual({ fields: ['title'] });
    expect(by('member_added')[0]?.detail).toEqual({ email: colleague.email, to: 'read' });
    expect(by('member_level_changed')[0]?.detail).toEqual({ email: colleague.email, from: 'read', to: 'share' });
    expect(by('grant_created')[0]).toMatchObject({ actor: colleague.email, detail: { email: 'kunde@example.com', to: '' } });
    expect(by('grant_expiry_changed').map((item) => item.detail)).toEqual([
      { email: guest.email, from: '2027-01-31T00:00:00.000Z', to: '' },
      { email: 'kunde@example.com', from: '', to: '2027-01-31T00:00:00.000Z' },
    ]);
    expect(by('grant_revoked')[0]?.detail).toEqual({ email: guest.email });
    expect(by('member_removed')[0]?.detail).toEqual({ email: colleague.email, from: 'share' });
    expect(by('owner_changed')[0]).toMatchObject({ actor: admin.email, detail: { email: colleague.email, from: employee.email } });
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it('records the actions on all artifacts of a person through the single actions', async () => {
    const { deps, kinds } = world();
    const artifact = await adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' });
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    deps.advance(1000);
    await revokeAllGrants(deps, employee, guest.email);
    expect((await kinds(artifact.id))[0]).toBe('grant_revoked');
  });

  it('shows the log to everybody who may view the artifact, and to nobody else', async () => {
    const { deps } = world();
    const artifact = await adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' });
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'pitch.html', html);
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });

    for (const principal of [employee, admin, colleague]) {
      expect((await artifactActivity(deps, principal, artifact.id)).items).toHaveLength(4);
    }
    // No right to view, an external with an active grant, an unknown id: all the same answer.
    expect(await rejection(artifactActivity(deps, outsider, artifact.id))).toBe('not_found');
    expect(await rejection(artifactActivity(deps, guest, artifact.id))).toBe('not_found');
    expect(await rejection(artifactActivity(deps, { ...guest, roles: ['guest', 'employee', 'share_admin'] }, artifact.id))).toBe('not_found');
    expect(await rejection(artifactActivity(deps, employee, '00000000-0000-4000-8000-999999999999'))).toBe('not_found');

    // In the trash only those who may restore it see it, as with the artifact itself.
    await moveToTrash(deps, employee, artifact.id);
    expect(await rejection(artifactActivity(deps, colleague, artifact.id))).toBe('not_found');
    expect((await artifactActivity(deps, employee, artifact.id)).items).toHaveLength(5);
  });

  it('gives the right through a workspace only to its members', async () => {
    const { deps, step, kinds } = world();
    const workspace = await step(workspaces.createWorkspace(deps, employee, 'Kunde'));
    await step(workspaces.setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'read' }));
    const folder = await step(workspaces.createFolder(deps, employee, workspace.id, { name: 'Pitch' }));
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Angebot', description: '', workspaceId: workspace.id }));
    await step(workspaces.moveArtifact(deps, employee, artifact.id, { workspaceId: workspace.id, folderId: folder.id }));
    await step(workspaces.moveArtifact(deps, employee, artifact.id, { workspaceId: null }));

    expect(await kinds(artifact.id)).toEqual(['artifact_moved', 'artifact_moved', 'artifact_created']);
    const { items } = await artifactActivity(deps, employee, artifact.id);
    expect(items[0]).toMatchObject({ workspaceId: null, detail: { from: 'Kunde › Pitch', to: '' } });
    expect(items[1]).toMatchObject({ workspaceId: workspace.id, detail: { from: 'Kunde', to: 'Kunde › Pitch' } });
    // Out of the workspace: its members lose the artifact and with it the log.
    expect(await rejection(artifactActivity(deps, colleague, artifact.id))).toBe('not_found');

    await workspaces.moveArtifact(deps, employee, artifact.id, { workspaceId: workspace.id });
    expect((await artifactActivity(deps, colleague, artifact.id)).items).toHaveLength(4);
    expect(await rejection(artifactActivity(deps, outsider, artifact.id))).toBe('not_found');
  });

  it('pages through a long log without gaps or repeats', async () => {
    const { deps, step } = world();
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' }));
    for (let n = 0; n < 6; n += 1) await step(adminService.updateArtifact(deps, employee, artifact.id, { title: `Pitch ${n}` }));
    const seen: string[] = [];
    let after: string | undefined;
    let rounds = 0;
    do {
      const page = await artifactActivity(deps, employee, artifact.id, { limit: 3, after });
      expect(page.items.length).toBeLessThanOrEqual(3);
      seen.push(...page.items.map((item) => item.at));
      after = page.next ?? undefined;
      rounds += 1;
    } while (after !== undefined && rounds < 10);
    expect(rounds).toBe(3);
    expect(seen).toHaveLength(7);
    expect([...seen].sort().reverse()).toEqual(seen);
    expect(new Set(seen).size).toBe(7);
  });

  it('never lets a failing log break the action', async () => {
    const { deps } = world();
    const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    deps.store.addActivity = async () => { throw new Error('table unavailable'); };
    const artifact = await adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' });
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'pitch.html', html);
    const grant = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    expect((await deps.store.getGrant(grant.id))?.email).toBe(guest.email);
    expect((await deps.store.getArtifact(artifact.id))?.variants).toHaveLength(1);
    expect((await artifactActivity(deps, employee, artifact.id)).items).toEqual([]);
    expect(silent).toHaveBeenCalledTimes(3);
    // The report of the failure names the kind and ids, never an address.
    expect(JSON.stringify(silent.mock.calls)).not.toContain('@');
    silent.mockRestore();
  });

  it('deletes the log with the artifact after the trash, and only then', async () => {
    const { deps } = world();
    const gone = await adminService.createArtifact(deps, employee, { title: 'Weg', description: '' });
    const kept = await adminService.createArtifact(deps, employee, { title: 'Bleibt', description: '' });
    await moveToTrash(deps, employee, gone.id);
    const scope = { type: 'artifact', id: gone.id } as const;

    deps.advance(30 * DAY - 1);
    await purgeExpiredTrash(deps.store, deps.clock);
    expect((await deps.store.listActivity(scope, { limit: 10 })).items).toHaveLength(2);

    deps.advance(1);
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([gone.id]);
    expect((await deps.store.listActivity(scope, { limit: 10 })).items).toEqual([]);
    expect((await artifactActivity(deps, employee, kept.id)).items).toHaveLength(1);
  });
});

describe('activity of a workspace', () => {
  it('records name, members and folders, for members and admins only', async () => {
    const { deps, step } = world();
    const workspace = await step(workspaces.createWorkspace(deps, employee, 'Kunde'));
    const id = workspace.id;
    await step(workspaces.renameWorkspace(deps, employee, id, 'Kunde Alpenbank'));
    await step(workspaces.renameWorkspace(deps, employee, id, 'Kunde Alpenbank'));
    await step(workspaces.setWorkspaceMember(deps, employee, id, { email: colleague.email, level: 'read' }));
    await step(workspaces.setWorkspaceMember(deps, employee, id, { email: colleague.email, level: 'edit' }));
    const top = await step(workspaces.createFolder(deps, employee, id, { name: 'Pitch' }));
    const sub = await step(workspaces.createFolder(deps, colleague, id, { name: 'Alt' }));
    await step(workspaces.updateFolder(deps, colleague, id, sub.id, { name: 'Archiv', parentId: top.id }));
    await step(workspaces.deleteFolder(deps, colleague, id, sub.id));
    await step(workspaces.removeWorkspaceMember(deps, employee, id, colleague.email));
    // An artifact in the workspace has its own log; nothing of it lands here.
    await step(adminService.createArtifact(deps, employee, { title: 'Angebot', description: '', workspaceId: id }));

    const { items } = await workspaceActivity(deps, employee, id);
    expect(items.map((item) => item.kind)).toEqual([
      'workspace_member_removed', 'folder_deleted', 'folder_renamed', 'folder_moved', 'folder_created', 'folder_created',
      'workspace_member_changed', 'workspace_member_added', 'workspace_renamed', 'workspace_created',
    ]);
    expect(items.every((item) => item.artifactId === null && item.workspaceId === id)).toBe(true);
    expect(items[0]?.detail).toEqual({ email: colleague.email, from: 'edit' });
    expect(items[1]).toMatchObject({ actor: colleague.email, detail: { name: 'Archiv' } });
    // Renamed and moved in one call: two entries of the same moment.
    expect(items[2]?.detail).toEqual({ from: 'Alt', to: 'Archiv' });
    expect(items[3]?.detail).toEqual({ name: 'Archiv', from: '', to: 'Pitch' });
    expect(items[6]?.detail).toEqual({ email: colleague.email, from: 'read', to: 'edit' });
    expect(items[8]?.detail).toEqual({ from: 'Kunde', to: 'Kunde Alpenbank' });

    expect((await workspaceActivity(deps, admin, id)).items).toHaveLength(10);
    expect(await rejection(workspaceActivity(deps, colleague, id))).toBe('not_found');
    expect(await rejection(workspaceActivity(deps, outsider, id))).toBe('not_found');
    expect(await rejection(workspaceActivity(deps, { ...guest, email: employee.email }, id))).toBe('not_found');
    expect(await rejection(workspaceActivity(deps, employee, '00000000-0000-4000-8000-999999999999'))).toBe('not_found');
  });

  it('deletes the log when a person deletes the workspace', async () => {
    const { deps } = world();
    const workspace = await workspaces.createWorkspace(deps, employee, 'Kunde');
    const other = await workspaces.createWorkspace(deps, employee, 'Anderer');
    await workspaces.deleteWorkspace(deps, employee, workspace.id);
    expect((await deps.store.listActivity({ type: 'workspace', id: workspace.id }, { limit: 10 })).items).toEqual([]);
    expect((await workspaceActivity(deps, employee, other.id)).items).toHaveLength(1);
  });
});

describe('MCP tool list_activity', () => {
  const call = async (deps: ReturnType<typeof setup>, principal: typeof admin, args: Record<string, unknown>) => {
    const answer = await handleRpc(deps, principal, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_activity', arguments: args } })!);
    const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
    return { isError: result?.isError, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? '{}') : undefined };
  };

  it('reads the log with the same rights and is marked read-only', async () => {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' });
    deps.advance(1000);
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'pitch.html', html);
    const workspace = await workspaces.createWorkspace(deps, employee, 'Kunde');

    const first = await call(deps, employee, { artifactId: artifact.id, limit: 1 });
    expect(first.data.items.map((item: { kind: string }) => item.kind)).toEqual(['version_uploaded']);
    const second = await call(deps, employee, { artifactId: artifact.id, limit: 1, after: first.data.next });
    expect(second.data.items.map((item: { kind: string }) => item.kind)).toEqual(['artifact_created']);
    expect(second.data.next).toBeNull();
    expect((await call(deps, employee, { workspaceId: workspace.id })).data.items).toHaveLength(1);

    expect((await call(deps, outsider, { artifactId: artifact.id })).isError).toBe(true);
    expect((await call(deps, outsider, { workspaceId: workspace.id })).isError).toBe(true);
    expect((await call(deps, employee, {})).isError).toBe(true);
    expect((await call(deps, employee, { artifactId: artifact.id, workspaceId: workspace.id })).isError).toBe(true);

    const list = await handleRpc(deps, admin, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })!);
    const tools = list && 'result' in list ? (list.result as { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] }).tools : [];
    expect(tools.find((tool) => tool.name === 'list_activity')?.annotations?.readOnlyHint).toBe(true);
  });
});
