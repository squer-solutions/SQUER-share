import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { ShareError } from '../src/domain/errors.js';
import { artifactActivity } from '../src/services/activity.js';
import * as adminService from '../src/services/admin.js';
import { listForGuest, openArtifact } from '../src/services/guest.js';
import { usersOverview, usersPage } from '../src/services/overview.js';
import { deletePerson } from '../src/services/personDelete.js';
import { moveToTrash } from '../src/services/trash.js';
import { admin, colleague, employee, guest, otherGuest, setup } from './helpers.js';

type Handler = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;
const routes = vi.hoisted(() => new Map<string, { route: string; methods: string[]; handler: unknown }>());
vi.mock('@azure/functions', () => ({
  app: { http: (name: string, options: { route: string; methods: string[]; handler: unknown }) => routes.set(name, options) },
}));

const html = new TextEncoder().encode('<p>x</p>');

/** The guest has grants on three artifacts of two owners, one of them in the trash; another guest shares one. */
async function world() {
  const deps = setup();
  const make = async (owner: typeof admin, title: string) => {
    const artifact = await adminService.createArtifact(deps, owner, { title, description: '' });
    await adminService.uploadFile(deps, owner, artifact.id, 'de-desktop', 'x.html', html);
    return artifact;
  };
  const artifacts = { own: await make(employee, 'Eigenes'), other: await make(colleague, 'Fremd'), trashed: await make(colleague, 'Gelöscht') };
  const grants = {
    own: await adminService.grantAccess(deps, employee, artifacts.own.id, { email: guest.email, expiresAt: null }),
    other: await adminService.grantAccess(deps, colleague, artifacts.other.id, { email: guest.email, expiresAt: null }),
    trashed: await adminService.grantAccess(deps, colleague, artifacts.trashed.id, { email: guest.email, expiresAt: null }),
    neighbour: await adminService.grantAccess(deps, employee, artifacts.own.id, { email: otherGuest.email, expiresAt: null }),
  };
  await adminService.recordInvitation(deps, employee, artifacts.own.id, grants.own.id);
  await adminService.recordInvitation(deps, employee, artifacts.own.id, grants.neighbour.id);
  await adminService.revokeGrant(deps, colleague, artifacts.other.id, grants.other.id);
  await openArtifact(deps, guest, artifacts.own.id, { language: 'de', device: 'desktop' });
  await moveToTrash(deps, colleague, artifacts.trashed.id);
  return { deps, artifacts, grants };
}

describe('delete an external person (S-82)', () => {
  it('lets only admins through the SQUER tenant do it', async () => {
    const { deps } = await world();
    for (const who of [employee, colleague, guest, { ...admin, provider: 'externalid' as const }, { ...guest, roles: ['guest', 'share_admin'] as const }]) {
      await expect(deletePerson(deps, { ...who, roles: [...who.roles] }, guest.email)).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(await deps.store.listGrantsByEmail(guest.email)).toHaveLength(3);
    expect(deps.directory.emails.has(guest.email)).toBe(true);
  });

  it('removes every grant with its invitations on all artifacts, also in the trash, then the account', async () => {
    const { deps, artifacts, grants } = await world();
    expect(await deletePerson(deps, admin, ` ${guest.email.toUpperCase()} `)).toEqual({ removedGrants: 3, artifacts: 3, account: 'removed' });
    expect(await deps.store.listGrantsByEmail(guest.email)).toEqual([]);
    expect(await deps.store.getGrant(grants.trashed.id)).toBeUndefined();
    expect(deps.directory.emails.has(guest.email)).toBe(false);
    // The other person on the same artifact keeps grant, invitation and account.
    expect((await deps.store.listGrantsByArtifact(artifacts.own.id)).map((item) => item.email)).toEqual([otherGuest.email]);
    expect((await deps.store.listInvitationsByArtifact(artifacts.own.id)).map((item) => item.email)).toEqual([otherGuest.email]);
    expect(deps.directory.emails.has(otherGuest.email)).toBe(true);
  });

  it('ends the access at once and keeps the view count of the artifact', async () => {
    const { deps, artifacts } = await world();
    await deletePerson(deps, admin, guest.email);
    expect(await listForGuest(deps, guest)).toEqual([]);
    await expect(openArtifact(deps, guest, artifacts.own.id, { language: 'de', device: 'desktop' })).rejects.toMatchObject({ code: 'not_found' });
    expect(await deps.store.listViewsByArtifact(artifacts.own.id)).toHaveLength(1);
    const details = await adminService.artifactDetails(deps, admin, artifacts.own.id);
    expect(details.views).toHaveLength(1);
    expect(details.grants.map((item) => item.email)).toEqual([otherGuest.email]);
  });

  it('takes the person out of the list of users, for admins and for the people who shared', async () => {
    const { deps } = await world();
    const emails = async (who: typeof admin) => (await usersOverview(deps.store, deps.clock, who)).map((person) => person.email);
    expect(await emails(admin)).toContain(guest.email);
    await deletePerson(deps, admin, guest.email);
    expect(await emails(admin)).not.toContain(guest.email);
    expect(await emails(employee)).not.toContain(guest.email);
    expect(await emails(admin)).toContain(otherGuest.email);
    const page = await usersPage(deps.store, deps.clock, admin, { q: guest.email, kind: 'external' });
    expect(page.items).toEqual([]);
    expect(page.counts.external).toBe(0);
  });

  it('writes one entry into the activity log of every artifact concerned', async () => {
    const { deps, artifacts } = await world();
    deps.advance(1000);
    await deletePerson(deps, admin, guest.email);
    for (const id of [artifacts.own.id, artifacts.other.id]) {
      const [newest] = (await artifactActivity(deps, admin, id, { limit: 1 })).items;
      expect(newest).toMatchObject({ kind: 'grant_removed', actor: admin.email, artifactId: id, detail: { email: guest.email } });
    }
    const trashed = await deps.store.listActivity({ type: 'artifact', id: artifacts.trashed.id }, { limit: 1 });
    expect(trashed.items[0]?.kind).toBe('grant_removed');
  });

  it('removes the grants also when the directory fails, reports it, and finishes on the second call', async () => {
    const { deps } = await world();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    deps.directory.failWith = new ShareError('unavailable', 'down');
    expect(await deletePerson(deps, admin, guest.email)).toEqual({ removedGrants: 3, artifacts: 3, account: 'failed' });
    expect(await deps.store.listGrantsByEmail(guest.email)).toEqual([]);
    expect(deps.directory.emails.has(guest.email)).toBe(true);
    expect(JSON.stringify(log.mock.calls)).not.toContain(guest.email);
    log.mockRestore();
    deps.directory.failWith = undefined;
    expect(await deletePerson(deps, admin, guest.email)).toEqual({ removedGrants: 0, artifacts: 0, account: 'removed' });
    expect(await deletePerson(deps, admin, guest.email)).toEqual({ removedGrants: 0, artifacts: 0, account: 'absent' });
  });

  it('refuses internal addresses and invalid input and changes nothing', async () => {
    const { deps } = await world();
    // A grant of a SQUER address from before such grants were refused (S-85).
    const internal = await adminService.createArtifact(deps, admin, { title: 'Intern', description: '' });
    await deps.store.putGrant({
      id: deps.ids.id(), artifactId: internal.id, email: employee.email, expiresAt: null,
      createdAt: deps.clock.now().toISOString(), createdBy: admin.email, revokedAt: null, revokedBy: null,
    });
    deps.directory.emails.add(employee.email);
    await expect(deletePerson(deps, admin, employee.email)).rejects.toMatchObject({ code: 'invalid' });
    await expect(deletePerson({ ...deps, internalDomains: ['example.com'] }, admin, guest.email)).rejects.toMatchObject({ code: 'invalid' });
    await expect(deletePerson(deps, admin, 'keine adresse')).rejects.toMatchObject({ code: 'invalid' });
    expect(await deps.store.listGrantsByEmail(employee.email)).toHaveLength(1);
    expect(await deps.store.listGrantsByEmail(guest.email)).toHaveLength(3);
    expect(deps.directory.emails.has(employee.email)).toBe(true);
  });

  it('lets the person be invited again afterwards, as a new account with a new grant', async () => {
    const { deps, artifacts } = await world();
    await deletePerson(deps, admin, guest.email);
    await adminService.grantAccess(deps, employee, artifacts.own.id, { email: guest.email, expiresAt: null });
    expect(deps.directory.emails.has(guest.email)).toBe(true);
    expect((await listForGuest(deps, guest)).map((item) => item.id)).toEqual([artifacts.own.id]);
  });
});

describe('route manage/people/delete', () => {
  function request(roles: string[], provider: string, body: unknown): HttpRequest {
    const header = Buffer.from(JSON.stringify({ identityProvider: provider, userId: 'u', userDetails: 'eva@squer.io', userRoles: roles })).toString('base64');
    return { headers: new Headers({ 'x-ms-client-principal': header }), text: async () => JSON.stringify(body) } as unknown as HttpRequest;
  }
  const context = { error: () => undefined } as unknown as InvocationContext;

  it('takes the address in the body of a POST and keeps guests and employees out', async () => {
    vi.stubEnv('LOCAL_DEV', '1');
    vi.stubEnv('SHARE_STORE', 'memory');
    await import('../src/functions/people.js');
    const route = routes.get('peopleDelete');
    expect(route).toMatchObject({ route: 'manage/people/delete', methods: ['POST'] });
    const call = route?.handler as Handler;
    const body = { email: 'kunde@example.com' };
    expect((await call({ headers: new Headers() } as unknown as HttpRequest, context)).status).toBe(401);
    expect((await call(request(['guest'], 'externalid', body), context)).status).toBe(403);
    expect((await call(request(['guest', 'share_admin'], 'externalid', body), context)).status).toBe(403);
    expect((await call(request(['authenticated', 'employee'], 'aad', body), context)).status).toBe(403);
    expect((await call(request(['authenticated', 'employee', 'share_admin'], 'aad', {}), context)).status).toBe(400);
    const done = await call(request(['authenticated', 'employee', 'share_admin'], 'aad', body), context);
    expect(done).toMatchObject({ status: 200, jsonBody: { removedGrants: 0, artifacts: 0, account: 'absent' } });
    vi.unstubAllEnvs();
  });
});
