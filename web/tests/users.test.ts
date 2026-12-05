import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { draftMemberMailMany } from '../src/lib/invitation.js';
import { returnPath } from '../src/lib/login.js';
import { movedPath, parseRoute, usersPath } from '../src/lib/routes.js';
import type { Access, ArtifactMember, ExternalAccess, InternalAccess, PersonStatus, UserPerson } from '../src/lib/types.js';
import {
  changeable, countUsers, domainOf, extendable, filterUsers, initials, mayAdd, removable, revocable, shortName, userKey,
} from '../src/lib/users.js';

const REF = { artifactId: 'a', artifactTitle: 'Pitch', artifactTitleEn: '', archived: false, deleted: false, ownerEmail: 'ben@squer.io', canShare: true, place: null };

function grant(over: Partial<ExternalAccess> = {}): ExternalAccess {
  return {
    ...REF, grantId: 'g', status: 'active', expiresAt: null, expiresSoon: false, grantedBy: 'ben@squer.io',
    grantedAt: '2026-11-01T00:00:00.000Z', views: 0, lastViewAt: null, lastInvitationAt: null, ...over,
  };
}

function membership(over: Partial<InternalAccess> = {}): InternalAccess {
  return { ...REF, role: 'read', addedBy: 'ben@squer.io', addedAt: '2026-11-01T00:00:00.000Z', canManage: true, viaWorkspace: null, ...over };
}

function external(email: string, status: PersonStatus, grants: ExternalAccess[] = [grant()]): UserPerson {
  return { kind: 'external', email, artifactCount: 1, sharedBy: [], lastViewAt: null, status, expiresSoonAt: null, grants, memberships: [] };
}

function internal(email: string, memberships: InternalAccess[] = [membership()]): UserPerson {
  return { kind: 'internal', email, artifactCount: 1, sharedBy: [], lastViewAt: null, status: 'active', expiresSoonAt: null, grants: [], memberships };
}

describe('user list: routes', () => {
  it('leads the former pages to the user list with the matching filter', () => {
    expect(movedPath('/admin/externe')).toBe('/admin/benutzer/extern');
    expect(movedPath('/admin/interne/')).toBe('/admin/benutzer/intern');
    expect(movedPath('/admin/benutzer')).toBeUndefined();
    expect(movedPath('/admin')).toBeUndefined();
    expect(movedPath('constructor')).toBeUndefined();
    // Until the redirect ran, the old path already shows the right list; sign-in may return to it.
    expect(parseRoute('/admin/externe')).toEqual({ page: 'users', kind: 'external' });
    expect(parseRoute('/admin/interne')).toEqual({ page: 'users', kind: 'internal' });
    expect(returnPath('/admin/externe')).toBe('/admin/externe');
  });

  it('builds one path per filter that the router reads back', () => {
    expect(usersPath()).toBe('/admin/benutzer');
    for (const kind of ['all', 'external', 'internal'] as const) {
      expect(parseRoute(usersPath(kind))).toEqual({ page: 'users', kind });
    }
  });
});

describe('user list: filters', () => {
  const people = [
    external('maria.huber@raiffeisen.example', 'active'),
    external('einkauf@erste.example', 'expiring'),
    external('alt@erste.example', 'expired', [grant({ status: 'expired', artifactTitle: 'Angebot' })]),
    external('weg@beispiel.example', 'revoked', [grant({ status: 'revoked' })]),
    internal('anna.kollegin@squer.io'),
    // The same address can be a member and, through an invitation, an external person.
    external('anna.kollegin@squer.io', 'active'),
  ];
  const emails = (query: Partial<Parameters<typeof filterUsers>[1]>) =>
    filterUsers(people, { kind: 'all', search: '', status: null, ...query }).map((person) => person.email);

  it('counts all, external and internal people', () => {
    expect(countUsers(people)).toEqual({ all: 6, external: 5, internal: 1 });
    expect(countUsers([])).toEqual({ all: 0, external: 0, internal: 0 });
    expect(new Set(people.map(userKey)).size).toBe(people.length);
  });

  it('narrows by kind', () => {
    expect(emails({ kind: 'internal' })).toEqual(['anna.kollegin@squer.io']);
    expect(emails({ kind: 'external' })).toHaveLength(5);
    expect(emails({})).toHaveLength(6);
  });

  it('searches name, address, domain and artifact title, ignoring case and blanks', () => {
    expect(emails({ search: ' Huber ' })).toEqual(['maria.huber@raiffeisen.example']);
    expect(emails({ search: 'erste.example' })).toEqual(['einkauf@erste.example', 'alt@erste.example']);
    expect(emails({ search: 'angebot' })).toEqual(['alt@erste.example']);
    expect(emails({ search: 'gibt es nicht' })).toEqual([]);
  });

  it('filters by status; people whose access ends soon are active', () => {
    expect(emails({ status: 'active', kind: 'external' })).toEqual(['maria.huber@raiffeisen.example', 'einkauf@erste.example', 'anna.kollegin@squer.io']);
    expect(emails({ status: 'expired' })).toEqual(['alt@erste.example']);
    expect(emails({ status: 'revoked' })).toEqual(['weg@beispiel.example']);
    expect(emails({ status: 'active', kind: 'internal' })).toEqual(['anna.kollegin@squer.io']);
    expect(emails({ status: 'expired', kind: 'internal' })).toEqual([]);
    expect(emails({ status: 'active', search: 'erste' })).toEqual(['einkauf@erste.example']);
  });

  it('shows the person in a short form', () => {
    expect(domainOf('maria.huber@raiffeisen.example')).toBe('raiffeisen.example');
    expect(shortName('maria.huber@raiffeisen.example')).toBe('maria.huber');
    expect(initials('maria.huber@raiffeisen.example')).toBe('MH');
    expect(initials('einkauf@erste.example')).toBe('EI');
    expect(initials('a@b.example')).toBe('A');
    expect(initials('@b.example')).toBe('?');
  });
});

describe('user list: what the menu may offer', () => {
  it('offers bulk actions only for grants of artifacts the person may share', () => {
    const person = external('kunde@example.com', 'expiring', [
      grant({ grantId: 'soon', expiresSoon: true }),
      grant({ grantId: 'later' }),
      grant({ grantId: 'expired', status: 'expired' }),
      grant({ grantId: 'revoked', status: 'revoked' }),
      grant({ grantId: 'foreign-soon', expiresSoon: true, canShare: false }),
    ]);
    const ids = (items: ExternalAccess[]) => items.map((item) => item.grantId);
    expect(ids(revocable(person))).toEqual(['soon', 'later', 'expired']);
    expect(ids(changeable(person))).toEqual(['soon', 'later']);
    expect(ids(extendable(person))).toEqual(['soon']);
    expect(revocable(external('x@example.com', 'active', [grant({ canShare: false })]))).toEqual([]);
  });

  it('offers removing a member only where the person manages members', () => {
    const person = internal('eva@squer.io', [
      membership({ artifactId: 'managed' }), membership({ artifactId: 'read-only', canManage: false }),
      membership({ artifactId: 'owned', role: 'owner', canManage: false }), membership({ artifactId: 'trash', deleted: true }),
    ]);
    expect(removable(person).map((item) => item.artifactId)).toEqual(['managed']);
  });

  it('offers artifacts for a colleague like the API allows adding members', () => {
    const none: Access = { view: true, edit: false, delete: false, share: false, manageMembers: false, owner: false, level: 'read' };
    const member = (email: string, level: ArtifactMember['level']): ArtifactMember => ({ email, level, addedAt: '', addedBy: '' });
    const owned = { ownerEmail: 'eva@squer.io', workspaceId: null, members: [member('ben@squer.io', 'read')], access: { ...none, share: true, edit: true, manageMembers: true, owner: true, level: 'edit' as const } };
    expect(mayAdd(owned, 'eva@squer.io', 'neu@squer.io', 'edit')).toBe(true);
    expect(mayAdd(owned, 'eva@squer.io', 'ben@squer.io', 'share')).toBe(true);
    expect(mayAdd(owned, 'eva@squer.io', 'eva@squer.io', 'read')).toBe(false);
    const sharing = { ownerEmail: 'ben@squer.io', workspaceId: null, members: [member('eva@squer.io', 'share'), member('olaf@squer.io', 'read')], access: { ...none, share: true, level: 'share' as const } };
    expect(mayAdd(sharing, 'eva@squer.io', 'neu@squer.io', 'read')).toBe(true);
    expect(mayAdd(sharing, 'eva@squer.io', 'neu@squer.io', 'share')).toBe(true);
    expect(mayAdd(sharing, 'eva@squer.io', 'neu@squer.io', 'edit')).toBe(false);
    expect(mayAdd(sharing, 'eva@squer.io', 'olaf@squer.io', 'read')).toBe(false);
    expect(mayAdd(sharing, 'eva@squer.io', 'ben@squer.io', 'read')).toBe(false);
    const reading = { ownerEmail: 'ben@squer.io', workspaceId: null, members: [member('eva@squer.io', 'read')], access: none };
    expect(mayAdd(reading, 'eva@squer.io', 'neu@squer.io', 'read')).toBe(false);
  });

  it('takes the own level from the workspace when the artifact lies in one', () => {
    const none: Access = { view: true, edit: false, delete: false, share: false, manageMembers: false, owner: false, level: 'read' };
    const member = (email: string, level: ArtifactMember['level']): ArtifactMember => ({ email, level, addedAt: '', addedBy: '' });
    // eva has "share" in the workspace and no entry on the artifact; ben brought the artifact in.
    const inSpace = { ownerEmail: 'ben@squer.io', workspaceId: 'w', members: [member('olaf@squer.io', 'read')], access: { ...none, share: true, level: 'share' as const } };
    expect(mayAdd(inSpace, 'eva@squer.io', 'neu@squer.io', 'share')).toBe(true);
    expect(mayAdd(inSpace, 'eva@squer.io', 'neu@squer.io', 'edit')).toBe(false);
    expect(mayAdd(inSpace, 'eva@squer.io', 'olaf@squer.io', 'read')).toBe(false);
    // In a workspace nobody is owner, so the address in ownerEmail may get an entry.
    expect(mayAdd(inSpace, 'eva@squer.io', 'ben@squer.io', 'read')).toBe(true);
    const editor = { ...inSpace, access: { ...none, share: true, edit: true, manageMembers: true, level: 'edit' as const } };
    expect(mayAdd(editor, 'eva@squer.io', 'olaf@squer.io', 'edit')).toBe(true);
    expect(mayAdd({ ...inSpace, access: none }, 'eva@squer.io', 'neu@squer.io', 'read')).toBe(false);
  });

  it('never offers removing or changing access that comes from a workspace', () => {
    const person = internal('eva@squer.io', [
      membership({ artifactId: 'single' }),
      membership({ artifactId: 'space', canManage: false, viaWorkspace: { id: 'w', name: 'Kunde A' }, place: { workspaceId: 'w', workspaceName: 'Kunde A', folders: ['Pitch'] } }),
    ]);
    expect(removable(person).map((item) => item.artifactId)).toEqual(['single']);
  });
});

describe('user list: texts', () => {
  it('drafts one note for several artifacts and the usual one for a single artifact', () => {
    const items = [{ title: 'Pitch', link: 'https://portal.test/admin/a/1' }, { title: 'Angebot', link: 'https://portal.test/admin/a/2' }];
    const many = draftMemberMailMany({ language: 'de', items, rights: 'Lesen', sender: 'eva@squer.io' });
    expect(many.subject).toContain('2 Artefakte');
    expect(many.body).toContain('– Pitch:\n  https://portal.test/admin/a/1');
    expect(many.body).toContain('https://portal.test/admin/a/2');
    expect(many.body).toContain('(Lesen)');
    const one = draftMemberMailMany({ language: 'en', items: items.slice(0, 1), rights: 'Read', sender: 'eva@squer.io' });
    expect(one.subject).toContain('Pitch');
    expect(one.body).not.toContain('{');
  });

  it('has every text in both languages and none of the former pages', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
    for (const key of ['navExternals', 'navInternals', 'extTitle', 'intTitle']) expect(Object.keys(de)).not.toContain(key);
  });
});
