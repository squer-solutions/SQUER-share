import { describe, expect, it } from 'vitest';
import { accessOf, isAdmin, isInternal, mayAddMember, type Access } from '../src/domain/access.js';
import { memberFromRecord, membersFromRecords } from '../src/domain/members.js';
import { isPurgeDue, purgeAt } from '../src/domain/trash.js';
import type { Artifact, ArtifactMember, MemberLevel, Principal } from '../src/domain/types.js';
import { MemoryStore } from '../src/store/memoryStore.js';

const aad = (email: string, roles: Principal['roles']): Principal => ({ id: email, provider: 'aad', email, roles });
const admin = aad('admin@squer.io', ['share_admin', 'employee']);
const owner = aad('owner@squer.io', ['employee']);
const stranger = aad('stranger@squer.io', ['employee']);
const roleless = aad('reader@squer.io', []);
const guest: Principal = { id: 'g', provider: 'externalid', email: 'kunde@example.com', roles: ['guest'] };

function member(email: string, level: MemberLevel): ArtifactMember {
  return { email, level, addedAt: '2026-12-01T00:00:00Z', addedBy: 'owner@squer.io' };
}

function artifact(deletedAt: string | null = null): Artifact {
  return {
    id: 'a', title: 'T', description: '', titleEn: '', descriptionEn: '', variants: [],
    createdAt: '2026-12-01T00:00:00Z', createdBy: 'owner@squer.io', updatedAt: '2026-12-01T00:00:00Z', updatedBy: 'owner@squer.io',
    archivedAt: null, ownerEmail: 'owner@squer.io', deletedAt, deletedBy: deletedAt ? 'owner@squer.io' : null,
    workspaceId: null, folderId: null,
    members: [
      member('reader@squer.io', 'read'),
      member('sharer@squer.io', 'share'),
      member('editor@squer.io', 'edit'),
      // An external address wrongly entered as member, and one equal to a guest's address.
      member('kunde@example.com', 'edit'),
    ],
  };
}

const NONE: Access = { view: false, edit: false, delete: false, share: false, manageMembers: false, owner: false, level: null };
/** The level follows from the rights unless given: edit, share, read or none. */
const row = (
  view: boolean, edit: boolean, del: boolean, share: boolean, manage: boolean, own: boolean,
  level: MemberLevel | null = edit ? 'edit' : share ? 'share' : view ? 'read' : null,
): Access => ({ view, edit, delete: del, share, manageMembers: manage, owner: own, level });

describe('accessOf on a live artifact', () => {
  const cases: [string, Principal, Access][] = [
    ['admin', admin, row(true, true, true, true, true, false)],
    ['owner', owner, row(true, true, true, true, true, true)],
    ['member read', aad('reader@squer.io', ['employee']), row(true, false, false, false, false, false)],
    ['member share', aad('sharer@squer.io', ['employee']), row(true, false, false, true, false, false)],
    ['member edit (always shares)', aad('editor@squer.io', ['employee']), row(true, true, true, true, false, false)],
    ['admin who is also member read', { ...admin, email: 'reader@squer.io' }, row(true, true, true, true, true, false)],
    ['employee without membership', stranger, NONE],
    ['SQUER sign-in without internal role', roleless, NONE],
    ['SQUER sign-in with only the guest role', aad('editor@squer.io', ['guest']), NONE],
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
  const restoreOnly = (own: boolean) => row(true, false, true, false, false, own, null);
  it('lets owner, admins and editors see and restore only', () => {
    expect(accessOf(owner, deleted)).toEqual(restoreOnly(true));
    expect(accessOf(admin, deleted)).toEqual(restoreOnly(false));
    expect(accessOf(aad('editor@squer.io', ['employee']), deleted)).toEqual(restoreOnly(false));
  });
  it('hides it from readers, sharers, strangers and guests', () => {
    expect(accessOf(aad('reader@squer.io', ['employee']), deleted)).toEqual(NONE);
    expect(accessOf(aad('sharer@squer.io', ['employee']), deleted)).toEqual(NONE);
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
  const LEVELS: MemberLevel[] = ['read', 'share', 'edit'];
  const full = row(true, true, true, true, true, true);
  const accessFor = (level: MemberLevel) => accessOf(aad('x@squer.io', ['employee']), { ...artifact(), members: [member('x@squer.io', level)] });

  it('lets owner and admins give any level', () => {
    for (const wanted of LEVELS) expect(mayAddMember(full, wanted)).toBe(true);
    // An admin who is also entered as reader is not limited by that entry.
    const adminReader = accessOf({ ...admin, email: 'reader@squer.io' }, artifact());
    for (const wanted of LEVELS) expect(mayAddMember(adminReader, wanted)).toBe(true);
  });

  it('lets members give at most their own level, and only from "share" upwards', () => {
    const allowed: Record<MemberLevel, MemberLevel[]> = { read: [], share: ['read', 'share'], edit: ['read', 'share', 'edit'] };
    for (const own of LEVELS) {
      for (const wanted of LEVELS) {
        expect(mayAddMember(accessFor(own), wanted), `${own} gives ${wanted}`).toBe(allowed[own].includes(wanted));
      }
    }
  });

  it('refuses whoever is no member or has no share right', () => {
    expect(mayAddMember(row(true, false, false, true, false, false, null), 'read')).toBe(false);
    expect(mayAddMember(row(true, false, false, true, false, false, 'read'), 'read')).toBe(false);
    expect(mayAddMember(row(true, false, false, false, false, false, 'edit'), 'read')).toBe(false);
    expect(mayAddMember(NONE, 'read')).toBe(false);
  });
});

describe('members written before the three levels', () => {
  const base = { email: 'x@squer.io', addedAt: '2026-12-01T00:00:00Z', addedBy: 'owner@squer.io' };
  const cases: [string, object, MemberLevel | undefined][] = [
    ['read without share', { ...base, access: 'read', canShare: false }, 'read'],
    ['read without the canShare field', { ...base, access: 'read' }, 'read'],
    ['read + share', { ...base, access: 'read', canShare: true }, 'share'],
    ['edit without share', { ...base, access: 'edit', canShare: false }, 'edit'],
    ['edit + share', { ...base, access: 'edit', canShare: true }, 'edit'],
    ['current format wins over old fields', { ...base, level: 'read', access: 'edit', canShare: true }, 'read'],
    ['current format share', { ...base, level: 'share' }, 'share'],
    ['unknown level', { ...base, level: 'owner', access: 'edit' }, undefined],
    ['unknown access', { ...base, access: 'admin', canShare: true }, undefined],
    ['no rights at all', base, undefined],
  ];
  for (const [name, record, level] of cases) {
    it(name, () => expect(memberFromRecord(record)).toEqual(level === undefined ? undefined : { ...base, level }));
  }

  it('drops unusable entries and returns only the current format', () => {
    expect(membersFromRecords('x')).toEqual([]);
    expect(membersFromRecords([null, 'x', { access: 'edit' }, { ...base, access: 'read', canShare: true }])).toEqual([{ ...base, level: 'share' }]);
  });

  it('is applied by the memory store on read and write', async () => {
    const store = new MemoryStore();
    const old = [{ ...base, access: 'read', canShare: true }, { ...base, email: 'y@squer.io', access: 'edit', canShare: false }];
    await store.putArtifact({ ...artifact(), members: old as unknown as ArtifactMember[] });
    const expected = [{ ...base, level: 'share' }, { ...base, email: 'y@squer.io', level: 'edit' }];
    expect((await store.getArtifact('a'))?.members).toEqual(expected);
    expect((await store.listArtifacts())[0]?.members).toEqual(expected);
    expect(accessOf(aad('x@squer.io', ['employee']), (await store.listArtifacts())[0] ?? artifact()).share).toBe(true);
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
