import { app, type HttpRequest } from '@azure/functions';
import { changeGrant, createArtifact, createGrant, id, updateArtifact, variant } from '../contracts/schemas.js';
import { MAX_FILE_BYTES } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { json, readJson, withRole } from '../platform/http.js';
import * as admin from '../services/admin.js';
import { externalOverview, internalOverview } from '../services/overview.js';

function variantParam(value: string | null | undefined) {
  const parsed = variant.safeParse(value);
  if (!parsed.success) throw new ShareError('invalid', 'unknown variant');
  return parsed.data;
}

function param(request: HttpRequest, name: string): string {
  const parsed = id.safeParse(request.params[name]);
  if (!parsed.success) throw new ShareError('not_found', `${name} not found`);
  return parsed.data;
}

app.http('adminArtifacts', {
  methods: ['GET', 'POST'],
  route: 'manage/artifacts',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    if (request.method === 'GET') return json(200, { items: await admin.listArtifacts(deps()) });
    const input = await readJson(request, createArtifact);
    return json(201, await admin.createArtifact(deps(), principal, input));
  }),
});

app.http('adminArtifact', {
  methods: ['GET', 'PATCH'],
  route: 'manage/artifacts/{artifactId}',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    if (request.method === 'GET') return json(200, await admin.artifactDetails(deps(), artifactId));
    const input = await readJson(request, updateArtifact);
    return json(200, await admin.updateArtifact(deps(), principal, artifactId, input));
  }),
});

app.http('adminUpload', {
  methods: ['PUT'],
  route: 'manage/artifacts/{artifactId}/file',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_FILE_BYTES) throw new ShareError('too_large', 'file too large');
    const key = variantParam(request.query.get('variant'));
    const fileName = request.query.get('name') ?? '';
    const body = new Uint8Array(await request.arrayBuffer());
    return json(200, await admin.uploadFile(deps(), principal, artifactId, key, fileName, body));
  }),
});

app.http('adminVariant', {
  methods: ['DELETE'],
  route: 'manage/artifacts/{artifactId}/variants/{variant}',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    return json(200, await admin.removeVariant(deps(), principal, artifactId, variantParam(request.params.variant)));
  }),
});

app.http('adminPreview', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/preview',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const key = variantParam(request.query.get('variant'));
    return json(200, { contentUrl: await admin.previewTicket(deps(), principal, artifactId, key) });
  }),
});

app.http('adminGrants', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/grants',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const input = await readJson(request, createGrant);
    return json(201, await admin.grantAccess(deps(), principal, artifactId, input));
  }),
});

app.http('adminGrant', {
  methods: ['PATCH', 'DELETE'],
  route: 'manage/artifacts/{artifactId}/grants/{grantId}',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const grantId = param(request, 'grantId');
    if (request.method === 'DELETE') return json(200, await admin.revokeGrant(deps(), principal, artifactId, grantId));
    const input = await readJson(request, changeGrant);
    return json(200, await admin.changeExpiry(deps(), artifactId, grantId, input.expiresAt));
  }),
});

app.http('adminInvitation', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/grants/{grantId}/invitations',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const grantId = param(request, 'grantId');
    return json(201, await admin.recordInvitation(deps(), principal, artifactId, grantId));
  }),
});

app.http('adminOverviewExternals', {
  methods: ['GET'],
  route: 'manage/overview/externals',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async () => {
    const { store, clock } = deps();
    return json(200, { items: await externalOverview(store, clock) });
  }),
});

app.http('adminOverviewInternals', {
  methods: ['GET'],
  route: 'manage/overview/internals',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async () => {
    const { store, clock } = deps();
    return json(200, { items: await internalOverview(store, clock) });
  }),
});
