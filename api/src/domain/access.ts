import type { Artifact, ArtifactMember, MemberLevel, Principal, Workspace } from './types.js';

/** What one internal person may do with one artifact. Every service and MCP tool checks through this. */
export interface Access {
  /** See details, versions, grants and preview; without it the API answers not_found. */
  view: boolean;
  /** Change texts and files, deactivate. */
  edit: boolean;
  /** Move to the trash and restore from it. */
  delete: boolean;
  /** Share internally (at most with the own level) and with externals; change and revoke grants. */
  share: boolean;
  /** Change the rights of members and remove them. */
  manageMembers: boolean;
  /** Owner of an artifact in a private space; never true inside a workspace. */
  owner: boolean;
  /** The level the rights come from; owner and admins have "edit". Null without any right. */
  level: MemberLevel | null;
}

const NONE: Access = { view: false, edit: false, delete: false, share: false, manageMembers: false, owner: false, level: null };
const ALL: Access = { view: true, edit: true, delete: true, share: true, manageMembers: true, owner: false, level: 'edit' };

export const RANK: Record<MemberLevel, number> = { read: 1, share: 2, edit: 3 };

/** A SQUER-tenant sign-in with the app role Share.Admin. */
export function isAdmin(principal: Principal): boolean {
  return principal.provider === 'aad' && principal.roles.includes('share_admin');
}

/** Any SQUER-tenant sign-in with an internal role; externals never are. */
export function isInternal(principal: Principal): boolean {
  return principal.provider === 'aad' && (principal.roles.includes('share_admin') || principal.roles.includes('employee'));
}

export function memberOf(artifact: Artifact, email: string): ArtifactMember | undefined {
  return artifact.members.find((member) => member.email === email);
}

/**
 * Level of a principal in a workspace: admins "edit", members their level, everybody else and every
 * external null. The level in the workspace is the level on everything that lies in it (S-40).
 */
export function workspaceLevel(principal: Principal, workspace: Workspace | undefined): MemberLevel | null {
  if (!workspace || !isInternal(principal)) return null;
  if (isAdmin(principal)) return 'edit';
  return workspace.members.find((member) => member.email === principal.email)?.level ?? null;
}

function higher(a: MemberLevel | null, b: MemberLevel | null): MemberLevel | null {
  if (a === null) return b;
  if (b === null) return a;
  return RANK[a] >= RANK[b] ? a : b;
}

function byLevel(level: MemberLevel | null): Access {
  if (level === null) return NONE;
  const edit = level === 'edit';
  return { view: true, edit, delete: edit, share: edit || level === 'share', manageMembers: false, owner: false, level };
}

function liveAccess(principal: Principal, artifact: Artifact, workspace: Workspace | undefined): Access {
  if (isAdmin(principal)) return { ...ALL, owner: artifact.workspaceId === null && artifact.ownerEmail === principal.email };
  const single = memberOf(artifact, principal.email)?.level ?? null;
  if (artifact.workspaceId === null) {
    return artifact.ownerEmail === principal.email ? { ...ALL, owner: true } : byLevel(single);
  }
  // In a workspace there is no owner. A workspace that was not passed or is another one gives nothing.
  const shared = workspace?.id === artifact.workspaceId ? workspaceLevel(principal, workspace) : null;
  if (shared === 'edit') return ALL;
  return byLevel(higher(shared, single));
}

/**
 * Rights of a principal on an artifact. Externals never have any, also not through a workspace.
 * Admins have every right. In a private space (workspaceId null) the owner has every right and
 * members have theirs by level (read: view; share: view and share; edit: view, share, change and
 * delete). In a workspace the level in the workspace counts, and "edit" there is every right; a
 * single member entry on the artifact counts in addition, the higher level wins. The caller passes
 * the workspace the artifact lies in; without it only admins and single members get rights.
 * An artifact in the trash is visible only to those who may delete, and the only thing they can do
 * there is restore it (delete stays true).
 */
export function accessOf(principal: Principal, artifact: Artifact, workspace?: Workspace): Access {
  if (!isInternal(principal)) return NONE;
  const live = liveAccess(principal, artifact, workspace);
  if (artifact.deletedAt === null) return live;
  return { ...NONE, view: live.delete, delete: live.delete, owner: live.owner };
}

/**
 * Whether someone with these rights may add a member with the wanted level. Owner, admins and
 * members of the workspace with "edit" may give anything; everybody else with at least "share"
 * gives at most the own level.
 */
export function mayAddMember(access: Access, wanted: MemberLevel): boolean {
  if (access.manageMembers) return true;
  if (!access.share || access.level === null || RANK[access.level] < RANK.share) return false;
  return RANK[wanted] <= RANK[access.level];
}
