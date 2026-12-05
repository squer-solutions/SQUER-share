import { contentTypeFor } from './content.js';
import { FindingList } from './findings.js';
import { hostOf, inspectHtml } from './inspectHtml.js';
import type { Finding } from './types.js';
import type { VariantKey } from './variants.js';

/**
 * The check at upload: what will the portal do with this file? Pure and fast, text search only.
 * It informs the person who uploads and never rejects a file; the protection of the portal is the
 * sandbox of the content host (domain/content.ts), not this report.
 */

/** What the first bytes of a file say it is. text: readable, but neither HTML nor SVG. */
export type DetectedKind = 'pdf' | 'png' | 'jpeg' | 'webp' | 'svg' | 'html' | 'text' | 'binary';

/** Only the head of a file decides its kind. */
const HEAD_BYTES = 4096;

function latin1(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

export function detectKind(bytes: Uint8Array): DetectedKind {
  const head = latin1(bytes.subarray(0, HEAD_BYTES));
  if (head.slice(0, 1024).includes('%PDF-')) return 'pdf';
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
  if (head.includes('\0')) return 'binary';
  const text = head.toLowerCase();
  if (text.includes('<!doctype html') || /<html[\s>]/.test(text)) return 'html';
  if (/<svg[\s>]/.test(text)) return 'svg';
  return 'text';
}

/** The kinds a content type may contain. HTML without <html> is still shown as a page, an inline SVG too. */
function expectedKinds(contentType: string): readonly DetectedKind[] {
  if (contentType.startsWith('text/html')) return ['html', 'text', 'svg'];
  if (contentType.startsWith('image/svg+xml')) return ['svg'];
  if (contentType.startsWith('application/pdf')) return ['pdf'];
  if (contentType.startsWith('image/png')) return ['png'];
  if (contentType.startsWith('image/jpeg')) return ['jpeg'];
  if (contentType.startsWith('image/webp')) return ['webp'];
  return [];
}

const SVG_EXTERNAL = /(?:\b(?:href|src)\s*=\s*["']|url\(\s*["']?|@import\s+["']?)((?:https?:)?\/\/[^"')\s>]+)/gi;

/** SVG runs in the same sandbox as HTML; active parts and foreign files are worth a look. */
function inspectSvg(text: string, report: FindingList): void {
  if (/<script\b/i.test(text)) report.add('note', 'svg_script');
  if (/\son[a-z]+\s*=\s*["']/i.test(text)) report.add('note', 'svg_event_handler');
  for (const match of text.matchAll(SVG_EXTERNAL)) {
    const host = hostOf(match[1] ?? '');
    // Namespace names such as http://www.w3.org/2000/svg are no files that get loaded.
    if (host !== '' && host !== 'www.w3.org') report.add('note', 'svg_external_ref', host);
  }
}

function matchesAt(bytes: Uint8Array, index: number, needle: string): boolean {
  if (index + needle.length > bytes.length) return false;
  for (let offset = 0; offset < needle.length; offset += 1) {
    if (bytes[index + offset] !== needle.charCodeAt(offset)) return false;
  }
  return true;
}

/**
 * Names in the plain part of a PDF that run something on opening. One pass over the bytes; names
 * inside compressed object streams stay unseen, so a PDF without this note is not proven harmless.
 */
function inspectPdf(bytes: Uint8Array, report: FindingList): void {
  let javascript = false;
  let openAction = false;
  for (let index = bytes.indexOf(0x2f); index >= 0 && !(javascript && openAction); index = bytes.indexOf(0x2f, index + 1)) {
    javascript ||= matchesAt(bytes, index, '/JavaScript');
    openAction ||= matchesAt(bytes, index, '/OpenAction');
  }
  if (javascript) report.add('note', 'pdf_javascript');
  if (openAction) report.add('note', 'pdf_open_action');
}

/**
 * Findings for one uploaded file. contentType is the type the content host will deliver (from the
 * file name, domain/content.ts); the slot is the version the file is uploaded for, when known.
 * A file without anything to report gets the single finding no_findings.
 */
export function inspectFile(fileName: string, contentType: string, bytes: Uint8Array, slot?: VariantKey): Finding[] {
  const report = new FindingList();
  const type = contentType !== '' ? contentType : contentTypeFor(fileName) ?? '';
  const expected = expectedKinds(type);
  const kind = detectKind(bytes);
  if (!expected.includes(kind)) {
    // The rules below would only describe a file that is something else.
    report.add('warning', 'type_mismatch', kind);
    return report.result();
  }
  if (type.startsWith('text/html')) inspectHtml(new TextDecoder().decode(bytes), slot, report);
  else if (type.startsWith('image/svg+xml')) inspectSvg(new TextDecoder().decode(bytes), report);
  else if (type.startsWith('application/pdf')) inspectPdf(bytes, report);
  return report.result();
}
