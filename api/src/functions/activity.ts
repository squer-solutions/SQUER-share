import { app, type HttpRequest } from '@azure/functions';
import { activityQuery, id } from '../contracts/schemas.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, withRole } from '../platform/http.js';
import { artifactActivity, workspaceActivity } from '../services/activity.js';

/**
 * Activity log (S-70), read only: who shared, changed, moved or deleted what. Internal people only;
 * the services check the right per artifact (accessOf) and per workspace. Externals never get here.
 */
function param(request: HttpRequest, name: string): string {
  const parsed = id.safeParse(request.params[name]);
  if (!parsed.success) throw new ShareError('not_found', `${name} not found`);
  return parsed.data;
}

/** ?limit=<1..200>&after=<next of the page before>; newest first. */
function query(request: HttpRequest) {
  const parsed = activityQuery.safeParse({
    limit: request.query.get('limit') ?? undefined,
    after: request.query.get('after') ?? undefined,
  });
  if (!parsed.success) throw new ShareError('invalid', 'unknown limit or continuation');
  return parsed.data;
}

app.http('manageArtifactActivity', {
  methods: ['GET'],
  route: 'manage/artifacts/{artifactId}/activity',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) =>
    json(200, await artifactActivity(deps(), principal, param(request, 'artifactId'), query(request)))),
});

app.http('manageWorkspaceActivity', {
  methods: ['GET'],
  route: 'manage/workspaces/{workspaceId}/activity',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) =>
    json(200, await workspaceActivity(deps(), principal, param(request, 'workspaceId'), query(request)))),
});
