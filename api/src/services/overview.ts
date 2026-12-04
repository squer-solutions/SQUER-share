import { accessOf, type Access } from '../domain/access.js';
import { grantStatus, type GrantStatus } from '../domain/grants.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import type { Artifact, Grant, Invitation, MemberAccess, Principal, ViewEvent } from '../domain/types.js';

/**
 * Overviews for the administration: who outside can see what, and who inside shared what. Each
 * person sees only artifacts they may see (domain/access.ts); admins see all of them.
 */

export interface ExternalAccess {
  artifactId: string;
  artifactTitle: string;
  archived: boolean;
  /** In the trash: externals cannot open it, whatever the grant says. */
  deleted: boolean;
  /** The viewer may change and revoke this grant and share the artifact further. */
  canShare: boolean;
  grantId: string;
  status: GrantStatus;
  expiresAt: string | null;
  grantedBy: string;
  grantedAt: string;
  views: number;
  lastViewAt: string | null;
  lastInvitationAt: string | null;
}

export interface ExternalPerson {
  email: string;
  /** Artifacts this person can open right now. */
  activeCount: number;
  lastViewAt: string | null;
  access: ExternalAccess[];
}

export interface InternalActivity {
  artifactId: string;
  artifactTitle: string;
  archived: boolean;
  deleted: boolean;
  created: boolean;
  owner: boolean;
  /** Rights as an internal member; null when the person is no member. */
  memberAccess: MemberAccess | null;
  grantsGiven: number;
  activeGrantsGiven: number;
  invitationsSent: number;
}

export interface InternalPerson {
  email: string;
  artifactsCreated: number;
  activeGrantsGiven: number;
  invitationsSent: number;
  lastActivityAt: string | null;
  activities: InternalActivity[];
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

function byEmail<T extends { email: string }>(items: readonly T[]): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) result.set(item.email, [...(result.get(item.email) ?? []), item]);
  return result;
}

/** Every external address with each artifact it was ever granted, newest first. */
export async function externalOverview(store: ShareStore, clock: Clock, viewer: Principal): Promise<ExternalPerson[]> {
  const now = clock.now();
  const data = await snapshot(store, viewer);
  const people: ExternalPerson[] = [];
  for (const [email, grants] of byEmail(data.grants)) {
    const access = grants.map((grant): ExternalAccess => {
      const artifact = data.artifacts.get(grant.artifactId);
      const views = data.views.filter((view) => view.grantId === grant.id);
      const invitations = data.invitations.filter((item) => item.grantId === grant.id);
      return {
        artifactId: grant.artifactId,
        artifactTitle: artifact?.title ?? '',
        archived: artifact?.archivedAt != null,
        deleted: artifact?.deletedAt != null,
        canShare: data.access.get(grant.artifactId)?.share === true,
        grantId: grant.id,
        status: grantStatus(grant, now),
        expiresAt: grant.expiresAt,
        grantedBy: grant.createdBy,
        grantedAt: grant.createdAt,
        views: views.length,
        lastViewAt: latest(views.map((view) => view.at)),
        lastInvitationAt: latest(invitations.map((item) => item.sentAt)),
      };
    }).sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
    people.push({
      email,
      activeCount: access.filter((item) => item.status === 'active' && !item.archived && !item.deleted).length,
      lastViewAt: latest(access.flatMap((item) => (item.lastViewAt ? [item.lastViewAt] : []))),
      access,
    });
  }
  return people.sort((a, b) => b.activeCount - a.activeCount || a.email.localeCompare(b.email));
}

/** Every internal person who owns or created an artifact, is a member of one, shared one or sent an invitation. */
export async function internalOverview(store: ShareStore, clock: Clock, viewer: Principal): Promise<InternalPerson[]> {
  const now = clock.now();
  const data = await snapshot(store, viewer);
  const artifacts = [...data.artifacts.values()];
  const emails = new Set<string>([
    ...artifacts.map((item) => item.createdBy),
    ...artifacts.map((item) => item.ownerEmail),
    ...artifacts.flatMap((item) => item.members.map((member) => member.email)),
    ...data.grants.map((item) => item.createdBy),
    ...data.invitations.map((item) => item.sentBy),
  ]);
  const people: InternalPerson[] = [];
  for (const email of emails) {
    const ids = new Set<string>([
      ...artifacts.filter((item) => item.createdBy === email || item.ownerEmail === email
        || item.members.some((member) => member.email === email)).map((item) => item.id),
      ...data.grants.filter((item) => item.createdBy === email).map((item) => item.artifactId),
      ...data.invitations.filter((item) => item.sentBy === email).map((item) => item.artifactId),
    ]);
    const activities = [...ids].map((id): InternalActivity => {
      const artifact = data.artifacts.get(id);
      const given = data.grants.filter((grant) => grant.artifactId === id && grant.createdBy === email);
      return {
        artifactId: id,
        artifactTitle: artifact?.title ?? '',
        archived: artifact?.archivedAt != null,
        deleted: artifact?.deletedAt != null,
        created: artifact?.createdBy === email,
        owner: artifact?.ownerEmail === email,
        memberAccess: artifact?.members.find((member) => member.email === email)?.access ?? null,
        grantsGiven: given.length,
        activeGrantsGiven: given.filter((grant) => grantStatus(grant, now) === 'active').length,
        invitationsSent: data.invitations.filter((item) => item.artifactId === id && item.sentBy === email).length,
      };
    }).sort((a, b) => a.artifactTitle.localeCompare(b.artifactTitle));
    const timestamps = [
      ...artifacts.filter((item) => item.updatedBy === email).map((item) => item.updatedAt),
      ...artifacts.flatMap((item) => item.members.filter((member) => member.addedBy === email).map((member) => member.addedAt)),
      ...data.grants.filter((item) => item.createdBy === email).map((item) => item.createdAt),
      ...data.invitations.filter((item) => item.sentBy === email).map((item) => item.sentAt),
    ];
    people.push({
      email,
      artifactsCreated: activities.filter((item) => item.created).length,
      activeGrantsGiven: activities.reduce((sum, item) => sum + item.activeGrantsGiven, 0),
      invitationsSent: activities.reduce((sum, item) => sum + item.invitationsSent, 0),
      lastActivityAt: latest(timestamps),
      activities,
    });
  }
  return people.sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''));
}
