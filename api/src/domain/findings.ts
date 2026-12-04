import { shortDetail } from './inspection.js';
import type { Finding, FindingLevel } from './types.js';

/**
 * Every code the inspection can report. Stable: the web app has one text per code
 * (web/src/i18n, keys finding_<code>), the connector one in mcp/findingTexts.ts, and
 * tests/fixtures/inspect/expected.json names them. The codes starting with html_ up to
 * html_fixed_width mirror the rules of skill/squer-share-export/scripts/check_export.py.
 */
export const FINDING_CODES = [
  'no_findings',
  'type_mismatch',
  'html_no_doctype',
  'html_no_lang',
  'html_lang_mismatch',
  'html_no_charset',
  'html_no_viewport',
  'html_no_title',
  'html_network_call',
  'html_sandbox_storage',
  'html_claude_api',
  'html_relative_ref',
  'html_host_not_allowed',
  'html_unversioned_url',
  'html_form_action',
  'html_foreign_iframe',
  'html_external_images',
  'html_fixed_width',
  'html_redirect',
  'svg_script',
  'svg_event_handler',
  'svg_external_ref',
  'pdf_javascript',
  'pdf_open_action',
] as const;

export type FindingCode = (typeof FINDING_CODES)[number];

/** Most distinct values named in one detail; the rest is counted. */
const MAX_DETAIL_VALUES = 5;

/** Collects at most one finding per code; repeated hits only add their detail (host, URL ...). */
export class FindingList {
  private readonly items = new Map<FindingCode, { level: FindingLevel; details: Set<string> }>();

  add(level: FindingLevel, code: FindingCode, detail?: string): void {
    const item = this.items.get(code) ?? { level, details: new Set<string>() };
    if (detail !== undefined && detail !== '') item.details.add(detail);
    this.items.set(code, item);
  }

  /** Warnings first, then notes, each in the order of the first hit; without any hit the single finding no_findings. */
  result(): Finding[] {
    if (this.items.size === 0) return [{ level: 'ok', code: 'no_findings' }];
    const sorted = [...this.items].sort(([, a], [, b]) => Number(b.level === 'warning') - Number(a.level === 'warning'));
    return sorted.map(([code, item]): Finding => {
      if (item.details.size === 0) return { level: item.level, code };
      const values = [...item.details];
      const shown = values.slice(0, MAX_DETAIL_VALUES).map((value) => shortDetail(value).slice(0, 80)).join(', ');
      const more = values.length > MAX_DETAIL_VALUES ? ` (+${values.length - MAX_DETAIL_VALUES})` : '';
      return { level: item.level, code, detail: shortDetail(`${shown}${more}`) };
    });
  }
}
