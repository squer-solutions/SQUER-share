import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ShareError } from '../src/domain/errors.js';
import { invitationText, mailTitle } from '../src/domain/invitationText.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { TOOLS } from '../src/mcp/tools.js';
import { artifactActivity } from '../src/services/activity.js';
import * as adminService from '../src/services/admin.js';
import { listForGuest } from '../src/services/guest.js';
import { inviteExternal, prepareInvitation, recordInvitationSent } from '../src/services/invitations.js';
import { addMember } from '../src/services/members.js';
import { moveToTrash } from '../src/services/trash.js';
import * as workspaces from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<!doctype html><h1>x</h1>');
const DAY = 24 * 60 * 60 * 1000;

async function world() {
  const deps = setup();
  const artifact = await adminService.createArtifact(deps, employee, { title: 'Angebot', description: '', titleEn: 'Offer', descriptionEn: '' });
  await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'a.html', html);
  const input = { artifactId: artifact.id, email: guest.email, language: 'de' as const };
  const inDays = (days: number) => new Date(deps.clock.now().getTime() + days * DAY).toISOString();
  return { deps, artifact, input, inDays };
}

describe('text of the invitation (domain)', () => {
  it('names title, link, address, end and sender, in German and English', () => {
    const input = { title: 'Angebot', link: 'https://portal.test/a/1', email: 'kunde@example.com', expiresAt: '2027-01-31T12:00:00.000Z', sender: 'eva@squer.io' };
    const de = invitationText({ ...input, language: 'de' });
    expect(de.subject).toBe('Angebot – von SQUER für Sie freigegeben');
    expect(de.body).toBe('Guten Tag,\n\nich habe Ihnen „Angebot“ freigegeben. Sie finden es hier:\nhttps://portal.test/a/1\n\nMelden Sie sich mit dieser E-Mail-Adresse (kunde@example.com) an; Sie erhalten dabei einen Einmalcode per Mail. Ein Konto oder Passwort brauchen Sie nicht.\nDer Zugriff ist bis 31.01.2027 möglich.\n\nViele Grüße\neva@squer.io');
    const en = invitationText({ ...input, language: 'en', expiresAt: null });
    expect(en.subject).toBe('Angebot – shared with you by SQUER');
    expect(en.body).not.toContain('until');
    expect(en.body).toContain('No account or password needed.\n\nBest regards\neva@squer.io');
    expect(mailTitle('en', 'Angebot', 'Offer')).toBe('Offer');
    expect(mailTitle('en', 'Angebot', ' ')).toBe('Angebot');
    expect(mailTitle('de', 'Angebot', 'Offer')).toBe('Angebot');
  });
});

describe('prepare an invitation (S-83, step 1)', () => {
  it('returns recipient, end, text and links and changes nothing', async () => {
    const { deps, artifact, input, inDays } = await world();
    const before = (await artifactActivity(deps, employee, artifact.id)).items.length;
    const prepared = await prepareInvitation(deps, employee, { ...input, email: ' Kunde@Example.com ' });
    expect(prepared).toMatchObject({
      artifactId: artifact.id, recipient: guest.email, expiresAt: inDays(30), language: 'de', existingGrant: null,
      link: `https://portal.test/a/${artifact.id}`, previewLink: `https://portal.test/admin/a/${artifact.id}/vorschau/de-desktop`,
      subject: 'Angebot – von SQUER für Sie freigegeben',
    });
    expect(prepared.body).toContain(`https://portal.test/a/${artifact.id}`);
    expect(prepared.body).toContain(`(${guest.email})`);
    expect(prepared.body.endsWith(`Viele Grüße\n${employee.email}`)).toBe(true);
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([]);
    expect([...deps.directory.emails]).toEqual([]);
    expect((await artifactActivity(deps, employee, artifact.id)).items).toHaveLength(before);
    // Not even a directory that is down gets in the way: it is not asked.
    deps.directory.failWith = new ShareError('unavailable', 'down');
    expect((await prepareInvitation(deps, employee, { ...input, language: 'en', expiresAt: null })).subject).toBe('Offer – shared with you by SQUER');
  });

  it('takes the end from the workspace when none is given, and the given one otherwise', async () => {
    const { deps, artifact, input, inDays } = await world();
    const workspace = await workspaces.createWorkspace(deps, employee, 'Kunde A');
    await workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, 7);
    await workspaces.moveArtifact(deps, employee, artifact.id, { workspaceId: workspace.id, folderId: null });
    expect((await prepareInvitation(deps, employee, input)).expiresAt).toBe(inDays(7));
    expect((await prepareInvitation(deps, employee, { ...input, expiresAt: inDays(90) })).expiresAt).toBe(inDays(90));
    expect((await prepareInvitation(deps, employee, { ...input, expiresAt: null })).expiresAt).toBeNull();
    await workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, 'unlimited');
    expect((await inviteExternal(deps, employee, input)).expiresAt).toBeNull();
  });

  it('refuses without the right to share, internal addresses and artifacts nobody could open', async () => {
    const { deps, artifact, input, inDays } = await world();
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'read' });
    for (const step of [prepareInvitation, inviteExternal]) {
      await expect(step(deps, colleague, input)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(step(deps, outsider, input)).rejects.toMatchObject({ code: 'not_found' });
      await expect(step(deps, guest, input)).rejects.toMatchObject({ code: 'not_found' });
      await expect(step(deps, employee, { ...input, email: colleague.email })).rejects.toMatchObject({ code: 'invalid' });
      await expect(step({ ...deps, internalDomains: ['example.com'] }, employee, input)).rejects.toMatchObject({ code: 'invalid' });
      await expect(step(deps, employee, { ...input, email: 'keine adresse' })).rejects.toMatchObject({ code: 'invalid' });
      await expect(step(deps, employee, { ...input, expiresAt: inDays(-1) })).rejects.toMatchObject({ code: 'invalid' });
    }
    const empty = await adminService.createArtifact(deps, employee, { title: 'Leer', description: '' });
    await expect(inviteExternal(deps, employee, { ...input, artifactId: empty.id })).rejects.toThrow(/no version/);
    await adminService.updateArtifact(deps, employee, artifact.id, { archived: true });
    await expect(inviteExternal(deps, employee, input)).rejects.toThrow(/deactivated/);
    await adminService.updateArtifact(deps, employee, artifact.id, { archived: false });
    await moveToTrash(deps, employee, artifact.id);
    // In the trash nobody has the right to share (accessOf), so the answer is the one of a missing right.
    await expect(prepareInvitation(deps, employee, input)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(inviteExternal(deps, admin, input)).rejects.toMatchObject({ code: 'forbidden' });
    expect(await deps.store.listAllGrants()).toEqual([]);
    expect([...deps.directory.emails]).toEqual([]);
  });
});

describe('invite an external person (S-83, steps 2 and 3)', () => {
  it('creates account and grant once, like the portal, and says that no mail went out', async () => {
    const { deps, artifact, input, inDays } = await world();
    const prepared = await prepareInvitation(deps, employee, input);
    const invited = await inviteExternal(deps, employee, input);
    expect(invited).toMatchObject({ mail: 'not_sent_yet', recipient: guest.email, expiresAt: inDays(30), subject: prepared.subject, body: prepared.body, link: prepared.link });
    expect([...deps.directory.emails]).toEqual([guest.email]);
    const grants = await deps.store.listGrantsByArtifact(artifact.id);
    expect(grants).toEqual([expect.objectContaining({ id: invited.grantId, email: guest.email, createdBy: employee.email, expiresAt: inDays(30) })]);
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([artifact.id]);
    expect(await deps.store.listInvitationsByArtifact(artifact.id)).toEqual([]);
    expect((await artifactActivity(deps, employee, artifact.id)).items.some((item) => item.kind === 'grant_created' && item.detail.email === guest.email)).toBe(true);
  });

  it('is idempotent for the same address: no second grant, the end changes only when asked', async () => {
    const { deps, artifact, input, inDays } = await world();
    const first = await inviteExternal(deps, employee, input);
    const again = await prepareInvitation(deps, employee, input);
    expect(again.existingGrant).toEqual({ id: first.grantId, expiresAt: inDays(30) });
    expect(again.body).toBe(first.body);
    const second = await inviteExternal(deps, employee, input);
    expect(second.grantId).toBe(first.grantId);
    expect(second.expiresAt).toBe(inDays(30));
    const longer = await inviteExternal(deps, employee, { ...input, expiresAt: inDays(90) });
    expect(longer.grantId).toBe(first.grantId);
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([expect.objectContaining({ id: first.grantId, expiresAt: inDays(90) })]);
    expect([...deps.directory.emails]).toEqual([guest.email]);
  });

  it('shares nothing when the account cannot be created', async () => {
    const { deps, artifact, input } = await world();
    deps.directory.failWith = new ShareError('unavailable', 'down');
    await expect(inviteExternal(deps, employee, input)).rejects.toMatchObject({ code: 'unavailable' });
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([]);
  });

  it('records the sent mail by grant or by address, with the rights of the portal', async () => {
    const { deps, artifact, input } = await world();
    const invited = await inviteExternal(deps, employee, input);
    deps.advance(1000);
    const byGrant = await recordInvitationSent(deps, employee, { artifactId: artifact.id, grantId: invited.grantId });
    expect(byGrant).toMatchObject({ grantId: invited.grantId, email: guest.email, sentBy: employee.email, sentAt: deps.clock.now().toISOString() });
    await recordInvitationSent(deps, employee, { artifactId: artifact.id, email: guest.email.toUpperCase() });
    expect(await deps.store.listInvitationsByArtifact(artifact.id)).toHaveLength(2);
    const details = await adminService.artifactDetails(deps, employee, artifact.id);
    expect(details.grants[0]?.lastInvitationAt).toBe(byGrant.sentAt);
    expect((await artifactActivity(deps, employee, artifact.id)).items[0]).toMatchObject({ kind: 'invitation_recorded', detail: { email: guest.email } });
    await expect(recordInvitationSent(deps, employee, { artifactId: artifact.id, email: 'andere@example.com' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(recordInvitationSent(deps, outsider, { artifactId: artifact.id, email: guest.email })).rejects.toMatchObject({ code: 'not_found' });
    await adminService.revokeGrant(deps, employee, artifact.id, invited.grantId);
    await expect(recordInvitationSent(deps, employee, { artifactId: artifact.id, grantId: invited.grantId })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('the three tools of the connector', () => {
  const call = async (deps: ReturnType<typeof setup>, principal: typeof admin, name: string, args: Record<string, unknown>) => {
    const answer = await handleRpc(deps, principal, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })!);
    const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
    const text = result?.content[0]?.text ?? '';
    return { isError: result?.isError, text, data: result && !result.isError ? JSON.parse(text) as Record<string, unknown> : {} };
  };

  it('prepare, invite and record through the protocol, with days, a date or the default', async () => {
    const { deps, artifact, inDays } = await world();
    const args = { artifactId: artifact.id, email: guest.email };
    const prepared = await call(deps, employee, 'prepare_invitation', { ...args, days: 7, language: 'en' });
    expect(prepared.data).toMatchObject({ recipient: guest.email, expiresAt: inDays(7), subject: 'Offer – shared with you by SQUER', existingGrant: null });
    expect(await deps.store.listAllGrants()).toEqual([]);
    const invited = await call(deps, employee, 'invite_external', { ...args, days: 7, language: 'en' });
    expect(invited.data).toMatchObject({ mail: 'not_sent_yet', body: prepared.data.body, expiresAt: inDays(7) });
    expect((await call(deps, employee, 'prepare_invitation', args)).data).toMatchObject({ expiresAt: inDays(7), existingGrant: { id: invited.data.grantId } });
    expect((await call(deps, employee, 'record_invitation_sent', { artifactId: artifact.id, grantId: invited.data.grantId })).isError).toBe(false);
    expect(await deps.store.listInvitationsByArtifact(artifact.id)).toHaveLength(1);
    expect((await call(deps, employee, 'prepare_invitation', { ...args, unlimited: true })).data.expiresAt).toBeNull();
    expect((await call(deps, employee, 'prepare_invitation', { ...args, days: 7, unlimited: true })).isError).toBe(true);
    expect((await call(deps, employee, 'record_invitation_sent', { artifactId: artifact.id })).isError).toBe(true);
    expect((await call(deps, outsider, 'invite_external', args)).text).toMatch(/^not_found/);
    expect((await call(deps, employee, 'invite_external', { ...args, email: colleague.email })).text).toMatch(/^invalid: this is a SQUER address/);
  });

  it('tells Claude the order, the exact text and that SQUER Share sends no mail', async () => {
    const spec = (name: string) => TOOLS.find((tool) => tool.name === name);
    expect(spec('prepare_invitation')).toMatchObject({ readOnly: true, destructive: false });
    expect(spec('invite_external')).toMatchObject({ readOnly: false, destructive: false });
    expect(spec('record_invitation_sent')).toMatchObject({ readOnly: false, destructive: false });
    expect(spec('prepare_invitation')?.description).toMatch(/Changes nothing/);
    expect(spec('prepare_invitation')?.description).toMatch(/ALWAYS call this first/);
    expect(spec('invite_external')?.description).toMatch(/only after the person said yes/);
    expect(spec('invite_external')?.description).toMatch(/EXACTLY as returned/);
    expect(spec('invite_external')?.description).toMatch(/no CC, no BCC/);
    expect(spec('invite_external')?.description).toMatch(/SQUER Share sends NO mail/);
    const init = await handleRpc(setup(), admin, parseRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })!);
    const instructions = init && 'result' in init ? (init.result as { instructions: string }).instructions : '';
    for (const part of ['prepare_invitation first', 'Nothing is created before the yes', 'EXACTLY as returned', 'never sends mail', 'no mail connector', 'do not call record_invitation_sent']) {
      expect(instructions.toLowerCase(), part).toContain(part.toLowerCase());
    }
  });
});

describe('the API still sends no mail', () => {
  it('has no code that sends mail and asks Graph for nothing but users', () => {
    const files = (folder: string): string[] => readdirSync(new URL(folder, import.meta.url), { withFileTypes: true })
      .flatMap((entry) => (entry.isDirectory() ? files(`${folder}${entry.name}/`) : [`${folder}${entry.name}`]));
    const sources = files('../src/').map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');
    expect(sources).not.toMatch(/sendMail|nodemailer|smtp:/i);
    const paths = [...sources.matchAll(/this\.graph\('\w+', [`'](\/[a-z]+)/g)].map((match) => match[1]);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path === '/users')).toBe(true);
    expect(sources.match(/graph\.microsoft\.com\/[\w.]+/g)).toEqual(['graph.microsoft.com/v1.0', 'graph.microsoft.com/.default']);
  });
});
