import { app, type HttpRequest } from '@azure/functions';
import { artifactRef, earlierFileRef } from '../contracts/schemas.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, withRole } from '../platform/http.js';
import * as fileHistory from '../services/fileHistory.js';

/** Ids from the path; anything that is not an id answers like an unknown artifact. */
function artifactOf(request: HttpRequest): string {
  const parsed = artifactRef.safeParse(request.params);
  if (!parsed.success) throw new ShareError('not_found', 'artifact not found');
  return parsed.data.artifactId;
}

function earlierFileOf(request: HttpRequest): { artifactId: string; earlierFileId: string } {
  const parsed = earlierFileRef.safeParse(request.params);
  if (!parsed.success) throw new ShareError('not_found', 'earlier file not found');
  return parsed.data;
}

/** The earlier files of all variants of an artifact (S-73); needs "edit". */
app.http('adminFileHistory', {
  methods: ['GET'],
  route: 'manage/artifacts/{artifactId}/file-history',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) =>
    json(200, { items: await fileHistory.listEarlierFiles(deps(), principal, artifactOf(request)) })),
});

/** Makes an earlier file the current one of its variant again. */
app.http('adminFileHistoryRestore', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/file-history/{earlierFileId}/restore',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const { artifactId, earlierFileId } = earlierFileOf(request);
    return json(200, await fileHistory.restoreEarlierFile(deps(), principal, artifactId, earlierFileId));
  }),
});

/** One-time ticket to look at an earlier file in the frame of the portal (S-74). */
app.http('adminFileHistoryPreview', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/file-history/{earlierFileId}/preview',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const { artifactId, earlierFileId } = earlierFileOf(request);
    return json(200, await fileHistory.previewEarlierFile(deps(), principal, artifactId, earlierFileId));
  }),
});
