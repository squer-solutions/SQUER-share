import { describe, expect, it } from 'vitest';
import { TICKET_REDEEM_WINDOW_MS } from '../src/domain/content.js';
import { currentSince, MAX_EARLIER_FILES, overCap, sortEarlierFiles, type EarlierFile } from '../src/domain/fileHistory.js';
import type { Artifact, Principal } from '../src/domain/types.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { fileForTicket } from '../src/services/content.js';
import { listEarlierFiles, previewEarlierFile, restoreEarlierFile } from '../src/services/fileHistory.js';
import { listForGuest, openArtifact } from '../src/services/guest.js';
import { addMember } from '../src/services/members.js';
import { moveToTrash, purgeExpiredTrash } from '../src/services/trash.js';
import { openForInternal } from '../src/services/viewer.js';
import { createWorkspace, setWorkspaceMember } from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const wish = { language: 'de', device: 'desktop' } as const;
const page = (text: string) => new TextEncoder().encode(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>t</title></head><body>${text}</body></html>`);
const textOf = (body: Uint8Array | undefined) => new TextDecoder().decode(body);
const tokenOf = (url: string) => url.split('/').pop() ?? '';

/** An artifact of the employee whose German desktop file was uploaded `uploads` times: v1, v2, ... */
async function world(uploads = 2) {
  const deps = setup();
  const artifact = await adminService.createArtifact(deps, employee, { title: 'Pitch', description: '' });
  for (let n = 1; n <= uploads; n += 1) {
    deps.advance(60_000);
    await adminService.uploadFile(deps, n % 2 === 1 ? employee : admin, artifact.id, 'de-desktop', `pitch-v${n}.html`, page(`v${n}`));
  }
  return { deps, artifact };
}

async function current(deps: ReturnType<typeof setup>, artifactId: string, principal: Principal = employee): Promise<string> {
  const opened = await openForInternal(deps, principal, artifactId, wish);
  return textOf((await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl)))?.body);
}

describe('rules of the history', () => {
  const entry = (id: string, key: EarlierFile['key'], replacedAt: string): EarlierFile => ({
    id, artifactId: 'a', key, fileName: 'f.html', contentType: 'text/html; charset=utf-8', sizeBytes: 1,
    uploadedAt: '2026-01-01T00:00:00.000Z', uploadedBy: 'x@squer.io', replacedAt, replacedBy: 'x@squer.io',
  });

  it('keeps the newest per variant and names the rest', () => {
    const many = Array.from({ length: 12 }, (_, n) => entry(`d${n}`, 'de-desktop', `2026-02-${String(n + 1).padStart(2, '0')}T00:00:00.000Z`));
    const other = entry('e0', 'en-desktop', '2025-01-01T00:00:00.000Z');
    expect(overCap([...many, other], 'de-desktop').map((item) => item.id)).toEqual(['d1', 'd0']);
    expect(overCap([...many, other], 'en-desktop')).toEqual([]);
    expect(overCap(many.slice(0, MAX_EARLIER_FILES), 'de-desktop')).toEqual([]);
  });

  it('sorts by variant, then the most recently replaced first', () => {
    const sorted = sortEarlierFiles([
      entry('en', 'en-desktop', '2026-03-01T00:00:00.000Z'), entry('old', 'de-desktop', '2026-01-01T00:00:00.000Z'),
      entry('new', 'de-desktop', '2026-02-01T00:00:00.000Z'),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['new', 'old', 'en']);
  });

  it('counts a restore as the moment recipients got the file', () => {
    expect(currentSince({ uploadedAt: '2026-01-01T00:00:00.000Z' })).toBe('2026-01-01T00:00:00.000Z');
    expect(currentSince({ uploadedAt: '2026-01-01T00:00:00.000Z', restoredAt: '2026-02-01T00:00:00.000Z' })).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('history on replace', () => {
  it('has no history after the first upload', async () => {
    const { deps, artifact } = await world(1);
    expect(await listEarlierFiles(deps, employee, artifact.id)).toEqual([]);
    expect(deps.store.fileCount()).toBe(1);
  });

  it('keeps the replaced file with its data and report instead of overwriting it', async () => {
    const { deps, artifact } = await world(2);
    const history = await listEarlierFiles(deps, employee, artifact.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      artifactId: artifact.id, key: 'de-desktop', fileName: 'pitch-v1.html', contentType: 'text/html; charset=utf-8',
      sizeBytes: page('v1').byteLength, uploadedAt: '2026-12-01T10:01:00.000Z', uploadedBy: employee.email,
      replacedAt: '2026-12-01T10:02:00.000Z', replacedBy: admin.email,
    });
    expect(history[0]?.inspection?.verdict).toBeDefined();
    expect(textOf((await deps.store.getEarlierFileContent(artifact.id, history[0]?.id ?? ''))?.body)).toContain('v1');
    expect(await current(deps, artifact.id)).toContain('v2');
    const stored = await deps.store.getArtifact(artifact.id);
    expect(stored?.variants.map((item) => item.fileName)).toEqual(['pitch-v2.html']);
  });

  it('keeps a history per variant', async () => {
    const { deps, artifact } = await world(2);
    await adminService.uploadFile(deps, employee, artifact.id, 'en-mobile', 'en.html', page('en1'));
    deps.advance(1000);
    await adminService.uploadFile(deps, employee, artifact.id, 'en-mobile', 'en.html', page('en2'));
    expect((await listEarlierFiles(deps, employee, artifact.id)).map((item) => item.key)).toEqual(['de-desktop', 'en-mobile']);
    expect((await listEarlierFiles(deps, employee, artifact.id, 'en-mobile')).map((item) => item.key)).toEqual(['en-mobile']);
  });

  it('keeps the last ten earlier files per variant and removes older ones with their files', async () => {
    const { deps, artifact } = await world(13);
    await adminService.uploadFile(deps, employee, artifact.id, 'en-desktop', 'en.html', page('en1'));
    deps.advance(1000);
    await adminService.uploadFile(deps, employee, artifact.id, 'en-desktop', 'en.html', page('en2'));
    const history = await listEarlierFiles(deps, employee, artifact.id, 'de-desktop');
    expect(history).toHaveLength(MAX_EARLIER_FILES);
    expect(history.map((item) => item.fileName)).toEqual(Array.from({ length: 10 }, (_, n) => `pitch-v${12 - n}.html`));
    // Two current files, ten earlier German ones and one earlier English one; v1 and v2 are gone.
    expect(deps.store.fileCount()).toBe(13);
    expect(await listEarlierFiles(deps, employee, artifact.id, 'en-desktop')).toHaveLength(1);
  });
});

describe('restore', () => {
  it('makes an earlier file the current one and moves the current file into the history', async () => {
    const { deps, artifact } = await world(3);
    const [v2, v1] = await listEarlierFiles(deps, employee, artifact.id);
    deps.advance(60_000);
    const restored = await restoreEarlierFile(deps, employee, artifact.id, v1?.id ?? '');
    expect(restored.variants).toHaveLength(1);
    expect(restored.variants[0]).toMatchObject({
      key: 'de-desktop', fileName: 'pitch-v1.html', uploadedAt: '2026-12-01T10:01:00.000Z', uploadedBy: employee.email,
      restoredAt: '2026-12-01T10:04:00.000Z', restoredBy: employee.email,
    });
    expect(restored.variants[0]?.inspection).toEqual(v1?.inspection);
    expect(await current(deps, artifact.id)).toContain('v1');
    const history = await listEarlierFiles(deps, employee, artifact.id);
    expect(history.map((item) => item.fileName)).toEqual(['pitch-v3.html', 'pitch-v2.html']);
    expect(history[0]).toMatchObject({ replacedAt: '2026-12-01T10:04:00.000Z', replacedBy: employee.email });
    expect(history[1]?.id).toBe(v2?.id);
    expect(deps.store.fileCount()).toBe(3);

    // Restoring can be undone by restoring the file that was current before.
    await restoreEarlierFile(deps, employee, artifact.id, history[0]?.id ?? '');
    expect(await current(deps, artifact.id)).toContain('v3');
  });

  it('answers not_found for an unknown entry and for one of another artifact', async () => {
    const { deps, artifact } = await world(2);
    const other = await adminService.createArtifact(deps, employee, { title: 'Anderes', description: '' });
    const [entry] = await listEarlierFiles(deps, employee, artifact.id);
    await expect(restoreEarlierFile(deps, employee, artifact.id, '00000000-0000-4000-8000-999999999999')).rejects.toMatchObject({ code: 'not_found' });
    await expect(restoreEarlierFile(deps, employee, other.id, entry?.id ?? '')).rejects.toMatchObject({ code: 'not_found' });
    await expect(previewEarlierFile(deps, employee, other.id, entry?.id ?? '')).rejects.toMatchObject({ code: 'not_found' });
    expect(await listEarlierFiles(deps, employee, artifact.id)).toHaveLength(1);
  });

  it('shows recipients the restored file and marks the artifact as updated', async () => {
    const { deps, artifact } = await world(2);
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    deps.advance(1000);
    const opened = await openArtifact(deps, guest, artifact.id, wish);
    expect(textOf((await fileForTicket(deps.store, deps.clock, tokenOf(opened.contentUrl)))?.body)).toContain('v2');
    expect((await listForGuest(deps, guest))[0]?.mark).toBeNull();

    deps.advance(DAY);
    const [v1] = await listEarlierFiles(deps, employee, artifact.id);
    await restoreEarlierFile(deps, employee, artifact.id, v1?.id ?? '');
    const listed = (await listForGuest(deps, guest))[0];
    expect(listed).toMatchObject({ mark: 'updated', contentUpdatedAt: '2026-12-02T10:02:01.000Z', variants: ['de-desktop'] });
    const again = await openArtifact(deps, guest, artifact.id, wish);
    expect(textOf((await fileForTicket(deps.store, deps.clock, tokenOf(again.contentUrl)))?.body)).toContain('v1');
  });

  it('keeps a removed file as an earlier file and brings the variant back', async () => {
    const { deps, artifact } = await world(1);
    const removed = await adminService.removeVariant(deps, employee, artifact.id, 'de-desktop');
    expect(removed.variants).toEqual([]);
    const history = await listEarlierFiles(deps, employee, artifact.id);
    expect(history.map((item) => item.fileName)).toEqual(['pitch-v1.html']);
    const restored = await restoreEarlierFile(deps, employee, artifact.id, history[0]?.id ?? '');
    expect(restored.variants.map((item) => item.key)).toEqual(['de-desktop']);
    expect(await current(deps, artifact.id)).toContain('v1');
    expect(await listEarlierFiles(deps, employee, artifact.id)).toEqual([]);

    // A new upload after a removal has nothing current to keep: the removed file is in the history once.
    await adminService.removeVariant(deps, employee, artifact.id, 'de-desktop');
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'neu.html', page('neu'));
    expect((await listEarlierFiles(deps, employee, artifact.id)).map((item) => item.fileName)).toEqual(['pitch-v1.html']);
  });
});

describe('rights on the history', () => {
  async function shared() {
    const { deps, artifact } = await world(2);
    await addMember(deps, employee, artifact.id, { email: colleague.email, level: 'share' });
    const [entry] = await listEarlierFiles(deps, employee, artifact.id);
    return { deps, artifact, entryId: entry?.id ?? '' };
  }

  it('needs edit: members below it are forbidden, everybody else gets not_found', async () => {
    const { deps, artifact, entryId } = await shared();
    for (const [principal, code] of [[colleague, 'forbidden'], [outsider, 'not_found'], [guest, 'not_found']] as const) {
      await expect(listEarlierFiles(deps, principal, artifact.id)).rejects.toMatchObject({ code });
      await expect(restoreEarlierFile(deps, principal, artifact.id, entryId)).rejects.toMatchObject({ code });
      await expect(previewEarlierFile(deps, principal, artifact.id, entryId)).rejects.toMatchObject({ code });
    }
    expect(await current(deps, artifact.id)).toContain('v2');
    expect(await listEarlierFiles(deps, admin, artifact.id)).toHaveLength(1);
  });

  it('never gives a guest the history, also when the address is a member with edit', async () => {
    const { deps, artifact, entryId } = await shared();
    await addMember(deps, employee, artifact.id, { email: guest.email, level: 'edit' });
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    await expect(listEarlierFiles(deps, guest, artifact.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(restoreEarlierFile(deps, guest, artifact.id, entryId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(previewEarlierFile(deps, guest, artifact.id, entryId)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('follows the level in a workspace', async () => {
    const deps = setup();
    const workspace = await createWorkspace(deps, employee, 'Team');
    await setWorkspaceMember(deps, employee, workspace.id, { email: colleague.email, level: 'edit' });
    await setWorkspaceMember(deps, employee, workspace.id, { email: outsider.email, level: 'read' });
    const artifact = await adminService.createArtifact(deps, employee, { title: 'Im Workspace', description: '', workspaceId: workspace.id });
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'a.html', page('v1'));
    deps.advance(1000);
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'a.html', page('v2'));
    const [entry] = await listEarlierFiles(deps, colleague, artifact.id);
    await expect(restoreEarlierFile(deps, outsider, artifact.id, entry?.id ?? '')).rejects.toMatchObject({ code: 'forbidden' });
    await restoreEarlierFile(deps, colleague, artifact.id, entry?.id ?? '');
    expect(await current(deps, artifact.id, colleague)).toContain('v1');
  });

  it('is closed while the artifact is in the trash', async () => {
    const { deps, artifact, entryId } = await shared();
    await moveToTrash(deps, employee, artifact.id);
    await expect(listEarlierFiles(deps, employee, artifact.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(restoreEarlierFile(deps, employee, artifact.id, entryId)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('preview of an earlier file', () => {
  it('delivers the earlier file once through the content host', async () => {
    const { deps, artifact } = await world(2);
    const [entry] = await listEarlierFiles(deps, employee, artifact.id);
    const preview = await previewEarlierFile(deps, employee, artifact.id, entry?.id ?? '');
    expect(preview).toMatchObject({ contentType: 'text/html; charset=utf-8', variant: 'de-desktop' });
    expect(preview.contentUrl.startsWith('https://content.test/api/content/')).toBe(true);
    const token = tokenOf(preview.contentUrl);
    expect(textOf((await fileForTicket(deps.store, deps.clock, token))?.body)).toContain('v1');
    deps.advance(TICKET_REDEEM_WINDOW_MS);
    expect(await fileForTicket(deps.store, deps.clock, token)).toBeUndefined();
  });

  it('also shows the earlier file of a variant that was removed', async () => {
    const { deps, artifact } = await world(1);
    await adminService.removeVariant(deps, employee, artifact.id, 'de-desktop');
    const [entry] = await listEarlierFiles(deps, employee, artifact.id);
    const preview = await previewEarlierFile(deps, employee, artifact.id, entry?.id ?? '');
    expect(textOf((await fileForTicket(deps.store, deps.clock, tokenOf(preview.contentUrl)))?.body)).toContain('v1');
  });

  it('never delivers an earlier file on a ticket of a guest, after the entry is gone or from the trash', async () => {
    const { deps, artifact } = await world(2);
    await adminService.grantAccess(deps, employee, artifact.id, { email: guest.email, expiresAt: null });
    const [entry] = await listEarlierFiles(deps, employee, artifact.id);
    const expiresAt = new Date(deps.clock.now().getTime() + TICKET_REDEEM_WINDOW_MS).toISOString();
    const forged = `forged${'x'.repeat(40)}`;
    await deps.store.putTicket({
      token: forged, artifactId: artifact.id, purpose: 'view', variant: 'de-desktop', email: guest.email, expiresAt, firstUsedAt: null,
      earlierFileId: entry?.id ?? '',
    });
    expect(await fileForTicket(deps.store, deps.clock, forged)).toBeUndefined();

    const gone = await previewEarlierFile(deps, employee, artifact.id, entry?.id ?? '');
    await deps.store.deleteEarlierFile(artifact.id, entry?.id ?? '');
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(gone.contentUrl))).toBeUndefined();

    deps.advance(1000);
    await adminService.uploadFile(deps, employee, artifact.id, 'de-desktop', 'pitch-v3.html', page('v3'));
    const [next] = await listEarlierFiles(deps, employee, artifact.id);
    const trashed = await previewEarlierFile(deps, employee, artifact.id, next?.id ?? '');
    await moveToTrash(deps, employee, artifact.id);
    expect(await fileForTicket(deps.store, deps.clock, tokenOf(trashed.contentUrl))).toBeUndefined();
  });
});

describe('final deletion and older data', () => {
  it('deletes the earlier files with the artifact after the trash', async () => {
    const { deps, artifact } = await world(4);
    const keep = await adminService.createArtifact(deps, employee, { title: 'Bleibt', description: '' });
    await adminService.uploadFile(deps, employee, keep.id, 'de-desktop', 'k.html', page('k1'));
    deps.advance(1000);
    await adminService.uploadFile(deps, employee, keep.id, 'de-desktop', 'k.html', page('k2'));
    expect(deps.store.fileCount()).toBe(6);
    await moveToTrash(deps, employee, artifact.id);
    deps.advance(30 * DAY);
    expect(await purgeExpiredTrash(deps.store, deps.clock)).toEqual([artifact.id]);
    expect(await deps.store.listEarlierFiles(artifact.id)).toEqual([]);
    expect(deps.store.fileCount()).toBe(2);
    expect(await listEarlierFiles(deps, employee, keep.id)).toHaveLength(1);
  });

  it('works for an artifact stored before the history existed', async () => {
    const deps = setup();
    const created = await adminService.createArtifact(deps, employee, { title: 'Alt', description: '' });
    // As written by an earlier release: a variant without report, the file only under its variant.
    const old: Artifact = {
      ...created,
      variants: [{ key: 'de-desktop', fileName: 'alt.html', contentType: 'text/html; charset=utf-8', sizeBytes: 3, uploadedAt: '2026-11-01T08:00:00.000Z', uploadedBy: employee.email }],
    };
    await deps.store.putArtifact(old);
    await deps.store.putFile(old.id, 'de-desktop', { contentType: 'text/html; charset=utf-8', body: page('alt') });

    expect(await listEarlierFiles(deps, employee, old.id)).toEqual([]);
    expect(await current(deps, old.id)).toContain('alt');
    await adminService.uploadFile(deps, employee, old.id, 'de-desktop', 'neu.html', page('neu'));
    const history = await listEarlierFiles(deps, employee, old.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fileName: 'alt.html', uploadedAt: '2026-11-01T08:00:00.000Z' });
    expect(history[0]?.inspection).toBeUndefined();
    const restored = await restoreEarlierFile(deps, employee, old.id, history[0]?.id ?? '');
    expect(restored.variants[0]?.fileName).toBe('alt.html');
    expect(restored.variants[0]?.inspection).toBeUndefined();
    expect(await current(deps, old.id)).toContain('alt');
  });
});

describe('connector', () => {
  it('lists and restores earlier files with the rights of the person', async () => {
    const { deps, artifact } = await world(2);
    const call = async (principal: Principal, name: string, args: Record<string, unknown>) => {
      const request = parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { artifactId: artifact.id, ...args } } });
      const answer = request ? await handleRpc(deps, principal, request) : undefined;
      const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
      return { isError: result?.isError, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? '{}') : undefined };
    };
    const listed = await call(employee, 'list_versions', {});
    expect(listed.data.map((item: { fileName: string }) => item.fileName)).toEqual(['pitch-v1.html']);
    expect((await call(employee, 'list_versions', { variant: 'en-mobile' })).data).toEqual([]);
    const earlierFileId = listed.data[0].id as string;
    expect((await call(outsider, 'list_versions', {})).isError).toBe(true);
    expect((await call(outsider, 'restore_version', { earlierFileId })).isError).toBe(true);
    expect((await call(employee, 'restore_version', { earlierFileId: 'nope' })).isError).toBe(true);
    const restored = await call(employee, 'restore_version', { earlierFileId });
    expect(restored.data.variants[0].fileName).toBe('pitch-v1.html');
    expect(await current(deps, artifact.id)).toContain('v1');
  });
});
