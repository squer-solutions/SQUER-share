import { isAdmin } from '../domain/access.js';
import { ShareError } from '../domain/errors.js';
import { isValidEmail, normalizeEmail } from '../domain/grants.js';
import type { Principal } from '../domain/types.js';
import { DEFAULT_INTERNAL_DOMAINS, isInternalAddress } from '../domain/workspaces.js';
import { recordActivity } from './activityLog.js';
import type { AdminDeps } from './admin.js';

/**
 * "Person löschen" on the page "Benutzer" (S-82): an admin removes an external person for good.
 * This is a manual action of an admin, not something the system does by itself.
 */
export interface PersonDeleted {
  /** Grants removed for good by this call, on all artifacts, also those in the trash. */
  removedGrants: number;
  /** Artifacts these grants belonged to. */
  artifacts: number;
  /**
   * The account in the External ID tenant: deleted now, not there (any more), or the directory
   * failed. After "failed" the access is gone all the same; the call can be repeated.
   */
  account: 'removed' | 'absent' | 'failed';
}

export interface PersonDeleteDeps extends AdminDeps {
  internalDomains?: readonly string[];
}

/**
 * Removes every grant of the address with its invitation records, then deletes the account of the
 * person in the External ID tenant. Admins only. The order matters: the grants go first, so the
 * access ends even when the directory cannot be reached; that failure is reported as
 * account "failed" instead of an error, and a second call finishes the job (idempotent: no grants
 * left, account absent). View records of the artifacts stay, so their view counts stay.
 * Internal addresses are refused: colleagues are not accounts of the External ID tenant.
 */
export async function deletePerson(deps: PersonDeleteDeps, principal: Principal, address: string): Promise<PersonDeleted> {
  if (!isAdmin(principal)) throw new ShareError('forbidden', 'only admins delete a person');
  const email = normalizeEmail(address);
  if (!isValidEmail(email)) throw new ShareError('invalid', 'invalid e-mail address');
  if (isInternalAddress(email, deps.internalDomains ?? DEFAULT_INTERNAL_DOMAINS)) {
    throw new ShareError('invalid', 'internal people cannot be deleted');
  }
  const grants = await deps.store.listGrantsByEmail(email);
  for (const grant of grants) {
    await deps.store.deleteInvitationsByGrant(grant.artifactId, grant.id);
    await deps.store.deleteGrant(grant.id);
  }
  const artifactIds = [...new Set(grants.map((grant) => grant.artifactId))];
  for (const id of artifactIds) {
    const artifact = await deps.store.getArtifact(id);
    await recordActivity(deps, principal, 'grant_removed', { id, workspaceId: artifact?.workspaceId ?? null }, { email });
  }
  const result = { removedGrants: grants.length, artifacts: artifactIds.length };
  try {
    return { ...result, account: await deps.directory.removeGuest(email) };
  } catch (error) {
    console.error('guest account not deleted', { reason: error instanceof Error ? error.name : 'unknown' });
    return { ...result, account: 'failed' };
  }
}
