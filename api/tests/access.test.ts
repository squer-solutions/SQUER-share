import { describe, expect, it } from 'vitest';
import { accessOf, isAdmin, isInternal, mayAddMember, type Access } from '../src/domain/access.js';
import { isPurgeDue, purgeAt } from '../src/domain/trash.js';
import type { Artifact, ArtifactMember, Principal } from '../src/domain/types.js';

const aad = (email: string, roles: Principal['roles']): Principal => ({ id: email, provider: 'aad', email, roles });
const admin = aad('admin@squer.io', ['share_admin', 'employee']);
const owner = aad('owner@squer.io', ['employee']);
const stranger = aad('stranger@squer.io', ['employee']);
const roleless = aad('reader@squer.io', []);
const guest: Principal = { id: 'g', provider: 'externalid', email: 'kunde@example.com', roles: ['guest'] };

function member(email: string, access: ArtifactMember['access'], canShare: boolean): ArtifactMember {
  return { email, access, canShare, addedAt: '2026-12-01T00:00:00Z', addedBy: 'owner@squer.io' };
}

function artifact(deletedAt: string | null = null): Artifact {
  return {
    id: 'a', title: 'T', description: '', titleEn: '', descriptionEn: '', variants: [],
    createdAt: '2026-12-01T00:00:00Z', createdBy: 'owner@squer.io', updatedAt: '2026-12-01T00:00:00Z', updatedBy: 'owner@squer.io',
    archivedAt: null, ownerEmail: 'owner@squer.io', deletedAt, deletedBy: deletedAt ? 'owner@squer.io' : null,
    members: [
      member('reader@squer.io', 'read', false),
      member('readshare@squer.io', 'read', true),
      member('editor@squer.io', 'edit', false),
      member('editshare@squer.io', 'edit', true),
      // An external address wrongly entered as member, and one equal to a guest's address.
      member('kunde@example.com', 'edit', true),
    ],
  };
}

const NONE: Access = { view: false, edit: false, delete: false, share: false, manageMembers: false, owner: false };
const row = (view: boolean, edit: boolean, del: boolean, share: boolean, manage: boolean, own: boolean): Access =>
  ({ view, edit, delete: del, share, manageMembers: manage, owner: own });

describe('accessOf on a live artifact', () => {
  const cases: [string, Principal, Access][] = [
    ['admin', admin, row(true, true, true, true, true, false)],
    ['owner', owner, row(true, true, true, true, true, true)],
    ['member read', aad('reader@squer.io', ['employee']), row(true, false, false, false, false, false)],
    ['member read + share', aad('readshare@squer.io', ['employee']), row(true, false, false, true, false, false)],
    ['member edit', aad('editor@squer.io', ['employee']), row(true, true, true, false, false, false)],
    ['member edit + share', aad('editshare@squer.io', ['employee']), row(true, true, true, true, false, false)],
    ['employee without membership', stranger, NONE],
    ['SQUER sign-in without internal role', roleless, NONE],
    ['guest whose address is entered as member', guest, NONE],
  ];
  for (const [name, principal, expected] of cases) {
    it(name, () => expect(accessOf(principal, artifact())).toEqual(expected));
  }

  it('the admin who owns the artifact is marked as owner', () => {
    expect(accessOf(admin, { ...artifact(), ownerEmail: admin.email }).owner).toBe(true);
  });
});

describe('accessOf in the trash', () => {
  const deleted = artifact('2026-12-01T00:00:00Z');
  const restoreOnly = (own: boolean) => row(true, false, true, false, false, own);
  it('lets owner, admins and editors see and restore only', () => {
    expect(accessOf(owner, deleted)).toEqual(restoreOnly(true));
    expect(accessOf(admin, deleted)).toEqual(restoreOnly(false));
    expect(accessOf(aad('editor@squer.io', ['employee']), deleted)).toEqual(restoreOnly(false));
    expect(accessOf(aad('editshare@squer.io', ['employee']), deleted)).toEqual(restoreOnly(false));
  });
  it('hides it from readers, strangers and guests', () => {
    expect(accessOf(aad('reader@squer.io', ['employee']), deleted)).toEqual(NONE);
    expect(accessOf(aad('readshare@squer.io', ['employee']), deleted)).toEqual(NONE);
    expect(accessOf(stranger, deleted)).toEqual(NONE);
    expect(accessOf(guest, deleted)).toEqual(NONE);
  });
});

describe('externals: read only, always', () => {
  it('never get a right on an artifact, not even as owner address or with forged roles', () => {
    const forged: Principal = { ...guest, roles: ['guest', 'share_admin', 'employee'] };
    for (const principal of [guest, forged]) {
      expect(accessOf(principal, artifact())).toEqual(NONE);
      expect(accessOf(principal, { ...artifact(), ownerEmail: principal.email })).toEqual(NONE);
      expect(isAdmin(principal)).toBe(false);
      expect(isInternal(principal)).toBe(false);
    }
  });
});

describe('mayAddMember', () => {
  const full = row(true, true, true, true, true, true);
  it('lets owner and admins give any rights', () => {
    expect(mayAddMember(full, undefined, { access: 'edit', canShare: true })).toBe(true);
  });
  it('lets sharing members give at most their own rights', () => {
    const readShare = row(true, false, false, true, false, false);
    const own = member('readshare@squer.io', 'read', true);
    expect(mayAddMember(readShare, own, { access: 'read', canShare: true })).toBe(true);
    expect(mayAddMember(readShare, own, { access: 'edit', canShare: false })).toBe(false);
    const editShare = row(true, true, true, true, false, false);
    expect(mayAddMember(editShare, member('x@squer.io', 'edit', true), { access: 'edit', canShare: true })).toBe(true);
  });
  it('refuses members without share', () => {
    expect(mayAddMember(row(true, true, true, false, false, false), member('x@squer.io', 'edit', false), { access: 'read', canShare: false }))
      .toBe(false);
  });
});

describe('trash retention', () => {
  it('purges 30 days after deletion, not before', () => {
    const deleted = artifact('2026-12-01T10:00:00.000Z');
    expect(purgeAt('2026-12-01T10:00:00.000Z')).toBe('2026-12-31T10:00:00.000Z');
    expect(isPurgeDue(deleted, new Date('2026-12-31T09:59:59.999Z'))).toBe(false);
    expect(isPurgeDue(deleted, new Date('2026-12-31T10:00:00.000Z'))).toBe(true);
    expect(isPurgeDue(artifact(), new Date('2030-01-01T00:00:00Z'))).toBe(false);
  });
});
