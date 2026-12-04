import { describe, expect, it } from 'vitest';
import * as adminService from '../src/services/admin.js';
import { openArtifact } from '../src/services/guest.js';
import { addMember } from '../src/services/members.js';
import { usersOverview, type UserPerson } from '../src/services/overview.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<p>x</p>');
const DAY = 24 * 60 * 60 * 1000;

/**
 * eva owns "Eigenes"; ben owns "Geteilt" (eva: read member), "Teilbar" (eva: share member) and
 * "Fremd" (nobody else). kunde has grants on all four, geheim only on "Fremd".
 */
async function world() {
  const deps = setup();
  const make = async (owner: typeof admin, title: string) => {
    const artifact = await adminService.createArtifact(deps, owner, { title, description: '' });
    await adminService.uploadFile(deps, owner, artifact.id, 'de-desktop', 'x.html', html);
    return artifact;
  };
  const own = await make(employee, 'Eigenes');
  const shared = await make(colleague, 'Geteilt');
  const sharable = await make(colleague, 'Teilbar');
  const foreign = await make(colleague, 'Fremd');
  await addMember(deps, colleague, shared.id, { email: employee.email, level: 'read' });
  await addMember(deps, colleague, sharable.id, { email: employee.email, level: 'share' });
  await addMember(deps, colleague, foreign.id, { email: 'nur.fremd@squer.io', level: 'edit' });
  const far = new Date(deps.clock.now().getTime() + 60 * DAY).toISOString();
  const grants = {
    own: await adminService.grantAccess(deps, employee, own.id, { email: guest.email, expiresAt: far }),
    shared: await adminService.grantAccess(deps, colleague, shared.id, { email: guest.email, expiresAt: far }),
    sharable: await adminService.grantAccess(deps, colleague, sharable.id, { email: guest.email, expiresAt: far }),
    foreign: await adminService.grantAccess(deps, colleague, foreign.id, { email: guest.email, expiresAt: far }),
    secret: await adminService.grantAccess(deps, colleague, foreign.id, { email: 'geheim@example.com', expiresAt: null }),
  };
  return { deps, own, shared, sharable, foreign, grants };
}

const find = (people: UserPerson[], kind: UserPerson['kind'], email: string) =>
  people.find((person) => person.kind === kind && person.email === email);

describe('users overview', () => {
  it('shows an admin every person with every artifact', async () => {
    const { deps, own } = await world();
    await openArtifact(deps, guest, own.id, { language: 'de', device: 'desktop' });
    const people = await usersOverview(deps.store, deps.clock, admin);
    expect(people.filter((person) => person.kind === 'external').map((person) => person.email))
      .toEqual(['geheim@example.com', guest.email]);
    expect(people.filter((person) => person.kind === 'internal').map((person) => person.email))
      .toEqual([colleague.email, employee.email, 'nur.fremd@squer.io']);
    const kunde = find(people, 'external', guest.email);
    expect(kunde).toMatchObject({ artifactCount: 4, status: 'active', sharedBy: [colleague.email, employee.email] });
    expect(kunde?.lastViewAt).not.toBeNull();
    expect(kunde?.grants.every((item) => item.canShare)).toBe(true);
    expect(kunde?.grants.find((item) => item.artifactTitle === 'Eigenes')).toMatchObject({ views: 1, ownerEmail: employee.email });
    const eva = find(people, 'internal', employee.email);
    expect(eva?.memberships.map((item) => [item.artifactTitle, item.role, item.canManage])).toEqual([
      ['Eigenes', 'owner', false], ['Geteilt', 'read', true], ['Teilbar', 'share', true],
    ]);
    expect(eva).toMatchObject({ artifactCount: 3, status: 'active', sharedBy: [colleague.email] });
  });

  it('shows an employee only people of artifacts they may see, each with only those artifacts', async () => {
    const { deps } = await world();
    const people = await usersOverview(deps.store, deps.clock, employee);
    expect(people.map((person) => `${person.kind}:${person.email}`)).toEqual([
      `internal:${colleague.email}`, `internal:${employee.email}`, `external:${guest.email}`,
    ]);
    const kunde = find(people, 'external', guest.email);
    expect(kunde?.grants.map((item) => [item.artifactTitle, item.canShare]).sort()).toEqual([
      ['Eigenes', true], ['Geteilt', false], ['Teilbar', true],
    ]);
    expect(kunde?.artifactCount).toBe(3);
    const ben = find(people, 'internal', colleague.email);
    expect(ben?.memberships.map((item) => item.artifactTitle)).toEqual(['Geteilt', 'Teilbar']);
    const eva = find(people, 'internal', employee.email);
    // Changing levels and removing members stays with owner and admins, also with the right to share.
    expect(eva?.memberships.map((item) => [item.artifactTitle, item.canManage, item.canShare])).toEqual([
      ['Eigenes', false, true], ['Geteilt', false, false], ['Teilbar', false, true],
    ]);
    expect(JSON.stringify(people)).not.toMatch(/Fremd|geheim@|nur\.fremd@/);
  });

  it('shows nothing to people without any artifact and to guests', async () => {
    const { deps } = await world();
    expect(await usersOverview(deps.store, deps.clock, outsider)).toEqual([]);
    expect(await usersOverview(deps.store, deps.clock, guest)).toEqual([]);
    // A guest role from the wrong sign-in or an internal role through External ID gives nothing either.
    expect(await usersOverview(deps.store, deps.clock, { ...admin, provider: 'externalid' })).toEqual([]);
  });

  it('derives the status of a person from the grants the viewer may see', async () => {
    const { deps, own, grants } = await world();
    const status = async (viewer = admin) =>
      find(await usersOverview(deps.store, deps.clock, viewer), 'external', guest.email);
    const soon = new Date(deps.clock.now().getTime() + 3 * DAY).toISOString();
    await adminService.changeExpiry(deps, employee, own.id, grants.own.id, soon);
    expect(await status()).toMatchObject({ status: 'expiring', expiresSoonAt: soon });
    expect((await status())?.grants.filter((item) => item.expiresSoon).map((item) => item.artifactTitle)).toEqual(['Eigenes']);
    deps.advance(4 * DAY);
    expect(await status()).toMatchObject({ status: 'active', expiresSoonAt: null, artifactCount: 3 });
    deps.advance(60 * DAY);
    expect(await status()).toMatchObject({ status: 'expired', artifactCount: 0 });
    for (const [artifactId, grant] of [[own.id, grants.own], [grants.shared.artifactId, grants.shared],
      [grants.sharable.artifactId, grants.sharable], [grants.foreign.artifactId, grants.foreign]] as const) {
      await adminService.revokeGrant(deps, admin, artifactId, grant.id);
    }
    expect(await status()).toMatchObject({ status: 'revoked' });
  });
});
