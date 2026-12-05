import { ARTIFACT_CDN_HOSTS } from './content.js';
import { FindingList, type FindingCode } from './findings.js';
import type { FindingLevel } from './types.js';
import { deviceOf, languageOf, type VariantKey } from './variants.js';

/**
 * Rules for HTML files, the same as skill/squer-share-export/scripts/check_export.py plus a few
 * more. Text search only, no parser. Every pass over the text is linear, so a file of 25 MB takes
 * well under a second; the shared cases in tests/fixtures/inspect keep both checks in step.
 */

/** What the sandbox of the content host takes away: [pattern, code, level, name shown as detail]. */
const FORBIDDEN: readonly (readonly [RegExp, FindingCode, FindingLevel, string])[] = [
  [/\bfetch\s*\(/, 'html_network_call', 'note', 'fetch()'],
  [/\bXMLHttpRequest\b/, 'html_network_call', 'note', 'XMLHttpRequest'],
  [/\bnew\s+WebSocket\b/, 'html_network_call', 'note', 'WebSocket'],
  [/\bEventSource\b/, 'html_network_call', 'note', 'EventSource'],
  [/\bsendBeacon\b/, 'html_network_call', 'note', 'sendBeacon'],
  [/\blocalStorage\b/, 'html_sandbox_storage', 'warning', 'localStorage'],
  [/\bsessionStorage\b/, 'html_sandbox_storage', 'warning', 'sessionStorage'],
  [/\bindexedDB\b/, 'html_sandbox_storage', 'warning', 'indexedDB'],
  [/document\.cookie/, 'html_sandbox_storage', 'warning', 'document.cookie'],
  [/window\.claude/, 'html_claude_api', 'warning', 'window.claude'],
  [/api\.anthropic\.com/, 'html_claude_api', 'warning', 'api.anthropic.com'],
];

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const CSS_IMPORT = /@import\s+(?:url\()?["']?(https?:\/\/[^"')\s]+)/gi;
const VERSIONED = /@\d|\/\d+\.\d+(\.\d+)?(\/|$)|[?&]v=\d/;
const FIXED_WIDTH = /(?<![-\w])(?:min-)?width\s*:\s*(\d{3,4})px/g;
const SCRIPT_REDIRECT = /\blocation\.(?:assign|replace)\s*\(|\blocation\.href\s*=(?!=)|\b(?:window|document|top|parent|self)\.location\s*=(?!=)/;
/** Widest phone layout the skill exports for; wider fixed widths scroll sideways. */
const PHONE_WIDTH = 430;
/** Longest opening tag that is looked at; a longer one (a huge data: URI) is cut there. */
const MAX_TAG_LENGTH = 8192;

interface Tag {
  name: string;
  source: string;
}

/**
 * The opening tags the rules look at, each up to its first ">". After a tag the search continues
 * behind it, so every character is read once however the file is built.
 */
function* openingTags(text: string): Generator<Tag> {
  const start = /<(script|link|img|iframe|form|meta|html)\b/gi;
  for (let match = start.exec(text); match !== null; match = start.exec(text)) {
    const chunk = text.slice(match.index, match.index + MAX_TAG_LENGTH);
    const end = chunk.indexOf('>');
    const source = end < 0 ? chunk : chunk.slice(0, end + 1);
    start.lastIndex = match.index + source.length;
    yield { name: (match[1] ?? '').toLowerCase(), source };
  }
}

export function hostOf(url: string): string {
  return /^(?:https?:)?\/\/([^/:?#]+)/i.exec(url)?.[1]?.toLowerCase() ?? '';
}

function checkLoadedUrl(url: string, report: FindingList): void {
  if (url.startsWith('data:') || url.startsWith('#')) return;
  if (!/^(https?:)?\/\//.test(url)) {
    report.add('warning', 'html_relative_ref', url);
    return;
  }
  const host = hostOf(url);
  if (!ARTIFACT_CDN_HOSTS.includes(host)) report.add('warning', 'html_host_not_allowed', host);
  else if (!FONT_HOSTS.includes(host) && !VERSIONED.test(url)) report.add('note', 'html_unversioned_url', url);
}

interface Seen {
  lang: string | undefined;
  charset: boolean;
  viewport: boolean;
}

function checkTag(tag: Tag, seen: Seen, report: FindingList): void {
  const { name, source } = tag;
  if (name === 'html') {
    seen.lang ??= /\blang\s*=\s*["']([a-zA-Z-]+)/i.exec(source)?.[1];
  } else if (name === 'meta') {
    if (/charset/i.test(source)) seen.charset = true;
    if (/name\s*=\s*["']viewport["'][^>]*width=device-width/i.test(source)) seen.viewport = true;
    if (/http-equiv\s*=\s*["']?refresh/i.test(source)) report.add('note', 'html_redirect', 'meta refresh');
  } else if (name === 'script' || name === 'link') {
    const url = /\b(?:src|href)\s*=\s*["']([^"']+)["']/i.exec(source)?.[1];
    if (url !== undefined) checkLoadedUrl(url, report);
  } else if (name === 'form') {
    if (/\baction\s*=/i.test(source)) report.add('note', 'html_form_action');
  } else if (name === 'iframe') {
    const url = /\bsrc\s*=\s*["'](https?:[^"']*)/i.exec(source)?.[1];
    if (url !== undefined) report.add('warning', 'html_foreign_iframe', hostOf(url));
  } else if (name === 'img') {
    const url = /\bsrc\s*=\s*["'](https?:[^"']*)/i.exec(source)?.[1];
    if (url !== undefined) report.add('note', 'html_external_images', hostOf(url));
  }
}

/** Findings for the text of an HTML file. With a slot, language and view are checked against it. */
export function inspectHtml(text: string, slot: VariantKey | undefined, report: FindingList): void {
  if (!text.trimStart().slice(0, 200).toLowerCase().startsWith('<!doctype html')) report.add('note', 'html_no_doctype');

  const seen: Seen = { lang: undefined, charset: false, viewport: false };
  for (const tag of openingTags(text)) checkTag(tag, seen, report);

  if (seen.lang === undefined) report.add('note', 'html_no_lang');
  else if (slot && seen.lang.toLowerCase().split('-')[0] !== languageOf(slot)) report.add('warning', 'html_lang_mismatch', seen.lang);
  if (!seen.charset) report.add('note', 'html_no_charset');
  // Without it a phone shows the page in desktop width, tiny.
  if (!seen.viewport) report.add(slot && deviceOf(slot) === 'mobile' ? 'warning' : 'note', 'html_no_viewport');
  if (!/<title>\s*[^\s<]/i.test(text)) report.add('note', 'html_no_title');

  for (const [pattern, code, level, name] of FORBIDDEN) {
    if (pattern.test(text)) report.add(level, code, name);
  }
  for (const match of text.matchAll(CSS_IMPORT)) {
    if (match[1] !== undefined) checkLoadedUrl(match[1], report);
  }
  if (SCRIPT_REDIRECT.test(text)) report.add('note', 'html_redirect', 'location');

  if (slot && deviceOf(slot) === 'mobile') {
    const wide = new Set<number>();
    for (const match of text.matchAll(FIXED_WIDTH)) {
      const width = Number(match[1]);
      if (width > PHONE_WIDTH) wide.add(width);
    }
    if (wide.size > 0) report.add('note', 'html_fixed_width', `${[...wide].sort((a, b) => a - b).slice(0, 8).join(', ')} px`);
  }
}
