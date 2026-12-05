import { memberOf, mayAddMember } from '../domain/access.js';
import { ShareError } from '../domain/errors.js';
import type { Artifact, ArtifactMember, MemberLevel, Principal } from '../domain/types.js';
import { checkedEmail, requireAccess, requireInternalAddress, type AdminDeps } from './admin.js';
import { recordActivity } from './activityLog.js';

/**
 * Internal sharing. Only SQUER addresses become members (S-84, domain/addresses.ts); externals are
 * invited with a grant (grantAccess). A member gets access only when signing in through the SQUER
 * tenant with exactly this address (domain/access.ts). Entries from before the rule can still be
 * changed and removed, so they can be cleaned up.
 */
export interface MemberInput {
  email: string;
  level: MemberLevel;
}

async function save(deps: AdminDeps, principal: Principal, artifact: Artifact, members: ArtifactMember[]): Promise<Artifact> {
  const updated: Artifact = { ...artifact, members, updatedAt: deps.clock.now().toISOString(), updatedBy: principal.email };
  await deps.store.putArtifact(updated);
  return updated;
}

/**
 * Owner and admins add anyone with any level, in a workspace its members with "edit" too. Everybody
 * else with "share" or "edit" adds new members with at most the own level (on the artifact or in
 * the workspace); changing someone who is already a member stays with those who manage members.
 */
export async function addMember(deps: AdminDeps, principal: Principal, artifactId: string, input: MemberInput): Promise<Artifact> {
  const { artifact, access } = await requireAccess(deps.store, principal, artifactId, 'share');
  const email = checkedEmail(input.email);
  if (artifact.workspaceId === null && email === artifact.ownerEmail) {
    throw new ShareError('invalid', 'the owner has every right already', 'owner_has_access');
  }
  if (!mayAddMember(access, input.level)) {
    throw new ShareError('forbidden', 'members share with at most their own level');
  }
  const existing = memberOf(artifact, email);
  if (existing && !access.manageMembers) throw new ShareError('forbidden', 'only owner and admins change members');
  // Somebody who is a member already only gets another level; the rule is for new entries.
  if (!existing) requireInternalAddress(deps, email);
  if (existing?.level === input.level) return artifact;
  const member: ArtifactMember = {
    email,
    level: input.level,
    addedAt: existing?.addedAt ?? deps.clock.now().toISOString(),
    addedBy: existing?.addedBy ?? principal.email,
  };
  const updated = await save(deps, principal, artifact, [...artifact.members.filter((item) => item.email !== email), member]);
  if (!existing) await recordActivity(deps, principal, 'member_added', updated, { email, to: member.level });
  else await recordActivity(deps, principal, 'member_level_changed', updated, { email, from: existing.level, to: member.level });
  return updated;
}

export async function changeMember(
  deps: AdminDeps, principal: Principal, artifactId: string, input: MemberInput,
): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  const email = checkedEmail(input.email);
  const existing = memberOf(artifact, email);
  if (!existing) throw new ShareError('not_found', 'member not found');
  if (existing.level === input.level) return artifact;
  const changed: ArtifactMember = { ...existing, level: input.level };
  const updated = await save(deps, principal, artifact, artifact.members.map((item) => (item.email === email ? changed : item)));
  await recordActivity(deps, principal, 'member_level_changed', updated, { email, from: existing.level, to: changed.level });
  return updated;
}

export async function removeMember(deps: AdminDeps, principal: Principal, artifactId: string, email: string): Promise<Artifact> {
  const { artifact } = await requireAccess(deps.store, principal, artifactId, 'manageMembers');
  const wanted = checkedEmail(email);
  const existing = memberOf(artifact, wanted);
  if (!existing) throw new ShareError('not_found', 'member not found');
  const updated = await save(deps, principal, artifact, artifact.members.filter((item) => item.email !== wanted));
  await recordActivity(deps, principal, 'member_removed', updated, { email: wanted, from: existing.level });
  return updated;
}
