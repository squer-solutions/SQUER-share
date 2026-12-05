import { describe, expect, it } from 'vitest';
import { FINDING_CODES } from '../src/domain/findings.js';
import { uploadReport } from '../src/mcp/findingTexts.js';
import { handleRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { listForGuest } from '../src/services/guest.js';
import { listTrash, moveToTrash } from '../src/services/trash.js';
import { admin, guest, setup } from './helpers.js';

const text = (value: string) => new TextEncoder().encode(value);
const CLEAN = text(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Pitch</title></head><body>x</body></html>`);
const NOTED = text(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"></head><body>x</body></html>`);
const BLOCKED = text(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Pitch</title>
<script src="https://evil.example/x.js"></script></head><body>x</body></html>`);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

async function artifactWith(deps: ReturnType<typeof setup>) {
  return adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
}

describe('inspection at upload', () => {
  it('stores the report with the version and blocks nothing', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    const uploaded = await adminService.uploadFile(deps, admin, id, 'de-desktop', 'pitch.pdf', PNG);
    expect(uploaded.variants[0]?.inspection).toEqual({
      checkedAt: '2026-12-01T10:00:00.000Z',
      verdict: 'warning',
      findings: [{ level: 'warning', code: 'type_mismatch', detail: 'png' }],
    });
    // The file is stored and delivered as before, whatever the report says.
    expect((await deps.store.getFile(id, 'de-desktop'))?.body).toEqual(PNG);
    const stored = await deps.store.getArtifact(id);
    expect(stored?.variants[0]?.inspection?.verdict).toBe('warning');
  });

  it('checks language and view against the slot of the upload', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    const artifact = await adminService.uploadFile(deps, admin, id, 'en-mobile', 'pitch.html', CLEAN);
    expect(artifact.variants[0]?.inspection?.findings).toEqual([{ level: 'warning', code: 'html_lang_mismatch', detail: 'de' }]);
  });

  it('inspects again when a version is replaced and keeps the reports of the others', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', BLOCKED);
    await adminService.uploadFile(deps, admin, id, 'de-mobile', 'm.html', NOTED);
    deps.advance(60_000);
    const replaced = await adminService.uploadFile(deps, admin, id, 'de-desktop', 'b.html', CLEAN);
    const [desktop, mobile] = replaced.variants;
    expect(desktop?.inspection).toEqual({ checkedAt: '2026-12-01T10:01:00.000Z', verdict: 'ok', findings: [{ level: 'ok', code: 'no_findings' }] });
    expect(mobile?.inspection?.checkedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(mobile?.inspection?.verdict).toBe('note');
  });

  it('shows the findings in the details and only verdicts in the list', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', CLEAN);
    await adminService.uploadFile(deps, admin, id, 'de-mobile', 'm.html', NOTED);
    const details = await adminService.artifactDetails(deps, admin, id);
    expect(details.artifact.variants.map((item) => item.inspection?.findings.map((finding) => finding.code)))
      .toEqual([['no_findings'], ['html_no_title']]);
    const [item] = await adminService.listArtifacts(deps, admin);
    expect(item?.verdict).toBe('note');
    expect(item?.variants.map((variant) => variant.verdict)).toEqual(['ok', 'note']);
    expect(JSON.stringify(item)).not.toContain('findings');
    await adminService.uploadFile(deps, admin, id, 'en-desktop', 'e.html', BLOCKED);
    expect((await adminService.listArtifacts(deps, admin))[0]?.verdict).toBe('warning');
  });

  it('treats records written before the check as not inspected', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    const uploaded = await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', NOTED);
    const old = uploaded.variants.map(({ inspection: _inspection, ...rest }) => rest);
    await deps.store.putArtifact({ ...uploaded, variants: old });

    const details = await adminService.artifactDetails(deps, admin, id);
    expect(details.artifact.variants[0]).toBeDefined();
    expect(details.artifact.variants[0]?.inspection).toBeUndefined();
    const [item] = await adminService.listArtifacts(deps, admin);
    expect(item?.verdict).toBeNull();
    expect(item?.variants[0]?.verdict).toBeNull();

    // A second version gets its report; the old one stays not inspected until it is replaced.
    await adminService.uploadFile(deps, admin, id, 'de-mobile', 'm.html', CLEAN);
    const [mixed] = await adminService.listArtifacts(deps, admin);
    expect(mixed?.variants.map((variant) => variant.verdict)).toEqual([null, 'ok']);
    expect(mixed?.verdict).toBe('ok');
    const replaced = await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', NOTED);
    expect(replaced.variants[0]?.inspection?.verdict).toBe('note');
  });

  it('never shows the report to externals', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', BLOCKED);
    await adminService.grantAccess(deps, admin, id, { email: guest.email, expiresAt: null });
    const listed = JSON.stringify(await listForGuest(deps, guest));
    expect(listed).toContain(id);
    expect(listed).not.toMatch(/inspection|verdict|evil\.example/);
  });

  it('keeps the report in the trash', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', BLOCKED);
    await moveToTrash(deps, admin, id);
    expect((await listTrash(deps, admin))[0]?.variants[0]?.inspection?.verdict).toBe('warning');
  });
});

describe('inspection in the connector', () => {
  async function call(deps: ReturnType<typeof setup>, name: string, args: Record<string, unknown>) {
    const response = await handleRpc(deps, admin, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    if (!response || !('result' in response)) throw new Error('no result');
    const result = response.result as { content: { text: string }[]; isError: boolean };
    return { text: result.content[0]?.text ?? '', isError: result.isError };
  }

  it('puts verdict and findings as sentences into the answer of upload_version', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    const html = new TextDecoder().decode(BLOCKED).replace('<title>Pitch</title>', '');
    const answer = await call(deps, 'upload_version', { artifactId: id, variant: 'de-desktop', fileName: 'pitch.de-desktop.html', text: html });
    expect(answer.isError).toBe(false);
    const data = JSON.parse(answer.text);
    expect(data.report.verdict).toBe('warning');
    expect(data.report.summary).toContain('Nothing was blocked');
    expect(data.report.findings).toEqual([
      { level: 'warning', code: 'html_host_not_allowed', message: expect.stringMatching(/blocked in the portal.*: evil\.example$/) },
      { level: 'note', code: 'html_no_title', message: 'The <title> is missing or empty.' },
    ]);
    expect(data.variants[0].inspection.verdict).toBe('warning');
  });

  it('reports a clean file as ok and a wrong type as warning, both stored', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    const clean = JSON.parse((await call(deps, 'upload_version', {
      artifactId: id, variant: 'de-desktop', fileName: 'a.html', text: new TextDecoder().decode(CLEAN),
    })).text);
    expect(clean.report).toEqual({ verdict: 'ok', summary: 'Inspection: nothing to report.', findings: [{ level: 'ok', code: 'no_findings', message: 'Nothing to report.' }] });
    const wrong = await call(deps, 'upload_version', { artifactId: id, variant: 'en-desktop', fileName: 'a.pdf', base64: Buffer.from(PNG).toString('base64') });
    expect(wrong.isError).toBe(false);
    expect(JSON.parse(wrong.text).report.findings[0].message).toMatch(/does not match the file extension.*: png$/);
    expect(await deps.store.getFile(id, 'en-desktop')).toBeDefined();
  });

  it('shows verdicts in list_artifacts and findings in get_artifact', async () => {
    const deps = setup();
    const { id } = await artifactWith(deps);
    await adminService.uploadFile(deps, admin, id, 'de-desktop', 'a.html', NOTED);
    expect(JSON.parse((await call(deps, 'list_artifacts', {})).text)[0].verdict).toBe('note');
    expect(JSON.parse((await call(deps, 'get_artifact', { artifactId: id })).text).artifact.variants[0].inspection.findings[0].code).toBe('html_no_title');
  });

  it('has a sentence for every code', () => {
    const report = uploadReport({ checkedAt: 't', verdict: 'note', findings: FINDING_CODES.map((code) => ({ level: 'note', code })) });
    for (const line of report.findings) expect(line.message).not.toBe(line.code);
    expect(uploadReport({ checkedAt: 't', verdict: 'note', findings: [{ level: 'note', code: 'later_code', detail: 'x' }] }).findings[0]?.message).toBe('later_code: x');
  });
});
