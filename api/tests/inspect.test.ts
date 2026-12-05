import { describe, expect, it } from 'vitest';
import { ARTIFACT_CDN_HOSTS, ARTIFACT_CDNS, contentHeaders, contentTypeFor, MAX_FILE_BYTES } from '../src/domain/content.js';
import { detectKind, inspectFile } from '../src/domain/inspect.js';
import { inspectionFromRecord, inspectionOf, MAX_DETAIL_LENGTH, worstLevel } from '../src/domain/inspection.js';
import type { Finding } from '../src/domain/types.js';
import type { VariantKey } from '../src/domain/variants.js';

const bytes = (value: string) => new TextEncoder().encode(value);
const binary = (...values: number[]) => new Uint8Array([...values, ...new Array<number>(32).fill(7)]);

const PNG = binary(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = binary(0xff, 0xd8, 0xff, 0xe0);
const WEBP = new Uint8Array([...bytes('RIFF'), 1, 2, 3, 4, ...bytes('WEBPVP8 '), 0, 0]);
const PDF = bytes('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
const SVG = bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect width="1" height="1"/></svg>');

function page(body = '', head = '', lang = 'de'): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Pitch</title>${head}</head><body>${body}</body></html>`;
}

function inspectHtml(html: string, slot: VariantKey = 'de-desktop'): Finding[] {
  return inspectFile('page.html', 'text/html; charset=utf-8', bytes(html), slot);
}

function inspect(fileName: string, body: Uint8Array): Finding[] {
  return inspectFile(fileName, contentTypeFor(fileName) ?? '', body);
}

const codes = (findings: Finding[]) => findings.map((item) => item.code);
const find = (findings: Finding[], code: string) => findings.find((item) => item.code === code);

describe('HTML rules', () => {
  it('reports a complete page as ok with one finding', () => {
    expect(inspectHtml(page())).toEqual([{ level: 'ok', code: 'no_findings' }]);
  });

  it('notes the missing parts of the document', () => {
    const findings = inspectHtml('<html><body>x</body></html>');
    expect(codes(findings)).toEqual(['html_no_doctype', 'html_no_lang', 'html_no_charset', 'html_no_viewport', 'html_no_title']);
    expect(findings.every((item) => item.level === 'note')).toBe(true);
    expect(find(inspectHtml(page().replace('<title>Pitch</title>', '<title> </title>')), 'html_no_title')).toBeDefined();
  });

  it('checks the language against the slot and only then', () => {
    expect(find(inspectHtml(page('', '', 'en'), 'de-desktop'), 'html_lang_mismatch')).toEqual({ level: 'warning', code: 'html_lang_mismatch', detail: 'en' });
    expect(codes(inspectHtml(page('', '', 'en-GB'), 'en-mobile'))).toEqual(['no_findings']);
    expect(codes(inspectFile('a.html', 'text/html', bytes(page('', '', 'en'))))).toEqual(['no_findings']);
  });

  it('warns about a missing viewport on the phone version, notes it elsewhere', () => {
    const html = page().replace(/<meta name="viewport"[^>]*>/, '');
    expect(find(inspectHtml(html, 'de-mobile'), 'html_no_viewport')?.level).toBe('warning');
    expect(find(inspectHtml(html, 'de-desktop'), 'html_no_viewport')?.level).toBe('note');
  });

  it('names hosts outside the list of the content host and accepts every host of the CSP', () => {
    const findings = inspectHtml(page('<script src="https://evil.example/x.js"></script><link rel="stylesheet" href="//other.example/a.css">'));
    expect(find(findings, 'html_host_not_allowed')).toEqual({ level: 'warning', code: 'html_host_not_allowed', detail: 'evil.example, other.example' });
    const allowed = ARTIFACT_CDN_HOSTS.map((host) => `<script src="https://${host}/lib@1.2.3/x.js"></script>`).join('');
    expect(codes(inspectHtml(page(allowed)))).toEqual(['no_findings']);
  });

  it('takes the allowed hosts from the same list as the CSP', () => {
    expect(ARTIFACT_CDN_HOSTS).toEqual(ARTIFACT_CDNS.map((source) => source.replace('https://', '')));
    const csp = contentHeaders('text/html; charset=utf-8', 'https://portal.test')['Content-Security-Policy'] ?? '';
    for (const host of ARTIFACT_CDN_HOSTS) expect(csp).toContain(`https://${host}`);
    // Images stay open (S-32): the report notes foreign images, the CSP does not restrict them.
    expect(csp).toContain('img-src data: blob: https:');
  });

  it('warns about files next to the page and notes URLs without a version', () => {
    const findings = inspectHtml(page('<script src="app.js"></script><script src="https://unpkg.com/lucide"></script>', '<link href="#x"><link href="data:text/css,a{}">'));
    expect(find(findings, 'html_relative_ref')).toEqual({ level: 'warning', code: 'html_relative_ref', detail: 'app.js' });
    expect(find(findings, 'html_unversioned_url')).toEqual({ level: 'note', code: 'html_unversioned_url', detail: 'https://unpkg.com/lucide' });
    expect(codes(findings)).toHaveLength(2);
  });

  it('checks @import in styles', () => {
    const findings = inspectHtml(page('', '<style>@import url("https://styles.example/x.css");</style>'));
    expect(find(findings, 'html_host_not_allowed')?.detail).toBe('styles.example');
  });

  it('warns about foreign frames, notes forms with action and foreign images with their hosts', () => {
    const findings = inspectHtml(page(
      '<iframe src="https://www.youtube.com/embed/x"></iframe><form action="/send"></form>'
      + '<img src="https://a.example/1.png"><img alt="" src="https://b.example/2.png"><img src="https://a.example/3.png">',
    ));
    expect(find(findings, 'html_foreign_iframe')).toEqual({ level: 'warning', code: 'html_foreign_iframe', detail: 'www.youtube.com' });
    expect(find(findings, 'html_form_action')).toEqual({ level: 'note', code: 'html_form_action' });
    expect(find(findings, 'html_external_images')).toEqual({ level: 'note', code: 'html_external_images', detail: 'a.example, b.example' });
    const harmless = inspectHtml(page('<iframe srcdoc="<p>x</p>"></iframe><form></form><img src="data:image/png;base64,AAAA">'));
    expect(codes(harmless)).toEqual(['no_findings']);
  });

  it('notes network calls and warns about storage and Claude functions', () => {
    const findings = inspectHtml(page("<script>fetch('/x'); new WebSocket('wss://x'); new XMLHttpRequest(); localStorage.a = 1; document.cookie; window.claude.complete('x')</script>"));
    expect(find(findings, 'html_network_call')).toEqual({ level: 'note', code: 'html_network_call', detail: 'fetch(), XMLHttpRequest, WebSocket' });
    expect(find(findings, 'html_sandbox_storage')).toEqual({ level: 'warning', code: 'html_sandbox_storage', detail: 'localStorage, document.cookie' });
    expect(find(findings, 'html_claude_api')).toEqual({ level: 'warning', code: 'html_claude_api', detail: 'window.claude' });
    expect(codes(inspectHtml(page('<script>var prefetched = refetch;</script>')))).toEqual(['no_findings']);
  });

  it('notes automatic redirects', () => {
    expect(find(inspectHtml(page('', '<meta http-equiv="refresh" content="0; url=https://x.example">')), 'html_redirect'))
      .toEqual({ level: 'note', code: 'html_redirect', detail: 'meta refresh' });
    expect(find(inspectHtml(page("<script>location.href = 'https://x.example'</script>")), 'html_redirect')?.detail).toBe('location');
    expect(find(inspectHtml(page("<script>location.replace('https://x.example')</script>")), 'html_redirect')).toBeDefined();
    expect(codes(inspectHtml(page("<script>if (location.href === 'x') { var location2 = 1; }</script>")))).toEqual(['no_findings']);
  });

  it('notes fixed widths wider than a phone only in the phone version', () => {
    const html = page('', '<style>.a{width: 960px}.b{min-width:1200px}.c{max-width:2000px}.d{width:300px}</style>');
    expect(find(inspectHtml(html, 'de-mobile'), 'html_fixed_width')).toEqual({ level: 'note', code: 'html_fixed_width', detail: '960, 1200 px' });
    expect(codes(inspectHtml(html, 'de-desktop'))).toEqual(['no_findings']);
  });

  it('keeps details short and never copies the file', () => {
    const long = `https://unpkg.com/${'a'.repeat(5000)}`;
    const many = Array.from({ length: 40 }, (_, index) => `<script src="https://host${index}.example/x.js"></script>`).join('');
    const findings = inspectHtml(page(`<script src="${long}"></script>${many}`));
    for (const finding of findings) expect((finding.detail ?? '').length).toBeLessThanOrEqual(MAX_DETAIL_LENGTH);
    expect(find(findings, 'html_host_not_allowed')?.detail).toContain('(+35)');
    expect(JSON.stringify(findings).length).toBeLessThan(1000);
  });
});

describe('content against extension', () => {
  it('detects the kind from the first bytes', () => {
    expect(detectKind(PDF)).toBe('pdf');
    expect(detectKind(PNG)).toBe('png');
    expect(detectKind(JPEG)).toBe('jpeg');
    expect(detectKind(WEBP)).toBe('webp');
    expect(detectKind(SVG)).toBe('svg');
    expect(detectKind(bytes('﻿  <!DOCTYPE HTML><p>x</p>'))).toBe('html');
    expect(detectKind(bytes('<HTML><body>x</body></HTML>'))).toBe('html');
    expect(detectKind(bytes('just words'))).toBe('text');
    expect(detectKind(binary(0, 1, 2, 3))).toBe('binary');
    expect(detectKind(new Uint8Array())).toBe('text');
  });

  it.each([
    ['a.pdf', PDF], ['a.png', PNG], ['a.jpg', JPEG], ['a.jpeg', JPEG], ['a.webp', WEBP], ['a.svg', SVG],
    ['a.html', bytes(page())], ['a.htm', bytes(page())],
  ])('accepts %s with matching content', (name, body) => {
    expect(inspect(name, body)).toEqual([{ level: 'ok', code: 'no_findings' }]);
  });

  it.each([
    ['a.pdf', PNG, 'png'], ['a.pdf', bytes(page()), 'html'], ['a.png', JPEG, 'jpeg'], ['a.jpg', PNG, 'png'],
    ['a.jpeg', WEBP, 'webp'], ['a.webp', PNG, 'png'], ['a.svg', bytes(page()), 'html'], ['a.svg', PNG, 'png'],
    ['a.svg', bytes('not an image'), 'text'], ['a.html', PDF, 'pdf'], ['a.htm', PNG, 'png'], ['a.html', binary(0, 0, 0), 'binary'],
    ['a.png', bytes('RIFF1234WAVE'), 'text'],
  ])('warns when %s holds something else', (name, body, kind) => {
    expect(inspect(name, body)).toEqual([{ level: 'warning', code: 'type_mismatch', detail: kind }]);
  });

  it('accepts a page without <html> and an inline graphic as HTML', () => {
    expect(codes(inspect('a.html', bytes('<h1>Hi</h1>')))).not.toContain('type_mismatch');
    expect(codes(inspect('a.html', bytes('<svg viewBox="0 0 1 1"></svg>')))).not.toContain('type_mismatch');
  });

  it('falls back to the file name when no content type is given', () => {
    expect(inspectFile('a.pdf', '', PNG)).toEqual([{ level: 'warning', code: 'type_mismatch', detail: 'png' }]);
  });
});

describe('SVG and PDF', () => {
  const svg = (inner: string) => bytes(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${inner}</svg>`);

  it('notes scripts, handlers and foreign references in an SVG', () => {
    const findings = inspect('a.svg', svg('<script>alert(1)</script><rect onclick="x()"/><image xlink:href="https://img.example/a.png"/>'
      + '<style>@import "https://css.example/a.css"; rect { fill: url(https://paint.example/p.svg#a) }</style>'));
    expect(findings).toEqual([
      { level: 'note', code: 'svg_script' },
      { level: 'note', code: 'svg_event_handler' },
      { level: 'note', code: 'svg_external_ref', detail: 'img.example, css.example, paint.example' },
    ]);
  });

  it('accepts a plain SVG with local references', () => {
    expect(codes(inspect('a.svg', svg('<defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use href="#g"/><text>on = off</text>')))).toEqual(['no_findings']);
  });

  it('notes JavaScript and open actions in a PDF', () => {
    const active = bytes('%PDF-1.7\n1 0 obj\n<< /OpenAction 2 0 R >>\n2 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\n%%EOF');
    expect(inspect('a.pdf', active)).toEqual([{ level: 'note', code: 'pdf_javascript' }, { level: 'note', code: 'pdf_open_action' }]);
    expect(codes(inspect('a.pdf', bytes('%PDF-1.7\n<< /OpenAction 2 0 R >>')))).toEqual(['pdf_open_action']);
    expect(codes(inspect('a.pdf', bytes('%PDF-1.7\n<< /Open /Java >>/')))).toEqual(['no_findings']);
  });
});

describe('large files', () => {
  const limit = 3000;

  function timed(run: () => Finding[]): Finding[] {
    const start = performance.now();
    const findings = run();
    expect(performance.now() - start).toBeLessThan(limit);
    return findings;
  }

  it('reads an HTML file of 25 MB quickly and still finds the last line', () => {
    const filler = `<p>${'Lorem ipsum dolor sit amet. '.repeat(40)}</p>\n`;
    const body = filler.repeat(Math.floor((MAX_FILE_BYTES - 2000) / filler.length));
    const findings = timed(() => inspectHtml(page(`${body}<script src="https://late.example/x.js"></script>`)));
    expect(findings).toEqual([{ level: 'warning', code: 'html_host_not_allowed', detail: 'late.example' }]);
  });

  it('stays linear for text built to make the search slow', () => {
    const size = MAX_FILE_BYTES - 1000;
    for (const piece of ['<img ', '<link href=', '<script\t', ' on', '@import ', 'fetch ', 'width : ', '<html lang=', '<title>   ']) {
      timed(() => inspectHtml(page(piece.repeat(Math.floor(size / piece.length)))));
    }
    timed(() => inspect('a.svg', bytes(`<svg>${' onx ='.repeat(Math.floor(size / 6))}</svg>`)));
  }, 60_000);

  it('reads binary files of 25 MB quickly', () => {
    const pdf = new Uint8Array(MAX_FILE_BYTES).fill(0x2f);
    pdf.set(PDF);
    pdf.set(bytes('/OpenAction'), MAX_FILE_BYTES - 20);
    expect(codes(timed(() => inspect('a.pdf', pdf)))).toEqual(['pdf_open_action']);
    const png = new Uint8Array(MAX_FILE_BYTES);
    png.set(PNG);
    expect(codes(timed(() => inspect('a.png', png)))).toEqual(['no_findings']);
  });
});

describe('stored report', () => {
  it('takes the worst level as verdict', () => {
    expect(worstLevel([])).toBeUndefined();
    expect(worstLevel(['ok', 'note', 'ok'])).toBe('note');
    expect(worstLevel(['note', 'warning', 'ok'])).toBe('warning');
    expect(inspectionOf([{ level: 'ok', code: 'no_findings' }], 't').verdict).toBe('ok');
    expect(inspectionOf([{ level: 'note', code: 'a' }, { level: 'warning', code: 'b' }], 't')).toEqual({
      checkedAt: 't', verdict: 'warning', findings: [{ level: 'note', code: 'a' }, { level: 'warning', code: 'b' }],
    });
  });

  it('reads stored reports and treats everything else as not inspected', () => {
    const stored = { checkedAt: '2026-12-05T10:00:00.000Z', verdict: 'note', findings: [{ level: 'note', code: 'html_no_title' }, { level: 'x', code: 'y' }, 7] };
    expect(inspectionFromRecord(JSON.parse(JSON.stringify(stored)))).toEqual({
      checkedAt: '2026-12-05T10:00:00.000Z', verdict: 'note', findings: [{ level: 'note', code: 'html_no_title' }],
    });
    for (const value of [undefined, null, 'x', {}, { checkedAt: 't', verdict: 'bad', findings: [] }, { checkedAt: 't', verdict: 'ok' }]) {
      expect(inspectionFromRecord(value)).toBeUndefined();
    }
  });
});
