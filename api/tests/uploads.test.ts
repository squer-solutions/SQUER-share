import { describe, expect, it } from 'vitest';
import { ShareError } from '../src/domain/errors.js';
import { sha256Hex, UPLOAD_COMPLETE_TTL_MS, UPLOAD_LINK_TTL_MS } from '../src/domain/uploads.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { admitUpload, cancelUpload, completeUpload, receiveUpload, requestUpload, UPLOAD_TOKEN_HEADER } from '../src/services/uploads.js';
import { admin, colleague, employee, setup } from './helpers.js';

const html = new TextEncoder().encode(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Pitch</title></head><body>${'x'.repeat(200_000)}</body></html>`);
const request = (artifactId: string, body = html) => ({
  artifactId, variant: 'de-desktop' as const, fileName: 'pitch.de-desktop.html', sizeBytes: body.byteLength, sha256: sha256Hex(body),
});

async function artifactOf(deps: ReturnType<typeof setup>, owner = employee) {
  return adminService.createArtifact(deps, owner, { title: 'Pitch' });
}

/** The PUT as functions/uploads.ts runs it: admit by headers, then receive the body. */
async function put(deps: ReturnType<typeof setup>, id: string, token: string, body: Uint8Array, contentType = 'text/html') {
  const admitted = await admitUpload(deps, id, token, contentType, body.byteLength);
  if (!('upload' in admitted)) return admitted;
  return receiveUpload(deps, admitted.upload, body);
}

describe('upload through a signed link', () => {
  it('stores a large file without it passing the connector, then completes it as a version', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const issued = await requestUpload(deps, employee, request(artifact.id));
    expect(issued.uploadUrl).toBe(`https://portal.test/api/mcp/uploads/${issued.uploadId}`);
    expect(issued.uploadUrl).not.toContain(issued.headers[UPLOAD_TOKEN_HEADER]);
    expect(issued.headers['Content-Type']).toBe('text/html; charset=utf-8');

    const stored = await put(deps, issued.uploadId, issued.headers[UPLOAD_TOKEN_HEADER], html);
    expect(stored).toEqual({ outcome: 'stored', sizeBytes: html.byteLength, sha256: sha256Hex(html) });
    expect((await deps.store.getArtifact(artifact.id))?.variants).toEqual([]);

    const { artifact: updated, variant } = await completeUpload(deps, employee, issued.uploadId);
    expect(variant).toBe('de-desktop');
    expect(updated.variants[0]).toMatchObject({ key: 'de-desktop', fileName: 'pitch.de-desktop.html', sizeBytes: html.byteLength, uploadedBy: employee.email });
    expect(updated.variants[0]?.inspection).toBeDefined();
    expect((await deps.store.getFile(artifact.id, 'de-desktop'))?.body).toEqual(html);
    expect(await deps.store.getUpload(issued.uploadId)).toBeUndefined();
    expect(await deps.store.getUploadFile(issued.uploadId)).toBeUndefined();
  });

  it('stores only the hash of the token', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const issued = await requestUpload(deps, employee, request(artifact.id));
    const record = await deps.store.getUpload(issued.uploadId);
    expect(JSON.stringify(record)).not.toContain(issued.headers[UPLOAD_TOKEN_HEADER]);
    expect(record?.tokenHash).toBe(sha256Hex(issued.headers[UPLOAD_TOKEN_HEADER]));
  });

  it('issues links only with the right to edit and only for allowed files up to 25 MB', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    await expect(requestUpload(deps, colleague, request(artifact.id))).rejects.toMatchObject({ code: 'not_found' });
    await expect(requestUpload(deps, employee, { ...request(artifact.id), fileName: 'x.exe' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(requestUpload(deps, employee, { ...request(artifact.id), sizeBytes: 25 * 1024 * 1024 + 1 })).rejects.toMatchObject({ code: 'too_large' });
    await expect(requestUpload(deps, admin, request(artifact.id))).resolves.toBeDefined();
  });

  it('refuses a wrong token, a wrong type, a changed file and a second use', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const issued = await requestUpload(deps, employee, request(artifact.id));
    const token = issued.headers[UPLOAD_TOKEN_HEADER];
    expect(await put(deps, issued.uploadId, 'wrong', html)).toEqual({ outcome: 'unknown' });
    expect(await put(deps, '00000000-0000-4000-8000-999999999999', token, html)).toEqual({ outcome: 'unknown' });
    expect(await put(deps, issued.uploadId, token, html, 'image/png')).toEqual({ outcome: 'wrong_type' });
    const changed = html.slice();
    changed[100] = 65;
    expect(await put(deps, issued.uploadId, token, changed)).toEqual({ outcome: 'mismatch', reason: 'sha256' });
    expect(await put(deps, issued.uploadId, token, html.slice(1))).toEqual({ outcome: 'mismatch', reason: 'size' });
    expect(await put(deps, issued.uploadId, token, new Uint8Array(html.byteLength + 1))).toEqual({ outcome: 'too_large' });
    expect((await put(deps, issued.uploadId, token, html)).outcome).toBe('stored');
    expect(await put(deps, issued.uploadId, token, html)).toEqual({ outcome: 'used' });
  });

  it('lets a link expire after 10 minutes and a received file after one hour', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const late = await requestUpload(deps, employee, request(artifact.id));
    deps.advance(UPLOAD_LINK_TTL_MS);
    expect(await put(deps, late.uploadId, late.headers[UPLOAD_TOKEN_HEADER], html)).toEqual({ outcome: 'expired' });
    await expect(completeUpload(deps, employee, late.uploadId)).rejects.toThrow(/expired/);

    const waiting = await requestUpload(deps, employee, request(artifact.id));
    await expect(completeUpload(deps, employee, waiting.uploadId)).rejects.toThrow(/not_uploaded/);
    await put(deps, waiting.uploadId, waiting.headers[UPLOAD_TOKEN_HEADER], html);
    deps.advance(UPLOAD_COMPLETE_TTL_MS);
    await expect(completeUpload(deps, employee, waiting.uploadId)).rejects.toThrow(/expired/);
  });

  it('completes and cancels only for the person who reserved', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    const issued = await requestUpload(deps, employee, request(artifact.id));
    await put(deps, issued.uploadId, issued.headers[UPLOAD_TOKEN_HEADER], html);
    await expect(completeUpload(deps, colleague, issued.uploadId)).rejects.toMatchObject({ code: 'not_found' });
    await expect(cancelUpload(deps, admin, issued.uploadId)).rejects.toBeInstanceOf(ShareError);

    const byAdmin = await requestUpload(deps, admin, request(artifact.id));
    await put(deps, byAdmin.uploadId, byAdmin.headers[UPLOAD_TOKEN_HEADER], html);
    await expect(cancelUpload(deps, employee, byAdmin.uploadId)).rejects.toMatchObject({ code: 'not_found' });
    expect(await cancelUpload(deps, admin, byAdmin.uploadId)).toEqual({ cancelled: true });
    expect(await deps.store.getUploadFile(byAdmin.uploadId)).toBeUndefined();
  });

  it('limits open reservations per person to 10', async () => {
    const deps = setup();
    const artifact = await artifactOf(deps);
    for (let i = 0; i < 10; i += 1) await requestUpload(deps, employee, request(artifact.id));
    await expect(requestUpload(deps, employee, request(artifact.id))).rejects.toThrow(/at most 10/);
    deps.advance(UPLOAD_LINK_TTL_MS);
    await expect(requestUpload(deps, employee, request(artifact.id))).resolves.toBeDefined();
  });
});

describe('upload tools', () => {
  it('reserve, PUT and complete through the connector with a report', async () => {
    const deps = setup();
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await handleRpc(deps, admin, parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })!);
      const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
      return { isError: result?.isError, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? '{}') : result?.content[0]?.text };
    };
    const created = await call('create_artifact', { title: 'Pitch' });
    const issued = await call('request_upload', { ...request(created.data.id), localPath: "/tmp/it's.html" });
    expect(issued.data.curl).toContain(`-H 'X-Upload-Token: ${issued.data.headers['X-Upload-Token']}'`);
    expect(issued.data.curl).toContain(`--data-binary @'/tmp/it'\\''s.html'`);
    expect(issued.data.curl).toContain(`'https://portal.test/api/mcp/uploads/${issued.data.uploadId}'`);
    expect((await call('complete_upload', { uploadId: issued.data.uploadId })).data).toMatch(/not_uploaded/);
    await put(deps, issued.data.uploadId, issued.data.headers['X-Upload-Token'], html);
    const done = await call('complete_upload', { uploadId: issued.data.uploadId });
    expect(done.data.variants[0].key).toBe('de-desktop');
    expect(done.data.report.verdict).toBeDefined();
    expect((await call('request_upload', { ...request(created.data.id), sha256: 'nope' })).isError).toBe(true);
  });
});
