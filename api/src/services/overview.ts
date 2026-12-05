import { RANK, workspaceLevel, type Access } from '../domain/access.js';
import { DEFAULT_INTERNAL_DOMAINS, isInternalAddress } from '../domain/addresses.js';
import { grantStatus, type GrantStatus } from '../domain/grants.js';
import { paginate, type Page, type PageRequest } from '../domain/paging.js';
import { expiresSoon, personState, type PersonStatus } from '../domain/people.js';
import type { Clock, ShareStore } from '../domain/ports.js';
import { matchesSearch, searchTerms } from '../domain/search.js';
import type { Artifact, Folder, Grant, Invitation, MemberLevel, Principal, ViewEvent, Workspace } from '../domain/types.js';
import { folderPath } from '../domain/workspaces.js';
import { artifactsWithAccess } from './admin.js';

/**
 * The page "Benutzer": every person with access to an artifact, externals (grants) and internal
 * people (owner, members, members of the workspace the artifact lies in) in one list. There is no
 * directory of all customers or colleagues: a person appears only through artifacts the viewer may
 * see (domain/access.ts, with the workspace of each artifact), and each person carries only those
 * artifacts. Admins see all of them.
 */

/** Where an artifact lies: the workspace and the folders from the top level down; null in a private space. */
export interface RefPlace {
  workspaceId: string;
  workspaceName: string;
  folders: string[];
}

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
  place: RefPlace | null;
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
  /**
   * The viewer may change the level of this member and remove them (owner, admins, members of the
   * workspace with "edit"). Never true for access through a workspace: that is managed in the workspace.
   */
  canManage: boolean;
  /**
   * Set when the access comes from the membership in the workspace the artifact lies in; the role
   * is the level there. Null for the owner and for a member entry on the artifact itself.
   */
  viaWorkspace: { id: string; name: string } | null;
}

export interface UserPerson {
  kind: 'external' | 'internal';
  email: string;
  /** Externals: artifacts they can open right now. Internal people: artifacts they own, are a member of or reach through a workspace. */
  artifactCount: number;
  /** Who shared with this person, without duplicates. */
  sharedBy: string[];
  /** Externals only; opening by internal people is not recorded. */
  lastViewAt: string | null;
  /** Internal people are always "active". */
  status: PersonStatus;
  expiresSoonAt: string | null;
  /**
   * An internal entry (member, owner, member of a workspace) whose address is no SQUER address
   * (S-84): from before the rule. Such a person has no access; the entry can be removed with the
   * usual actions. Always false for externals.
   */
  notInternal: boolean;
  grants: ExternalAccess[];
  memberships: InternalAccess[];
}

interface Snapshot {
  artifacts: Map<string, Artifact>;
  access: Map<string, Access>;
  workspaces: Map<string, Workspace>;
  /** Folders of the workspaces that hold visible artifacts, by workspace. */
  folders: Map<string, Folder[]>;
  /** Workspaces whose members the viewer may see: the own ones, for admins all (as in artifactDetails). */
  insider: Set<string>;
  grants: Grant[];
  views: ViewEvent[];
  invitations: Invitation[];
}

/** Everything the viewer may see; records of other artifacts are left out. */
async function snapshot(store: ShareStore, viewer: Principal): Promise<Snapshot> {
  const [all, grants, views, invitations] = await Promise.all([
    artifactsWithAccess(store, viewer), store.listAllGrants(), store.listAllViews(), store.listAllInvitations(),
  ]);
  const visible = all.filter(({ access }) => access.view);
  const artifacts = new Map(visible.map(({ artifact }) => [artifact.id, artifact]));
  const workspaces = new Map(visible.flatMap(({ workspace }) => (workspace ? [[workspace.id, workspace] as const] : [])));
  const folders = new Map<string, Folder[]>();
  for (const id of workspaces.keys()) folders.set(id, await store.listFolders(id));
  return {
    artifacts,
    access: new Map(visible.map(({ artifact, access }) => [artifact.id, access])),
    workspaces,
    folders,
    insider: new Set([...workspaces.values()].filter((item) => workspaceLevel(viewer, item) !== null).map((item) => item.id)),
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

function refOf(data: Snapshot, artifact: Artifact): ArtifactRef {
  const access = data.access.get(artifact.id);
  const workspace = artifact.workspaceId === null ? undefined : data.workspaces.get(artifact.workspaceId);
  return {
    artifactId: artifact.id,
    artifactTitle: artifact.title,
    artifactTitleEn: artifact.titleEn,
    archived: artifact.archivedAt !== null,
    deleted: artifact.deletedAt !== null,
    ownerEmail: artifact.ownerEmail,
    canShare: access?.share === true,
    place: workspace ? {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      folders: folderPath(data.folders.get(workspace.id) ?? [], artifact.folderId).map((folder) => folder.name),
    } : null,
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
        ...refOf(data, artifact),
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
      notInternal: false,
      grants: access,
      memberships: [],
    });
  }
  return people;
}

/**
 * Who has access to one artifact. In a private space: the owner and the members. In a workspace
 * there is no owner (S-40): the members of the workspace with their level there, and the members
 * of the artifact itself. Somebody who is both appears once, with the higher level; on a tie the
 * workspace counts. The members of a workspace are listed only for viewers who belong to it.
 */
function peopleOf(data: Snapshot, artifact: Artifact): (InternalAccess & { email: string })[] {
  const access = data.access.get(artifact.id);
  const ref = refOf(data, artifact);
  const canManage = access?.manageMembers === true;
  const workspace = artifact.workspaceId === null ? undefined : data.workspaces.get(artifact.workspaceId);
  const entries = new Map<string, InternalAccess & { email: string }>();
  if (workspace && data.insider.has(workspace.id)) {
    for (const member of workspace.members) {
      entries.set(member.email, {
        ...ref, email: member.email, role: member.level, addedBy: member.addedBy, addedAt: member.addedAt,
        canManage: false, viaWorkspace: { id: workspace.id, name: workspace.name },
      });
    }
  }
  if (artifact.workspaceId === null) {
    entries.set(artifact.ownerEmail, {
      ...ref, email: artifact.ownerEmail, role: 'owner', addedBy: null, addedAt: null, canManage: false, viaWorkspace: null,
    });
  }
  for (const member of artifact.members) {
    const known = entries.get(member.email);
    if (known && (known.role === 'owner' || RANK[known.role] >= RANK[member.level])) continue;
    entries.set(member.email, {
      ...ref, email: member.email, role: member.level, addedBy: member.addedBy, addedAt: member.addedAt, canManage, viaWorkspace: null,
    });
  }
  return [...entries.values()];
}

function internals(data: Snapshot, domains: readonly string[]): UserPerson[] {
  const entries = [...data.artifacts.values()].flatMap((artifact) => peopleOf(data, artifact));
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
      notInternal: !isInternalAddress(email, domains),
      grants: [],
      memberships,
    });
  }
  return people;
}

/** Externals and internal people with access to artifacts the viewer may see, sorted by address. */
export async function usersOverview(
  store: ShareStore, clock: Clock, viewer: Principal, internalDomains: readonly string[] = DEFAULT_INTERNAL_DOMAINS,
): Promise<UserPerson[]> {
  const data = await snapshot(store, viewer);
  return [...externals(data, clock.now()), ...internals(data, internalDomains)]
    .sort((a, b) => a.email.localeCompare(b.email) || a.kind.localeCompare(b.kind));
}

/** Which kind of people a list shows. */
export type UserKindFilter = 'all' | 'external' | 'internal';

/** The choices of the status filter; people whose access ends soon ("expiring") are active. */
export type UserStatusFilter = 'active' | 'expired' | 'revoked';

export interface UsersQuery extends PageRequest {
  /** Search text: every word must occur in the address or in a title (German, English) of one of the person's artifacts. */
  q?: string | undefined;
  kind?: UserKindFilter | undefined;
  status?: UserStatusFilter | undefined;
}

export interface UsersPage extends Page<UserPerson> {
  /** People that match the search text and the status, by kind; the numbers of the switch "Alle / Extern / Intern". */
  counts: Record<UserKindFilter, number>;
}

function statusMatches(status: PersonStatus, wanted: UserStatusFilter | undefined): boolean {
  if (wanted === undefined) return true;
  return wanted === 'active' ? status === 'active' || status === 'expiring' : status === wanted;
}

function personFields(person: UserPerson): string[] {
  return [person.email, ...[...person.grants, ...person.memberships].flatMap((item) => [item.artifactTitle, item.artifactTitleEn])];
}

/**
 * One page of the page "Benutzer", narrowed by search text, kind and status (S-81). The people are
 * built as in usersOverview, only from artifacts the viewer may see; search, filters, counts and
 * cursor work on that list, so they never contain or count anybody else. Sorted by address.
 */
export async function usersPage(
  store: ShareStore, clock: Clock, viewer: Principal, query: UsersQuery = {}, internalDomains: readonly string[] = DEFAULT_INTERNAL_DOMAINS,
): Promise<UsersPage> {
  const terms = searchTerms(query.q);
  const kind = query.kind ?? 'all';
  const matching = (await usersOverview(store, clock, viewer, internalDomains))
    .filter((person) => statusMatches(person.status, query.status) && matchesSearch(terms, personFields(person)));
  const external = matching.filter((person) => person.kind === 'external').length;
  const page = paginate(
    matching.filter((person) => kind === 'all' || person.kind === kind),
    (person) => ({ key: person.email, id: person.kind }), 'email', 'asc', query,
  );
  return { ...page, counts: { all: matching.length, external, internal: matching.length - external } };
}
