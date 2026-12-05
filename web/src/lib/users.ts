import type { Access, ArtifactMember, ExternalAccess, MemberLevel, UserPerson } from './types.js';

/** The three choices of the status filter; "expiring" people are active. The API filters (usersPage). */
export type StatusFilter = 'active' | 'expired' | 'revoked';

export function userKey(person: Pick<UserPerson, 'kind' | 'email'>): string {
  return `${person.kind}:${person.email}`;
}

/** Domain of an address; shown as the "company" of an external person. */
export function domainOf(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1);
}

/** The part before the @, for narrow columns; the full address stays in the tooltip. */
export function shortName(email: string): string {
  const at = email.lastIndexOf('@');
  return at >= 0 ? email.slice(0, at) : email;
}

/** Two letters for the circle: first letters of the first two name parts, else the first two letters. */
export function initials(email: string): string {
  const parts = shortName(email).split(/[._\-+]+/).filter((part) => part !== '');
  const [first = '', second = ''] = parts;
  const letters = second ? `${first.charAt(0)}${second.charAt(0)}` : first.slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** Grants the signed-in person may revoke: not revoked yet, on an artifact they may share. */
export function revocable(person: UserPerson): ExternalAccess[] {
  return person.grants.filter((item) => item.canShare && item.status !== 'revoked');
}

/** Active grants the signed-in person may change; the target of "change expiry for all" and "invite again". */
export function changeable(person: UserPerson): ExternalAccess[] {
  return person.grants.filter((item) => item.canShare && item.status === 'active');
}

/** Grants that end soon and that the signed-in person may extend. */
export function extendable(person: UserPerson): ExternalAccess[] {
  return changeable(person).filter((item) => item.expiresSoon);
}

/** Memberships the signed-in person may end. */
export function removable(person: UserPerson) {
  return person.memberships.filter((item) => item.canManage && !item.deleted);
}

const RANK: Record<MemberLevel, number> = { read: 1, share: 2, edit: 3 };

interface Sharable {
  ownerEmail: string;
  /** Null: private space, where the owner has every right already. */
  workspaceId: string | null;
  members: readonly ArtifactMember[];
  access: Access;
}

/**
 * Whether the signed-in person may add this address to the artifact with this level; mirrors
 * mayAddMember and addMember of the API, which decide. Owner, admins and members of the workspace
 * with "edit" give any level and may change an existing member; everybody else gives at most the
 * own level and only to new people.
 */
export function mayAdd(artifact: Sharable, me: string, target: string, level: MemberLevel): boolean {
  if (artifact.workspaceId === null && target === artifact.ownerEmail) return false;
  if (artifact.access.manageMembers) return true;
  // The own level comes from the artifact or from its workspace (access.level), whichever is higher.
  const own = artifact.access.level ?? artifact.members.find((member) => member.email === me)?.level;
  if (!artifact.access.share || !own || RANK[own] < RANK.share) return false;
  if (artifact.members.some((member) => member.email === target)) return false;
  return RANK[level] <= RANK[own];
}
