import { accessOf, type Access } from '../domain/access.js';
import { grantStatus, type GrantStatus } from '../domain/grants.js';
import { expiresSoon, personState, type PersonStatus } from '../domain/people.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import type { Artifact, Grant, Invitation, MemberLevel, Principal, ViewEvent } from '../domain/types.js';

/**
 * The page "Benutzer": every person with access to an artifact, externals (grants) and internal
 * people (owner, members) in one list. There is no directory of all customers or colleagues: a
 * person appears only through artifacts the viewer may see (domain/access.ts), and each person
 * carries only those artifacts. Admins see all of them.
 */

interface ArtifactRef {
  artifactId: string;
  artifactTitle: string;
  /** English title; empty when there is none. */
  artifactTitleEn: string;
  archived: boolean;
  /** In the trash: externals cannot open it, whatever the grant says. */
  deleted: boolean;
  ownerEmail: string;
  /** The viewer may share this artifact: change and revoke its grants, add members. */
  canShare: boolean;
}

export interface ExternalAccess extends ArtifactRef {
  grantId: string;
  status: GrantStatus;
  expiresAt: string | null;
  /** Active and ending within the next seven days (domain/people.ts). */
  expiresSoon: boolean;
  grantedBy: string;
  grantedAt: string;
  views: number;
  lastViewAt: string | null;
  lastInvitationAt: string | null;
}

export interface InternalAccess extends ArtifactRef {
  role: 'owner' | MemberLevel;
  /** Who added the member and when; null for the owner. */
  addedBy: string | null;
  addedAt: string | null;
  /** The viewer may change the level of this member and remove them (owner and admins). */
  canManage: boolean;
}

export interface UserPerson {
  kind: 'external' | 'internal';
  email: string;
  /** Externals: artifacts they can open right now. Internal people: artifacts they own or are a member of. */
  artifactCount: number;
  /** Who shared with this person, without duplicates. */
  sharedBy: string[];
  /** Externals only; opening by internal people is not recorded. */
  lastViewAt: string | null;
  /** Internal people are always "active". */
  status: PersonStatus;
  expiresSoonAt: string | null;
  grants: ExternalAccess[];
  memberships: InternalAccess[];
}

interface Snapshot {
  artifacts: Map<string, Artifact>;
  access: Map<string, Access>;
  grants: Grant[];
  views: ViewEvent[];
  invitations: Invitation[];
}

/** Everything the viewer may see; records of other artifacts are left out. */
async function snapshot(store: ShareStore, viewer: Principal): Promise<Snapshot> {
  const [all, grants, views, invitations] = await Promise.all([
    store.listArtifacts(), store.listAllGrants(), store.listAllViews(), store.listAllInvitations(),
  ]);
  const visible = all.map((item) => [item, accessOf(viewer, item)] as const).filter(([, access]) => access.view);
  const artifacts = new Map(visible.map(([item]) => [item.id, item]));
  return {
    artifacts,
    access: new Map(visible.map(([item, access]) => [item.id, access])),
    grants: grants.filter((item) => artifacts.has(item.artifactId)),
    views: views.filter((item) => artifacts.has(item.artifactId)),
    invitations: invitations.filter((item) => artifacts.has(item.artifactId)),
  };
}

function latest(values: readonly string[]): string | null {
  return values.reduce<string | null>((max, value) => (max === null || value > max ? value : max), null);
}

function grouped<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) result.set(key(item), [...(result.get(key(item)) ?? []), item]);
  return result;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value !== ''))].sort();
}

function refOf(artifact: Artifact, access: Access | undefined): ArtifactRef {
  return {
    artifactId: artifact.id,
    artifactTitle: artifact.title,
    artifactTitleEn: artifact.titleEn,
    archived: artifact.archivedAt !== null,
    deleted: artifact.deletedAt !== null,
    ownerEmail: artifact.ownerEmail,
    canShare: access?.share === true,
  };
}

function externals(data: Snapshot, now: Date): UserPerson[] {
  const people: UserPerson[] = [];
  for (const [email, grants] of grouped(data.grants, (grant) => grant.email)) {
    const access = grants.flatMap((grant): ExternalAccess[] => {
      const artifact = data.artifacts.get(grant.artifactId);
      if (!artifact) return [];
      const views = data.views.filter((view) => view.grantId === grant.id);
      const invitations = data.invitations.filter((item) => item.grantId === grant.id);
      return [{
        ...refOf(artifact, data.access.get(artifact.id)),
        grantId: grant.id,
        status: grantStatus(grant, now),
        expiresAt: grant.expiresAt,
        expiresSoon: expiresSoon(grant, now),
        grantedBy: grant.createdBy,
        grantedAt: grant.createdAt,
        views: views.length,
        lastViewAt: latest(views.map((view) => view.at)),
        lastInvitationAt: latest(invitations.map((item) => item.sentAt)),
      }];
    }).sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
    const open = access.filter((item) => item.status === 'active' && !item.archived && !item.deleted);
    const current = access.filter((item) => item.status !== 'revoked');
    people.push({
      kind: 'external',
      email,
      artifactCount: new Set(open.map((item) => item.artifactId)).size,
      sharedBy: unique((current.length > 0 ? current : access).map((item) => item.grantedBy)),
      lastViewAt: latest(access.flatMap((item) => (item.lastViewAt ? [item.lastViewAt] : []))),
      ...personState(grants, now),
      grants: access,
      memberships: [],
    });
  }
  return people;
}

function internals(data: Snapshot): UserPerson[] {
  const entries: (InternalAccess & { email: string })[] = [];
  for (const artifact of data.artifacts.values()) {
    const access = data.access.get(artifact.id);
    const ref = refOf(artifact, access);
    entries.push({ ...ref, email: artifact.ownerEmail, role: 'owner', addedBy: null, addedAt: null, canManage: false });
    for (const member of artifact.members) {
      if (member.email === artifact.ownerEmail) continue;
      entries.push({
        ...ref, email: member.email, role: member.level, addedBy: member.addedBy, addedAt: member.addedAt,
        canManage: access?.manageMembers === true,
      });
    }
  }
  const people: UserPerson[] = [];
  for (const [email, own] of grouped(entries, (entry) => entry.email)) {
    const memberships = own
      .map(({ email: _email, ...rest }): InternalAccess => rest)
      .sort((a, b) => a.artifactTitle.localeCompare(b.artifactTitle));
    people.push({
      kind: 'internal',
      email,
      artifactCount: memberships.length,
      sharedBy: unique(memberships.map((item) => item.addedBy ?? '')),
      lastViewAt: null,
      status: 'active',
      expiresSoonAt: null,
      grants: [],
      memberships,
    });
  }
  return people;
}

/** Externals and internal people with access to artifacts the viewer may see, sorted by address. */
export async function usersOverview(store: ShareStore, clock: Clock, viewer: Principal): Promise<UserPerson[]> {
  const data = await snapshot(store, viewer);
  return [...externals(data, clock.now()), ...internals(data)]
    .sort((a, b) => a.email.localeCompare(b.email) || a.kind.localeCompare(b.kind));
}
