import type { FindingCode } from '../domain/findings.js';
import type { FindingLevel, Inspection } from '../domain/types.js';

/**
 * The findings of the inspection in plain English for Claude, which passes them on to the person in
 * their language. The portal has its own texts per code (web/src/i18n, keys finding_<code>).
 */
const TEXTS: Record<FindingCode, string> = {
  no_findings: 'Nothing to report.',
  type_mismatch: 'The content does not match the file extension; the portal delivers it by its extension, so it will probably not be shown. Detected content',
  html_no_doctype: 'The page does not start with <!doctype html>; browsers may lay it out differently.',
  html_no_lang: 'The <html> tag has no lang attribute.',
  html_lang_mismatch: 'The language of the page does not match the version it was uploaded for. Language of the page',
  html_no_charset: 'No <meta charset> found.',
  html_no_viewport: 'No viewport meta tag with width=device-width; on a phone the page appears tiny.',
  html_no_title: 'The <title> is missing or empty.',
  html_network_call: 'The page calls the network; connections to the outside are blocked in the portal, so this data will be missing. Found',
  html_sandbox_storage: 'The page uses browser storage that is not available in the sandbox of the portal; scripts may stop there. Found',
  html_claude_api: 'The page uses Claude functions that do not exist in the portal. Found',
  html_relative_ref: 'The page refers to a separate file that does not exist in the portal; embed it into the file. Reference',
  html_host_not_allowed: 'Scripts or styles from this host are blocked in the portal (only the known CDNs are allowed). Host',
  html_unversioned_url: 'A library is loaded without an exact version and may change later. URL',
  html_form_action: 'A form with an action; the portal does not submit anything.',
  html_foreign_iframe: 'An embedded foreign page (<iframe>) is blocked in the portal. Host',
  html_external_images: 'Images are loaded from other servers; they are shown, but can disappear and tell that server about each view. Hosts',
  html_fixed_width: 'Fixed widths wider than a phone in the mobile version; the page may scroll sideways. Widths',
  html_redirect: 'The page redirects on its own. Found',
  svg_script: 'The SVG contains a script; it runs only inside the sandbox of the portal.',
  svg_event_handler: 'The SVG contains event handlers (on...); they run only inside the sandbox of the portal.',
  svg_external_ref: 'The SVG refers to files on other servers; these may not load. Hosts',
  pdf_javascript: 'The PDF contains JavaScript; most viewers ignore or ask about it.',
  pdf_open_action: 'The PDF runs an action when opened.',
};

function isKnown(code: string): code is FindingCode {
  return code in TEXTS;
}

export interface ReportLine {
  level: FindingLevel;
  code: string;
  message: string;
}

export interface UploadReport {
  verdict: FindingLevel;
  summary: string;
  findings: ReportLine[];
}

const SUMMARY: Record<FindingLevel, string> = {
  ok: 'Inspection: nothing to report.',
  note: 'Inspection: notes to look at. Nothing was blocked; the file is stored.',
  warning: 'Inspection: warnings, the portal will probably not show the file as intended. Nothing was blocked; the file is stored. Tell the person and offer to fix the file and upload it again.',
};

/** The stored inspection as text Claude can show: one sentence per finding, the detail appended. */
export function uploadReport(inspection: Inspection): UploadReport {
  return {
    verdict: inspection.verdict,
    summary: SUMMARY[inspection.verdict],
    findings: inspection.findings.map((finding): ReportLine => {
      const text = isKnown(finding.code) ? TEXTS[finding.code] : finding.code;
      const message = finding.detail === undefined ? text : `${text}: ${finding.detail}`;
      return { level: finding.level, code: finding.code, message };
    }),
  };
}
