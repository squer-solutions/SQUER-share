import { app, type HttpRequest } from '@azure/functions';
import { changeGrant, changeOwner, createArtifact, createGrant, id, listFilter, member, openRequest, place, updateArtifact, variant } from '../contracts/schemas.js';
import { MAX_FILE_BYTES } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, readJson, withRole } from '../platform/http.js';
import * as admin from '../services/admin.js';
import * as members from '../services/members.js';
import { externalOverview, internalOverview } from '../services/overview.js';
import * as trash from '../services/trash.js';
import { openForInternal } from '../services/viewer.js';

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

/** ?workspace=<id>[&folder=<id>] lists one level of a workspace; otherwise ?filter=mine|shared|all. */
function listPlace(request: HttpRequest): admin.ListPlace {
  const workspace = request.query.get('workspace');
  if (workspace !== null) {
    const folder = request.query.get('folder');
    const parsed = place.safeParse({ workspaceId: workspace, folderId: folder });
    if (!parsed.success || !parsed.data.workspaceId) throw new ShareError('not_found', 'workspace not found');
    return { workspaceId: parsed.data.workspaceId, folderId: parsed.data.folderId ?? null };
  }
  const filter = listFilter.safeParse(request.query.get('filter') ?? undefined);
  if (!filter.success) throw new ShareError('invalid', 'unknown filter');
  return filter.data;
}

app.http('adminArtifacts', {
  methods: ['GET', 'POST'],
  route: 'manage/artifacts',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    if (request.method === 'GET') {
      return json(200, { items: await admin.listArtifacts(deps(), principal, listPlace(request)) });
    }
    const input = await readJson(request, createArtifact);
    return json(201, await admin.createArtifact(deps(), principal, input));
  }),
});

app.http('adminArtifact', {
  methods: ['GET', 'PATCH'],
  route: 'manage/artifacts/{artifactId}',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    if (request.method === 'GET') return json(200, await admin.artifactDetails(deps(), principal, artifactId));
    const input = await readJson(request, updateArtifact);
    return json(200, await admin.updateArtifact(deps(), principal, artifactId, input));
  }),
});

app.http('adminUpload', {
  methods: ['PUT'],
  route: 'manage/artifacts/{artifactId}/file',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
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
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    return json(200, await admin.removeVariant(deps(), principal, artifactId, variantParam(request.params.variant)));
  }),
});

app.http('adminPreview', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/preview',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const key = variantParam(request.query.get('variant'));
    return json(200, { contentUrl: await admin.previewTicket(deps(), principal, artifactId, key) });
  }),
});

/** The viewer of the portal for internal people: the same link /a/<id> as for guests, the right decides. */
app.http('adminOpen', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/open',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const wish = await readJson(request, openRequest);
    return json(200, await openForInternal(deps(), principal, artifactId, wish));
  }),
});

app.http('adminGrants', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/grants',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const input = await readJson(request, createGrant);
    return json(201, await admin.grantAccess(deps(), principal, artifactId, input));
  }),
});

app.http('adminGrant', {
  methods: ['PATCH', 'DELETE'],
  route: 'manage/artifacts/{artifactId}/grants/{grantId}',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const grantId = param(request, 'grantId');
    if (request.method === 'DELETE') return json(200, await admin.revokeGrant(deps(), principal, artifactId, grantId));
    const input = await readJson(request, changeGrant);
    return json(200, await admin.changeExpiry(deps(), principal, artifactId, grantId, input.expiresAt));
  }),
});

app.http('adminInvitation', {
  methods: ['POST'],
  route: 'manage/artifacts/{artifactId}/grants/{grantId}/invitations',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const grantId = param(request, 'grantId');
    return json(201, await admin.recordInvitation(deps(), principal, artifactId, grantId));
  }),
});

app.http('adminOverviewExternals', {
  methods: ['GET'],
  route: 'manage/overview/externals',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ principal }) => {
    const { store, clock } = deps();
    return json(200, { items: await externalOverview(store, clock, principal) });
  }),
});

app.http('adminOverviewInternals', {
  methods: ['GET'],
  route: 'manage/overview/internals',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ principal }) => {
    const { store, clock } = deps();
    return json(200, { items: await internalOverview(store, clock, principal) });
  }),
});

app.http('adminOwner', {
  methods: ['PUT'],
  route: 'manage/artifacts/{artifactId}/owner',
  authLevel: 'anonymous',
  handler: withRole('share_admin', async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const input = await readJson(request, changeOwner);
    return json(200, await admin.changeOwner(deps(), principal, artifactId, input.email));
  }),
});

/** Internal sharing: POST adds, PATCH changes rights, DELETE ?email= removes a member. */
app.http('adminMembers', {
  methods: ['POST', 'PATCH', 'DELETE'],
  route: 'manage/artifacts/{artifactId}/members',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    if (request.method === 'DELETE') {
      return json(200, await members.removeMember(deps(), principal, artifactId, request.query.get('email') ?? ''));
    }
    const input = await readJson(request, member);
    if (request.method === 'PATCH') return json(200, await members.changeMember(deps(), principal, artifactId, input));
    return json(200, await members.addMember(deps(), principal, artifactId, input));
  }),
});

/** Moves the artifact to the trash (POST) or restores it (DELETE). */
app.http('adminTrashItem', {
  methods: ['POST', 'DELETE'],
  route: 'manage/artifacts/{artifactId}/trash',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    if (request.method === 'DELETE') return json(200, await trash.restoreFromTrash(deps(), principal, artifactId));
    return json(200, await trash.moveToTrash(deps(), principal, artifactId));
  }),
});

app.http('adminTrash', {
  methods: ['GET'],
  route: 'manage/trash',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ principal }) => json(200, { items: await trash.listTrash(deps(), principal) })),
});
