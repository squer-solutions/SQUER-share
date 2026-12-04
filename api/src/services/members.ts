import { memberOf, mayAddMember } from '../domain/access.js';
import { ShareError } from '../domain/errors.js';
import { isValidEmail, normalizeEmail } from '../domain/grants.js';
import type { Artifact, ArtifactMember, MemberAccess, Principal } from '../domain/types.js';
import { requireAccess, type AdminDeps } from './admin.js';

/**
 * Internal sharing. Any valid address can be entered, but a member gets access only when signing
 * in through the SQUER tenant with exactly this address (domain/access.ts): an external with the
 * same address never does.
 */
export interface MemberInput {
  email: string;
  access: MemberAccess;
  canShare: boolean;
}

function checkedEmail(value: string): string {
  const email = normalizeEmail(value);
  if (!isValidEmail(email)) throw new ShareError('invalid', 'invalid e-mail address');
  return email;
}

async function save(deps: AdminDeps, principal: Principal, artifact: Artifact, members: ArtifactMember[]): Promise<Artifact> {
  const updated: Artifact = { ...artifact, members, updatedAt: deps.clock.now().toISOString(), updatedBy: principal.email };
  await deps.store.putArtifact(updated);
  return updated;
}

/**
 * Owner and admins add anyone with any rights. Members who may share add new members with at most
 * their own rights; changing someone who is already a member stays with owner and admins.
 */
export async function addMember(deps: AdminDeps, principal: Principal, artifactId: string, input: MemberInput): Promise<Artifact> {
  const { artifact, access } = await requireAccess(deps.store, principal, artifactId, 'share');
  const email = checkedEmail(input.email);
  if (email === artifact.ownerEmail) throw new ShareError('invalid', 'the owner has every right already');
  if (!mayAddMember(access, memberOf(artifact, principal.email), input)) {
    throw new ShareError('forbidden', 'members share with at most their own rights');
  }
  const existing = memberOf(artifact, email);
  if (existing && !access.manageMembers) throw new ShareError('forbidden', 'only owner and admins change members');
  const member: ArtifactMember = {
    email,
    access: input.access,
    canShare: input.canShare,
    addedAt: existing?.addedAt ?? deps.clock.now().toISOString(),
    addedBy: existing?.addedBy ?? principal.email,
  };
  return save(deps, principal, artifact, [...artifact.members.filter((item) => item.email !== email), member]);
}

export async function changeMember(
  deps: AdminDeps, principal: Principal, artifactId: string, input: MemberInput,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  const email = checkedEmail(input.email);
  const existing = memberOf(artifact, email);
  if (!existing) throw new ShareError('not_found', 'member not found');
  const changed: ArtifactMember = { ...existing, access: input.access, canShare: input.canShare };
  return save(deps, principal, artifact, artifact.members.map((item) => (item.email === email ? changed : item)));
}

export async function removeMember(deps: AdminDeps, principal: Principal, artifactId: string, email: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  const wanted = checkedEmail(email);
  if (!memberOf(artifact, wanted)) throw new ShareError('not_found', 'member not found');
  return save(deps, principal, artifact, artifact.members.filter((item) => item.email !== wanted));
}
