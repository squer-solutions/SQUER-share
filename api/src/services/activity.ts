import { workspaceLevel } from '../domain/access.js';
import { ACTIVITY_PAGE_DEFAULT, clampLimit, type ActivityPage } from '../domain/activity.js';
import { ShareError } from '../domain/errors.js';
import type { ShareStore } from '../domain/ports.js';
import type { Principal } from '../domain/types.js';
import { requireAccess } from './admin.js';

/**
 * Reading side of the activity log (S-70). Who may read it is decided like for the views of an
 * artifact: the right "view" from accessOf, which externals never have. Writing is in
 * services/activityLog.ts.
 */
export interface ActivityQuery {
  limit?: number | undefined;
  after?: string | undefined;
}

function pageRequest(query: ActivityQuery) {
  return { limit: clampLimit(query.limit ?? ACTIVITY_PAGE_DEFAULT), after: query.after };
}

/**
 * Activity of one artifact, newest first. Needs the right "view" (domain/access.ts); without it the
 * answer is not_found, as for an unknown id. In the trash that is whoever may restore it.
 */
export async function artifactActivity(
  deps: { store: ShareStore }, principal: Principal, artifactId: string, query: ActivityQuery = {},
): Promise<ActivityPage> {
  await requireAccess(deps.store, principal, artifactId, 'view');
  return deps.store.listActivity({ type: 'artifact', id: artifactId }, pageRequest(query));
}

/**
 * Activity of one workspace itself (name, members, folders), newest first. For its members and
 * admins; unknown and foreign workspaces answer not_found alike. What happens to an artifact in
 * the workspace is in the log of that artifact.
 */
export async function workspaceActivity(
  deps: { store: ShareStore }, principal: Principal, workspaceId: string, query: ActivityQuery = {},
): Promise<ActivityPage> {
  const workspace = await deps.store.getWorkspace(workspaceId);
  if (!workspace || workspaceLevel(principal, workspace) === null) throw new ShareError('not_found', 'workspace not found');
  return deps.store.listActivity({ type: 'workspace', id: workspaceId }, pageRequest(query));
}
