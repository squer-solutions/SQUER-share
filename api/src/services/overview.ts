import { grantStatus, type GrantStatus } from '../domain/grants.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import type { Artifact, Grant, Invitation, ViewEvent } from '../domain/types.js';

/** Overviews for the administration: who outside can see what, and who inside shared what. */

export interface ExternalAccess {
  artifactId: string;
  artifactTitle: string;
  archived: boolean;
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
  created: boolean;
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
  grants: Grant[];
  views: ViewEvent[];
  invitations: Invitation[];
}

async function snapshot(store: ShareStore): Promise<Snapshot> {
  const [artifacts, grants, views, invitations] = await Promise.all([
    store.listArtifacts(), store.listAllGrants(), store.listAllViews(), store.listAllInvitations(),
  ]);
  return { artifacts: new Map(artifacts.map((item) => [item.id, item])), grants, views, invitations };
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
export async function externalOverview(store: ShareStore, clock: Clock): Promise<ExternalPerson[]> {
  const now = clock.now();
  const data = await snapshot(store);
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
      activeCount: access.filter((item) => item.status === 'active' && !item.archived).length,
      lastViewAt: latest(access.flatMap((item) => (item.lastViewAt ? [item.lastViewAt] : []))),
      access,
    });
  }
  return people.sort((a, b) => b.activeCount - a.activeCount || a.email.localeCompare(b.email));
}

/** Every internal person who created an artifact, shared one or sent an invitation. */
export async function internalOverview(store: ShareStore, clock: Clock): Promise<InternalPerson[]> {
  const now = clock.now();
  const data = await snapshot(store);
  const emails = new Set<string>([
    ...[...data.artifacts.values()].map((item) => item.createdBy),
    ...data.grants.map((item) => item.createdBy),
    ...data.invitations.map((item) => item.sentBy),
  ]);
  const people: InternalPerson[] = [];
  for (const email of emails) {
    const ids = new Set<string>([
      ...[...data.artifacts.values()].filter((item) => item.createdBy === email).map((item) => item.id),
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
        created: artifact?.createdBy === email,
        grantsGiven: given.length,
        activeGrantsGiven: given.filter((grant) => grantStatus(grant, now) === 'active').length,
        invitationsSent: data.invitations.filter((item) => item.artifactId === id && item.sentBy === email).length,
      };
    }).sort((a, b) => a.artifactTitle.localeCompare(b.artifactTitle));
    const timestamps = [
      ...[...data.artifacts.values()].filter((item) => item.updatedBy === email).map((item) => item.updatedAt),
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
