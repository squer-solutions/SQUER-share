import type { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { INTERNAL, json, withRole } from '../src/platform/http.js';
import * as adminService from '../src/services/admin.js';
import { fileForTicket } from '../src/services/content.js';
import { listForGuest, openArtifact } from '../src/services/guest.js';
import { addMember, changeMember, removeMember } from '../src/services/members.js';
import { externalOverview, internalOverview } from '../src/services/overview.js';
import { listTrash, moveToTrash, purgeExpiredTrash, restoreFromTrash } from '../src/services/trash.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<h1>x</h1>');
const DAY = 24 * 60 * 60 * 1000;

async function world() {
  const deps = setup();
  const own = await adminService.createArtifact(deps, employee, { title: 'Eigenes', description: '' });
  await adminService.uploadFile(deps, employee, own.id, 'de-desktop', 'e.html', html);
  const shared = await adminService.createArtifact(deps, colleague, { title: 'Geteilt', description: '' });
  await adminService.uploadFile(deps, colleague, shared.id, 'de-desktop', 's.html', html);
  await addMember(deps, colleague, shared.id, { email: employee.email, level: 'read' });
  const foreign = await adminService.createArtifact(deps, colleague, { title: 'Fremd', description: '' });
  return { deps, own, shared, foreign };
}

describe('lists per role', () => {
  it('filters mine, shared and all for employees; admins see everything', async () => {
    const { deps, own, shared, foreign } = await world();
    const ids = async (principal = employee, filter?: adminService.ListFilter) =>
      (await adminService.listArtifacts(deps, principal, filter)).map((item) => item.id).sort();
    expect(await ids(employee, 'mine')).toEqual([own.id]);
    expect(await ids(employee, 'shared')).toEqual([shared.id]);
    expect(await ids(employee, 'all')).toEqual([own.id, shared.id].sort());
    expect(await ids(outsider, 'all')).toEqual([]);
    expect(await ids(admin, 'all')).toEqual([own.id, shared.id, foreign.id].sort());
    expect(await ids(guest, 'all')).toEqual([]);
    const listed = await adminService.listArtifacts(deps, employee, 'shared');
    expect(listed[0]?.access).toMatchObject({ view: true, edit: false, owner: false });
    expect(listed[0]?.ownerEmail).toBe(colleague.email);
  });

  it('answers not_found for artifacts the person may not see', async () => {
    const { deps, foreign } = await world();
    await expect(adminService.artifactDetails(deps, employee, foreign.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.artifactDetails(deps, employee, 'unknown')).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.artifactDetails(deps, guest, foreign.id)).rejects.toMatchObject({ code: 'not_found' });
    expect((await adminService.artifactDetails(deps, admin, foreign.id)).access.view).toBe(true);
  });

  it('filters the overviews of externals and internals', async () => {
    const { deps, own, foreign } = await world();
    await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: null });
    await adminService.grantAccess(deps, colleague, foreign.id, { email: 'geheim@example.com', expiresAt: null });
    const externals = (await externalOverview(deps.store, deps.clock, employee)).map((item) => item.email);
    expect(externals).toEqual([guest.email]);
    expect((await externalOverview(deps.store, deps.clock, admin)).map((item) => item.email).sort())
      .toEqual(['geheim@example.com', guest.email].sort());
    const internals = await internalOverview(deps.store, deps.clock, employee);
    const ben = internals.find((item) => item.email === colleague.email);
    expect(ben?.activities.map((item) => item.artifactTitle).sort()).toEqual(['Geteilt']);
    const eva = internals.find((item) => item.email === employee.email);
    expect(eva?.activities.find((item) => item.artifactTitle === 'Geteilt')?.memberLevel).toBe('read');
    expect(await externalOverview(deps.store, deps.clock, guest)).toEqual([]);
  });
});

describe('rights of members', () => {
  it('read members only look; edit members change; share members share', async () => {
    const { deps, shared } = await world();
    await expect(adminService.updateArtifact(deps, employee, shared.id, { title: 'x' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(adminService.uploadFile(deps, employee, shared.id, 'en-desktop', 'x.html', html)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(moveToTrash(deps, employee, shared.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(adminService.grantAccess(deps, employee, shared.id, { email: guest.email, expiresAt: null }))
      .rejects.toMatchObject({ code: 'forbidden' });
    expect(await adminService.previewTicket(deps, employee, shared.id, 'de-desktop')).toContain('/api/content/');

    await changeMember(deps, colleague, shared.id, { email: employee.email, level: 'share' });
    await expect(adminService.updateArtifact(deps, employee, shared.id, { title: 'x' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(moveToTrash(deps, employee, shared.id)).rejects.toMatchObject({ code: 'forbidden' });
    const grant = await adminService.grantAccess(deps, employee, shared.id, { email: guest.email, expiresAt: null });
    await adminService.recordInvitation(deps, employee, shared.id, grant.id);
    await adminService.changeExpiry(deps, employee, shared.id, grant.id, null);
    expect((await adminService.revokeGrant(deps, employee, shared.id, grant.id)).revokedBy).toBe(employee.email);

    const changed = await changeMember(deps, colleague, shared.id, { email: employee.email, level: 'edit' });
    expect(changed.members).toEqual([expect.objectContaining({ email: employee.email, level: 'edit', addedBy: colleague.email })]);
    expect(Object.keys(changed.members[0] ?? {}).sort()).toEqual(['addedAt', 'addedBy', 'email', 'level']);
    expect((await adminService.updateArtifact(deps, employee, shared.id, { title: 'Neu' })).title).toBe('Neu');
    // "edit" always includes sharing.
    await adminService.grantAccess(deps, employee, shared.id, { email: 'zweite@example.com', expiresAt: null });
    await addMember(deps, employee, shared.id, { email: outsider.email, level: 'edit' });
    await expect(changeMember(deps, employee, shared.id, { email: outsider.email, level: 'read' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(removeMember(deps, employee, shared.id, outsider.email)).rejects.toMatchObject({ code: 'forbidden' });
    await moveToTrash(deps, employee, shared.id);
  });

  it('lets sharing members add with at most their own level, but not change or remove others', async () => {
    const { deps, shared } = await world();
    await changeMember(deps, colleague, shared.id, { email: employee.email, level: 'share' });
    await addMember(deps, employee, shared.id, { email: outsider.email, level: 'read' });
    expect((await adminService.artifactDetails(deps, outsider, shared.id)).access.edit).toBe(false);
    await expect(addMember(deps, employee, shared.id, { email: 'neu@squer.io', level: 'edit' }))
      .rejects.toMatchObject({ code: 'forbidden' });
    await addMember(deps, employee, shared.id, { email: 'auch-teilen@squer.io', level: 'share' });
    await expect(addMember(deps, employee, shared.id, { email: outsider.email, level: 'share' }))
      .rejects.toMatchObject({ code: 'forbidden' });
    await expect(changeMember(deps, employee, shared.id, { email: outsider.email, level: 'share' }))
      .rejects.toMatchObject({ code: 'forbidden' });
    await expect(removeMember(deps, employee, shared.id, outsider.email)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(addMember(deps, outsider, shared.id, { email: 'x@squer.io', level: 'read' }))
      .rejects.toMatchObject({ code: 'forbidden' });
  });

  it('lets owner and admins change and remove members; validates input', async () => {
    const { deps, shared } = await world();
    await addMember(deps, admin, shared.id, { email: outsider.email, level: 'edit' });
    await removeMember(deps, colleague, shared.id, outsider.email);
    await expect(adminService.artifactDetails(deps, outsider, shared.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(addMember(deps, colleague, shared.id, { email: 'kein-mail', level: 'read' }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(addMember(deps, colleague, shared.id, { email: colleague.email, level: 'read' }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(removeMember(deps, colleague, shared.id, 'nobody@squer.io')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('never lets an external address entered as member act, and keeps guests read-only', async () => {
    const { deps, own } = await world();
    await addMember(deps, employee, own.id, { email: guest.email, level: 'edit' });
    await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: null });
    await expect(adminService.artifactDetails(deps, guest, own.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.updateArtifact(deps, guest, own.id, { title: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.uploadFile(deps, guest, own.id, 'de-desktop', 'x.html', html)).rejects.toMatchObject({ code: 'not_found' });
    await expect(moveToTrash(deps, guest, own.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(addMember(deps, guest, own.id, { email: 'x@squer.io', level: 'read' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.grantAccess(deps, guest, own.id, { email: 'x@example.com', expiresAt: null })).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.createArtifact(deps, guest, { title: 'x', description: '' })).rejects.toMatchObject({ code: 'forbidden' });
    // Reading what is granted still works.
    expect((await openArtifact(deps, guest, own.id, { language: 'de', device: 'desktop' })).id).toBe(own.id);
  });

  it('lets admins hand over ownership; the previous owner stays an editor', async () => {
    const { deps, own } = await world();
    await expect(adminService.changeOwner(deps, employee, own.id, colleague.email)).rejects.toMatchObject({ code: 'forbidden' });
    const changed = await adminService.changeOwner(deps, admin, own.id, colleague.email);
    expect(changed.ownerEmail).toBe(colleague.email);
    expect(changed.members).toEqual([expect.objectContaining({ email: employee.email, level: 'edit', addedBy: admin.email })]);
    expect((await adminService.artifactDetails(deps, employee, own.id)).access).toMatchObject({ edit: true, share: true, owner: false });
  });
});

describe('trash', () => {
  it('hides a deleted artifact from guests at once, also for open tickets, and restores it', async () => {
    const { deps, own } = await world();
    await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: null });
    const opened = await openArtifact(deps, guest, own.id, { language: 'de', device: 'desktop' });
    const token = opened.contentUrl.split('/').pop() ?? '';

    const deleted = await moveToTrash(deps, employee, own.id);
    expect(deleted.deletedBy).toBe(employee.email);
    expect(await listForGuest(deps, guest)).toEqual([]);
    await expect(openArtifact(deps, guest, own.id, { language: 'de', device: 'desktop' })).rejects.toMatchObject({ code: 'not_found' });
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
    expect((await adminService.listArtifacts(deps, employee)).map((item) => item.id)).not.toContain(own.id);
    await expect(adminService.updateArtifact(deps, employee, own.id, { title: 'x' })).rejects.toMatchObject({ code: 'forbidden' });

    const trash = await listTrash(deps, employee);
    expect(trash.map((item) => [item.id, item.purgeAt])).toEqual([[own.id, '2026-12-31T10:00:00.000Z']]);
    expect(await listTrash(deps, colleague)).toEqual([]);
    expect((await listTrash(deps, admin)).map((item) => item.id)).toEqual([own.id]);

    await restoreFromTrash(deps, employee, own.id);
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([own.id]);
    await expect(restoreFromTrash(deps, employee, own.id)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('shows the trash only to owner, editors and admins', async () => {
    const { deps, shared } = await world();
    await addMember(deps, colleague, shared.id, { email: outsider.email, level: 'edit' });
    await moveToTrash(deps, outsider, shared.id);
    expect(await listTrash(deps, employee)).toEqual([]);
    await expect(adminService.artifactDetails(deps, employee, shared.id)).rejects.toMatchObject({ code: 'not_found' });
    expect((await listTrash(deps, colleague)).map((item) => item.id)).toEqual([shared.id]);
    expect(await listTrash(deps, guest)).toEqual([]);
  });

  it('deletes for good after 30 days, not before, with every record and file', async () => {
    const { deps, own, shared } = await world();
    const grant = await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: null });
    await adminService.recordInvitation(deps, employee, own.id, grant.id);
    await openArtifact(deps, guest, own.id, { language: 'de', device: 'desktop' });
    await moveToTrash(deps, employee, own.id);
    const files = deps.store.fileCount();

    deps.advance(30 * DAY - 1);
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([]);
    expect(await deps.store.getArtifact(own.id)).toBeDefined();

    deps.advance(1);
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([own.id]);
    expect(await deps.store.getArtifact(own.id)).toBeUndefined();
    expect(await deps.store.listGrantsByArtifact(own.id)).toEqual([]);
    expect(await deps.store.listViewsByArtifact(own.id)).toEqual([]);
    expect(await deps.store.listInvitationsByArtifact(own.id)).toEqual([]);
    expect(await deps.store.getFile(own.id, 'de-desktop')).toBeUndefined();
    expect(deps.store.fileCount()).toBe(files - 1);
    // Other artifacts stay untouched.
    expect(await deps.store.getFile(shared.id, 'de-desktop')).toBeDefined();
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([]);
  });
});

describe('HTTP roles', () => {
  function request(roles: string[], provider: string): HttpRequest {
    const header = Buffer.from(JSON.stringify({ identityProvider: provider, userId: 'u', userDetails: 'x@example.com', userRoles: roles })).toString('base64');
    return { headers: new Headers({ 'x-ms-client-principal': header }) } as unknown as HttpRequest;
  }
  const context = { error: () => undefined } as unknown as InvocationContext;
  const handler = withRole(INTERNAL, async () => json(200, { ok: true }));

  it('lets both internal roles into the administration and keeps guests out', async () => {
    expect((await handler(request(['employee'], 'aad'), context)).status).toBe(200);
    expect((await handler(request(['share_admin', 'employee'], 'aad'), context)).status).toBe(200);
    expect((await handler(request(['guest'], 'externalid'), context)).status).toBe(403);
    expect((await handler(request(['guest', 'employee', 'share_admin'], 'externalid'), context)).status).toBe(403);
    expect((await handler(request([], 'aad'), context)).status).toBe(403);
  });
});

describe('MCP as employee', () => {
  const rpc = (name: string, args: Record<string, unknown>) =>
    parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })!;

  it('lists only visible artifacts and checks rights per tool', async () => {
    const { deps, own, shared, foreign } = await world();
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await handleRpc(deps, employee, rpc(name, args));
      const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
      return { isError: result?.isError, text: result?.content[0]?.text ?? '' };
    };
    const listed = JSON.parse((await call('list_artifacts', {})).text) as { id: string }[];
    expect(listed.map((item) => item.id).sort()).toEqual([own.id, shared.id].sort());
    expect(JSON.parse((await call('list_artifacts', { filter: 'mine' })).text)).toHaveLength(1);
    expect((await call('get_artifact', { artifactId: foreign.id })).isError).toBe(true);
    expect((await call('update_artifact', { artifactId: shared.id, title: 'x' })).isError).toBe(true);
    expect((await call('delete_artifact', { artifactId: shared.id })).isError).toBe(true);

    expect((await call('delete_artifact', { artifactId: own.id })).isError).toBe(false);
    expect(JSON.parse((await call('list_trash', {})).text)).toHaveLength(1);
    expect((await call('restore_artifact', { artifactId: own.id })).isError).toBe(false);
    const created = JSON.parse((await call('create_artifact', { title: 'Neu' })).text) as { ownerEmail: string };
    expect(created.ownerEmail).toBe(employee.email);
  });
});
