import { app, type HttpRequest } from '@azure/functions';
import { createFolder, id, member, place, updateFolder, updateWorkspace, workspaceName } from '../contracts/schemas.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, readJson, withRole } from '../platform/http.js';
import * as workspaces from '../services/workspaces.js';

/** Workspaces, their members and folders, and moving artifacts (S-40, S-41). Internal people only. */
function param(request: HttpRequest, name: string): string {
  const parsed = id.safeParse(request.params[name]);
  if (!parsed.success) throw new ShareError('not_found', `${name} not found`);
  return parsed.data;
}

/** GET: the sidebar (workspaces with folders, counts of every list). POST: a new workspace. */
app.http('manageWorkspaces', {
  methods: ['GET', 'POST'],
  route: 'manage/workspaces',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    if (request.method === 'GET') return json(200, await workspaces.sidebar(deps(), principal));
    const input = await readJson(request, workspaceName);
    return json(201, await workspaces.createWorkspace(deps(), principal, input.name));
  }),
});

app.http('manageWorkspace', {
  methods: ['PATCH', 'DELETE'],
  route: 'manage/workspaces/{workspaceId}',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const workspaceId = param(request, 'workspaceId');
    if (request.method === 'DELETE') {
      await workspaces.deleteWorkspace(deps(), principal, workspaceId);
      return json(200, { deleted: true });
    }
    const input = await readJson(request, updateWorkspace);
    let workspace = input.name === undefined ? undefined : await workspaces.renameWorkspace(deps(), principal, workspaceId, input.name);
    if (input.defaultExpiry !== undefined) {
      workspace = await workspaces.setWorkspaceDefaultExpiry(deps(), principal, workspaceId, input.defaultExpiry);
    }
    return json(200, workspace);
  }),
});

/** PUT adds a member or changes the level, DELETE ?email= removes one. */
app.http('manageWorkspaceMembers', {
  methods: ['PUT', 'DELETE'],
  route: 'manage/workspaces/{workspaceId}/members',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const workspaceId = param(request, 'workspaceId');
    if (request.method === 'DELETE') {
      return json(200, await workspaces.removeWorkspaceMember(deps(), principal, workspaceId, request.query.get('email') ?? ''));
    }
    const input = await readJson(request, member);
    return json(200, await workspaces.setWorkspaceMember(deps(), principal, workspaceId, input));
  }),
});

app.http('manageFolders', {
  methods: ['POST'],
  route: 'manage/workspaces/{workspaceId}/folders',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const workspaceId = param(request, 'workspaceId');
    const input = await readJson(request, createFolder);
    return json(201, await workspaces.createFolder(deps(), principal, workspaceId, input));
  }),
});

/** PATCH renames or moves a folder, DELETE removes an empty one. */
app.http('manageFolder', {
  methods: ['PATCH', 'DELETE'],
  route: 'manage/workspaces/{workspaceId}/folders/{folderId}',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const workspaceId = param(request, 'workspaceId');
    const folderId = param(request, 'folderId');
    if (request.method === 'DELETE') {
      await workspaces.deleteFolder(deps(), principal, workspaceId, folderId);
      return json(200, { deleted: true });
    }
    const input = await readJson(request, updateFolder);
    return json(200, await workspaces.updateFolder(deps(), principal, workspaceId, folderId, input));
  }),
});

/** Moves an artifact: { workspaceId: null } into the own private space, otherwise into a workspace or folder. */
app.http('manageArtifactPlace', {
  methods: ['PUT'],
  route: 'manage/artifacts/{artifactId}/place',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const artifactId = param(request, 'artifactId');
    const input = await readJson(request, place);
    return json(200, await workspaces.moveArtifact(deps(), principal, artifactId, input));
  }),
});
