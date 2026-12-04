import type { Artifact, ArtifactMember, MemberLevel, Principal } from './types.js';

/** What one internal person may do with one artifact. Every service and MCP tool checks through this. */
export interface Access {
  /** See details, versions, grants and preview; without it the API answers not_found. */
  view: boolean;
  /** Change texts and files, archive. */
  edit: boolean;
  /** Move to the trash and restore from it. */
  delete: boolean;
  /** Share internally (at most with the own level) and with externals; change and revoke grants. */
  share: boolean;
  /** Change the rights of members and remove them. */
  manageMembers: boolean;
  owner: boolean;
}

const NONE: Access = { view: false, edit: false, delete: false, share: false, manageMembers: false, owner: false };
const ALL: Access = { view: true, edit: true, delete: true, share: true, manageMembers: true, owner: false };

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

function liveAccess(principal: Principal, artifact: Artifact): Access {
  const owner = artifact.ownerEmail === principal.email;
  if (isAdmin(principal) || owner) return { ...ALL, owner };
  const member = memberOf(artifact, principal.email);
  if (!member) return NONE;
  const edit = member.level === 'edit';
  return { view: true, edit, delete: edit, share: edit || member.level === 'share', manageMembers: false, owner: false };
}

/**
 * Rights of a principal on an artifact. Admins and the owner have every right; members by level
 * (read: view; share: view and share; edit: view, share, change and delete); everybody else none. An artifact in the trash is visible only to those who may delete, and the
 * only thing they can do there is restore it (delete stays true).
 */
export function accessOf(principal: Principal, artifact: Artifact): Access {
  if (!isInternal(principal)) return NONE;
  const live = liveAccess(principal, artifact);
  if (artifact.deletedAt === null) return live;
  return { ...NONE, view: live.delete, delete: live.delete, owner: live.owner };
}

const RANK: Record<MemberLevel, number> = { read: 1, share: 2, edit: 3 };

/**
 * Whether someone with these rights may add a member with the wanted level. Owner and admins may
 * give anything; members with at least "share" give at most their own level.
 */
export function mayAddMember(access: Access, own: ArtifactMember | undefined, wanted: MemberLevel): boolean {
  if (access.manageMembers) return true;
  if (!access.share || !own || RANK[own.level] < RANK.share) return false;
  return RANK[wanted] <= RANK[own.level];
}
