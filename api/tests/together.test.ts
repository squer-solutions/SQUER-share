import { describe, expect, it } from 'vitest';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import { artifactActivity, workspaceActivity } from '../src/services/activity.js';
import * as adminService from '../src/services/admin.js';
import { listEarlierFiles, restoreEarlierFile } from '../src/services/fileHistory.js';
import { moveToTrash, purgeExpiredTrash } from '../src/services/trash.js';
import * as workspaces from '../src/services/workspaces.js';
import { admin, employee, guest, setup } from './helpers.js';

/**
 * The features of the second wave together: activity log (S-70), earlier files (S-73), default
 * expiry of a workspace (S-76) and search (S-79) each have their own tests; these check where they meet.
 */
const page = (text: string) => new TextEncoder().encode(`<!doctype html><h1>${text}</h1>`);
const DAY = 24 * 60 * 60 * 1000;

function world() {
  const deps = setup();
  const step = async <T>(action: Promise<T>): Promise<T> => {
    const result = await action;
    deps.advance(1000);
    return result;
  };
  return { deps, step };
}

describe('activity log of the other features', () => {
  it('records restoring an earlier file, next to the upload and the replacement', async () => {
    const { deps, step } = world();
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' }));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v1.html', page('1')));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v2.html', page('2')));
    const [earlier] = await listEarlierFiles(deps, employee, artifact.id);
    await step(restoreEarlierFile(deps, employee, artifact.id, earlier?.id ?? ''));
    const log = (await artifactActivity(deps, employee, artifact.id)).items;
    expect(log.map((item) => item.kind)).toEqual(['version_restored', 'version_replaced', 'version_uploaded', 'artifact_created']);
    expect(log[0]).toMatchObject({ actor: employee.email, detail: { variant: 'de-desktop', fileName: 'v1.html' } });
  });

  it('records a changed default expiry of a workspace in the log of the workspace, once per change', async () => {
    const { deps, step } = world();
    const workspace = await step(workspaces.createWorkspace(deps, employee, 'Kunde A'));
    await step(workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, 90));
    await step(workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, 90));
    await step(workspaces.setWorkspaceDefaultExpiry(deps, admin, workspace.id, 'unlimited'));
    await step(workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, null));
    const changes = (await workspaceActivity(deps, employee, workspace.id)).items.filter((item) => item.kind === 'workspace_default_expiry_changed');
    expect(changes.map((item) => [item.actor, item.detail])).toEqual([
      [employee.email, { from: 'unlimited', to: '' }],
      [admin.email, { from: '90', to: 'unlimited' }],
      [employee.email, { from: '', to: '90' }],
    ]);
  });

  it('records a grant that got its end from the default of the workspace with that end', async () => {
    const { deps, step } = world();
    const workspace = await step(workspaces.createWorkspace(deps, employee, 'Kunde A'));
    await step(workspaces.setWorkspaceDefaultExpiry(deps, employee, workspace.id, 7));
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Angebot', description: '', workspaceId: workspace.id, folderId: null }));
    const grant = await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email });
    expect(grant.expiresAt).toBe(new Date(deps.clock.now().getTime() + 7 * DAY).toISOString());
    const [newest] = (await artifactActivity(deps, employee, artifact.id)).items;
    expect(newest).toMatchObject({ kind: 'grant_created', detail: { email: guest.email, to: grant.expiresAt } });
  });

  it('logs what the connector does to a workspace and a version like the portal', async () => {
    const { deps, step } = world();
    const tools = { ...deps, contentBaseUrl: 'https://content.test', portalOrigin: 'https://portal.test' };
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await handleRpc(tools, employee, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })!);
      const result = answer && 'result' in answer ? answer.result as { isError: boolean; content: { text: string }[] } : undefined;
      expect(result?.isError, `${name}: ${result?.content[0]?.text ?? ''}`).toBe(false);
      deps.advance(1000);
      return JSON.parse(result?.content[0]?.text ?? '{}') as Record<string, unknown>;
    };
    const workspace = await step(workspaces.createWorkspace(deps, employee, 'Kunde A'));
    await call('set_workspace_default_expiry', { workspaceId: workspace.id, days: 30 });
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' }));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v1.html', page('1')));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v2.html', page('2')));
    const [earlier] = await listEarlierFiles(deps, employee, artifact.id);
    await call('restore_version', { artifactId: artifact.id, earlierFileId: earlier?.id });
    await call('move_artifact', { artifactId: artifact.id, workspaceId: workspace.id });
    const ofArtifact = await call('list_activity', { artifactId: artifact.id });
    expect((ofArtifact.items as { kind: string }[]).slice(0, 2).map((item) => item.kind)).toEqual(['artifact_moved', 'version_restored']);
    const ofWorkspace = await call('list_activity', { workspaceId: workspace.id });
    expect((ofWorkspace.items as { kind: string }[]).map((item) => item.kind)).toEqual(['workspace_default_expiry_changed', 'workspace_created']);
  });
});

describe('final deletion after the trash', () => {
  it('deletes earlier files and the activity log together with the artifact, and leaves the others alone', async () => {
    const { deps, step } = world();
    const make = async (title: string) => {
      const artifact = await step(adminService.createArtifact(deps, employee, { title, description: '' }));
      await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v1.html', page('1')));
      await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'v2.html', page('2')));
      return artifact;
    };
    const gone = await make('Weg');
    const kept = await make('Bleibt');
    await moveToTrash(deps, employee, gone.id);
    deps.advance(30 * DAY);
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([gone.id]);
    expect(await deps.store.listEarlierFiles(gone.id)).toEqual([]);
    expect((await deps.store.listActivity({ type: 'artifact', id: gone.id }, { limit: 50 })).items).toEqual([]);
    expect(deps.store.fileCount()).toBe(2);
    expect(await listEarlierFiles(deps, employee, kept.id)).toHaveLength(1);
    expect((await artifactActivity(deps, employee, kept.id)).items).toHaveLength(3);
  });
});

describe('search and the other features', () => {
  it('finds an artifact by the file name of its current version after a restore', async () => {
    const { deps, step } = world();
    const artifact = await step(adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' }));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'entwurf.html', page('1')));
    await step(adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'final.html', page('2')));
    const found = async (q: string) => (await adminService.listArtifactsPage(deps, employee, 'mine', { q })).items.map((item) => item.id);
    expect(await found('entwurf')).toEqual([]);
    const [earlier] = await listEarlierFiles(deps, employee, artifact.id);
    await restoreEarlierFile(deps, employee, artifact.id, earlier?.id ?? '');
    expect(await found('entwurf')).toEqual([artifact.id]);
    expect(await found('final')).toEqual([]);
  });
});
