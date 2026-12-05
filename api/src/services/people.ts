import { isInternal, memberOf } from '../domain/access.js';
import { ShareError } from '../domain/errors.js';
import { grantStatus } from '../domain/grants.js';
import { expiresSoon, extendedExpiry, type ExtendDays } from '../domain/people.js';
import type { Grant, Principal } from '../domain/types.js';
import { artifactsWithAccess, changeExpiry, checkedEmail, checkedExpiry, revokeGrant, type AdminDeps } from './admin.js';
import { removeMember } from './members.js';

/**
 * Actions of the page "Benutzer" on all artifacts of one person at once. Each one touches only what
 * the signed-in person may change on the single artifact (right "share" for grants; owner, admin or
 * "edit" in the workspace for members; the rights include the workspace the artifact lies in) and
 * goes through the same service functions as the single action. Memberships in a workspace are
 * never touched here; they are managed in the workspace. Everything else is
 * left as it is: `skipped` counts what the person may see but not change; what they may not see is
 * neither changed nor counted.
 * Nothing here adds anybody, so the rule for new entries (S-84, S-85) does not apply: a member
 * without a SQUER address and a grant of a SQUER address, both from before the rule, are removed,
 * revoked and ended like any other.
 */
export interface BulkResult {
  changed: number;
  skipped: number;
}

function addressOf(principal: Principal, value: string): string {
  if (!isInternal(principal)) throw new ShareError('forbidden', 'only internal people manage access');
  return checkedEmail(value);
}

interface Split {
  allowed: Grant[];
  skipped: number;
}

/** Grants of the address that pass the filter, split by the right to share their artifact. */
async function grantsOf(
  deps: AdminDeps, principal: Principal, email: string, wanted: (grant: Grant) => boolean,
): Promise<Split> {
  const grants = (await deps.store.listGrantsByEmail(email)).filter(wanted);
  const rights = new Map((await artifactsWithAccess(deps.store, principal)).map(({ artifact, access }) => [artifact.id, access]));
  const result: Split = { allowed: [], skipped: 0 };
  for (const grant of grants) {
    const access = rights.get(grant.artifactId);
    if (access?.share) result.allowed.push(grant);
    else if (access?.view) result.skipped += 1;
  }
  return result;
}

/** Revokes every grant of the address that is not revoked yet, on artifacts the person may share. */
export async function revokeAllGrants(deps: AdminDeps, principal: Principal, address: string): Promise<BulkResult> {
  const email = addressOf(principal, address);
  const { allowed, skipped } = await grantsOf(deps, principal, email, (grant) => grant.revokedAt === null);
  for (const grant of allowed) await revokeGrant(deps, principal, grant.artifactId, grant.id);
  return { changed: allowed.length, skipped };
}

/** Sets one end (or unlimited) for every active grant of the address on artifacts the person may share. */
export async function changeAllExpiries(
  deps: AdminDeps, principal: Principal, address: string, expiresAt: string | null,
): Promise<BulkResult> {
  const email = addressOf(principal, address);
  const now = deps.clock.now();
  checkedExpiry(expiresAt, now);
  const { allowed, skipped } = await grantsOf(deps, principal, email, (grant) => grantStatus(grant, now) === 'active');
  for (const grant of allowed) await changeExpiry(deps, principal, grant.artifactId, grant.id, expiresAt);
  return { changed: allowed.length, skipped };
}

/**
 * Extends the grants of the address that end soon (domain/people.ts) by 30 or 90 days, counted from
 * their current end. Unlimited, expired and revoked grants stay as they are.
 */
export async function extendExpiring(
  deps: AdminDeps, principal: Principal, address: string, days: ExtendDays,
): Promise<BulkResult> {
  const email = addressOf(principal, address);
  const now = deps.clock.now();
  const { allowed, skipped } = await grantsOf(deps, principal, email, (grant) => expiresSoon(grant, now));
  for (const grant of allowed) {
    await changeExpiry(deps, principal, grant.artifactId, grant.id, extendedExpiry(grant.expiresAt, days, now));
  }
  return { changed: allowed.length, skipped };
}

/**
 * Removes the address as a member from every artifact whose members the person may manage. Only
 * member entries on artifacts; a membership in a workspace stays.
 */
export async function removeFromAll(deps: AdminDeps, principal: Principal, address: string): Promise<BulkResult> {
  const email = addressOf(principal, address);
  const result: BulkResult = { changed: 0, skipped: 0 };
  for (const { artifact, access } of await artifactsWithAccess(deps.store, principal)) {
    if (artifact.deletedAt !== null || !memberOf(artifact, email)) continue;
    if (access.manageMembers) {
      await removeMember(deps, principal, artifact.id, email);
      result.changed += 1;
    } else if (access.view) {
      result.skipped += 1;
    }
  }
  return result;
}
