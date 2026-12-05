import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { expiresSoon, extendedExpiry, personState } from '../src/domain/people.js';
import type { Grant } from '../src/domain/types.js';
import * as adminService from '../src/services/admin.js';
import { addMember } from '../src/services/members.js';
import { changeAllExpiries, extendExpiring, removeFromAll, revokeAllGrants } from '../src/services/people.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

type Handler = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;
const routes = vi.hoisted(() => new Map<string, { route: string; handler: unknown }>());
vi.mock('@azure/functions', () => ({
  app: { http: (name: string, options: { route: string; handler: unknown }) => routes.set(name, options) },
}));

const html = new TextEncoder().encode('<p>x</p>');
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-01T10:00:00.000Z');
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

function grant(expiresAt: string | null, revoked = false): Grant {
  return {
    id: 'g', artifactId: 'a', email: guest.email, expiresAt, createdAt: inDays(-30), createdBy: admin.email,
    revokedAt: revoked ? inDays(-1) : null, revokedBy: revoked ? admin.email : null,
  };
}

describe('expires soon (domain)', () => {
  it('holds for active grants that end within seven days', () => {
    expect(expiresSoon(grant(inDays(1)), NOW)).toBe(true);
    expect(expiresSoon(grant(inDays(7)), NOW)).toBe(true);
    expect(expiresSoon(grant(new Date(NOW.getTime() + 7 * DAY + 1).toISOString()), NOW)).toBe(false);
    expect(expiresSoon(grant(inDays(30)), NOW)).toBe(false);
    expect(expiresSoon(grant(null), NOW)).toBe(false);
    expect(expiresSoon(grant(inDays(-1)), NOW)).toBe(false);
    expect(expiresSoon(grant(inDays(2), true), NOW)).toBe(false);
  });

  it('gives one status per person', () => {
    expect(personState([grant(null), grant(inDays(-5))], NOW)).toEqual({ status: 'active', expiresSoonAt: null });
    expect(personState([grant(inDays(5)), grant(inDays(2)), grant(null)], NOW)).toEqual({ status: 'expiring', expiresSoonAt: inDays(2) });
    expect(personState([grant(inDays(2), true), grant(inDays(40))], NOW).status).toBe('active');
    expect(personState([grant(inDays(-5)), grant(null, true)], NOW).status).toBe('expired');
    expect(personState([grant(null, true)], NOW).status).toBe('revoked');
    expect(personState([], NOW).status).toBe('revoked');
  });

  it('extends from the current end, from now once that passed, and keeps unlimited', () => {
    expect(extendedExpiry(inDays(3), 30, NOW)).toBe(inDays(33));
    expect(extendedExpiry(inDays(-3), 90, NOW)).toBe(inDays(90));
    expect(extendedExpiry(null, 30, NOW)).toBeNull();
  });
});

/** eva owns "Eigenes" and may share "Teilbar"; she only reads "Geteilt" and does not see "Fremd". */
async function world() {
  const deps = setup();
  const make = async (owner: typeof admin, title: string) => {
    const artifact = await adminService.createArtifact(deps, owner, { title, description: '' });
    await adminService.uploadFile(deps, owner, artifact.id, 'de-desktop', 'x.html', html);
    return artifact;
  };
  const artifacts = {
    own: await make(employee, 'Eigenes'),
    sharable: await make(colleague, 'Teilbar'),
    shared: await make(colleague, 'Geteilt'),
    foreign: await make(colleague, 'Fremd'),
  };
  await addMember(deps, colleague, artifacts.sharable.id, { email: employee.email, level: 'share' });
  await addMember(deps, colleague, artifacts.shared.id, { email: employee.email, level: 'read' });
  const give = (by: typeof admin, artifactId: string, days: number | null) => adminService.grantAccess(
    deps, by, artifactId, { email: guest.email, expiresAt: days === null ? null : inDays(days) });
  const grants = {
    own: await give(employee, artifacts.own.id, 3),
    sharable: await give(colleague, artifacts.sharable.id, 5),
    shared: await give(colleague, artifacts.shared.id, 4),
    foreign: await give(colleague, artifacts.foreign.id, 2),
  };
  const read = async () => {
    const all = await deps.store.listGrantsByEmail(guest.email);
    const of = (id: string) => all.find((item) => item.id === id);
    return { own: of(grants.own.id), sharable: of(grants.sharable.id), shared: of(grants.shared.id), foreign: of(grants.foreign.id) };
  };
  return { deps, artifacts, grants, read };
}

describe('actions on all artifacts of a person', () => {
  it('revokes only grants of artifacts the person may share', async () => {
    const { deps, read } = await world();
    expect(await revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 2, skipped: 1 });
    const after = await read();
    expect(after.own?.revokedBy).toBe(employee.email);
    expect(after.sharable?.revokedBy).toBe(employee.email);
    expect(after.shared?.revokedAt).toBeNull();
    expect(after.foreign?.revokedAt).toBeNull();
    expect(await revokeAllGrants(deps, employee, guest.email)).toEqual({ changed: 0, skipped: 1 });
    expect(await revokeAllGrants(deps, admin, ` ${guest.email.toUpperCase()} `)).toEqual({ changed: 2, skipped: 0 });
    expect((await read()).foreign?.revokedBy).toBe(admin.email);
  });

  it('changes the end of active grants only where the person may share', async () => {
    const { deps, artifacts, grants, read } = await world();
    await adminService.revokeGrant(deps, employee, artifacts.own.id, grants.own.id);
    expect(await changeAllExpiries(deps, employee, guest.email, null)).toEqual({ changed: 1, skipped: 1 });
    const after = await read();
    expect(after.sharable?.expiresAt).toBeNull();
    expect(after.own?.expiresAt).toBe(inDays(3));
    expect(after.shared?.expiresAt).toBe(inDays(4));
    expect(after.foreign?.expiresAt).toBe(inDays(2));
    await expect(changeAllExpiries(deps, employee, guest.email, inDays(-1))).rejects.toMatchObject({ code: 'invalid' });
  });

  it('extends grants that end soon by 30 or 90 days and leaves the others', async () => {
    const { deps, artifacts, grants, read } = await world();
    await adminService.changeExpiry(deps, colleague, artifacts.sharable.id, grants.sharable.id, inDays(40));
    expect(await extendExpiring(deps, employee, guest.email, 30)).toEqual({ changed: 1, skipped: 1 });
    let after = await read();
    expect(after.own?.expiresAt).toBe(inDays(33));
    expect(after.sharable?.expiresAt).toBe(inDays(40));
    expect(after.shared?.expiresAt).toBe(inDays(4));
    expect(after.foreign?.expiresAt).toBe(inDays(2));
    expect(await extendExpiring(deps, admin, guest.email, 90)).toEqual({ changed: 2, skipped: 0 });
    after = await read();
    expect(after.shared?.expiresAt).toBe(inDays(94));
    expect(after.foreign?.expiresAt).toBe(inDays(92));
    expect(after.own?.expiresAt).toBe(inDays(33));
  });

  it('removes a member only where the person is owner or admin', async () => {
    const { deps, artifacts } = await world();
    await addMember(deps, employee, artifacts.own.id, { email: outsider.email, level: 'read' });
    await addMember(deps, employee, artifacts.sharable.id, { email: outsider.email, level: 'read' });
    await addMember(deps, colleague, artifacts.foreign.id, { email: outsider.email, level: 'read' });
    expect(await removeFromAll(deps, employee, outsider.email)).toEqual({ changed: 1, skipped: 1 });
    const members = async (id: string) => (await deps.store.getArtifact(id))?.members.map((item) => item.email) ?? [];
    expect(await members(artifacts.own.id)).not.toContain(outsider.email);
    expect(await members(artifacts.sharable.id)).toContain(outsider.email);
    expect(await members(artifacts.foreign.id)).toContain(outsider.email);
    expect(await removeFromAll(deps, admin, outsider.email)).toEqual({ changed: 2, skipped: 0 });
  });

  it('changes nothing for people without rights and refuses guests', async () => {
    const { deps, read } = await world();
    expect(await revokeAllGrants(deps, outsider, guest.email)).toEqual({ changed: 0, skipped: 0 });
    expect(await extendExpiring(deps, outsider, guest.email, 30)).toEqual({ changed: 0, skipped: 0 });
    for (const who of [guest, { ...admin, provider: 'externalid' as const }]) {
      await expect(revokeAllGrants(deps, who, guest.email)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(changeAllExpiries(deps, who, guest.email, null)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(extendExpiring(deps, who, guest.email, 30)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(removeFromAll(deps, who, employee.email)).rejects.toMatchObject({ code: 'forbidden' });
    }
    await expect(revokeAllGrants(deps, employee, 'keine adresse')).rejects.toMatchObject({ code: 'invalid' });
    const after = await read();
    expect([after.own, after.sharable, after.shared, after.foreign].every((item) => item?.revokedAt === null)).toBe(true);
  });
});

describe('routes of the user page', () => {
  function request(roles: string[], provider: string): HttpRequest {
    const header = Buffer.from(JSON.stringify({ identityProvider: provider, userId: 'u', userDetails: 'x@example.com', userRoles: roles })).toString('base64');
    return { headers: new Headers({ 'x-ms-client-principal': header }) } as unknown as HttpRequest;
  }
  const context = { error: () => undefined } as unknown as InvocationContext;

  it('keeps guests and unauthenticated callers out of every route', async () => {
    await import('../src/functions/people.js');
    expect([...routes.values()].map((item) => item.route).sort()).toEqual([
      'manage/overview/users', 'manage/people/delete', 'manage/people/expiry', 'manage/people/extend', 'manage/people/remove-member', 'manage/people/revoke',
    ]);
    for (const { handler } of routes.values()) {
      const call = handler as Handler;
      expect((await call(request(['guest'], 'externalid'), context)).status).toBe(403);
      expect((await call(request(['guest', 'employee', 'share_admin'], 'externalid'), context)).status).toBe(403);
      expect((await call({ headers: new Headers() } as unknown as HttpRequest, context)).status).toBe(401);
    }
  });
});
