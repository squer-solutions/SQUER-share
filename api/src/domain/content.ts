/** Rules for the files that may be shared and how the content host delivers them. */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** A ticket must be redeemed for the first time within one minute after it was issued (S-31). */
export const TICKET_REDEEM_WINDOW_MS = 60 * 1000;

/**
 * After the first delivery the ticket stays usable for this long, because browsers load PDFs with
 * several range requests and some ask twice. After that it counts as unknown.
 */
export const TICKET_GRACE_MS = 20 * 1000;

/**
 * fresh: never used and still within its redeem window, the next delivery marks it as used.
 * grace: used before, within the grace period after the first delivery. dead: nothing is delivered.
 */
export type TicketState = 'fresh' | 'grace' | 'dead';

export function ticketState(ticket: { expiresAt: string; firstUsedAt: string | null }, now: Date): TicketState {
  if (ticket.firstUsedAt === null) return now.getTime() < new Date(ticket.expiresAt).getTime() ? 'fresh' : 'dead';
  const firstUsed = new Date(ticket.firstUsedAt).getTime();
  // NaN (a damaged record) compares false and ends as dead.
  return now.getTime() < firstUsed + TICKET_GRACE_MS ? 'grace' : 'dead';
}

/**
 * True for a top-level navigation, i.e. the ticket URL typed or pasted into the address bar or opened
 * as a link (Sec-Fetch-Dest: document). The content host only delivers into a frame of the portal.
 * The browser sets the header and page scripts cannot change it; browsers that do not send it and
 * every other destination (iframe, embed, object, empty ...) pass on to the ticket check.
 */
export function isDirectNavigation(secFetchDest: string | null | undefined): boolean {
  return (secFetchDest ?? '').trim().toLowerCase() === 'document';
}

const ALLOWED_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/** Content type derived from the file name; the browser's claim is never trusted. */
export function contentTypeFor(fileName: string): string | undefined {
  return ALLOWED_TYPES[extensionOf(fileName)];
}

/** Active content (HTML, SVG) runs in a sandbox with an opaque origin. */
export function needsSandbox(contentType: string): boolean {
  return contentType.startsWith('text/html') || contentType.startsWith('image/svg+xml');
}

export function safeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[^\w.\- ]/g, '_').trim();
  return cleaned.slice(0, 120) || 'datei';
}

/** CDNs that Claude artifacts load scripts, styles and fonts from. */
export const ARTIFACT_CDNS = [
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
  'https://cdn.tailwindcss.com',
  'https://code.jquery.com',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
];

/**
 * Host names of ARTIFACT_CDNS. The inspection at upload (domain/inspectHtml.ts) reports scripts and
 * styles from any other host, because the CSP below blocks them: one list feeds both.
 */
export const ARTIFACT_CDN_HOSTS: readonly string[] = ARTIFACT_CDNS.map((source) => new URL(source).host);

/**
 * Headers of a delivered file. HTML and SVG get the CSP sandbox directive without allow-same-origin,
 * so even when opened directly the page has an opaque origin, cannot read cookies or call any API with
 * credentials, and cannot send data anywhere (connect-src 'none'). Only the portal may frame it.
 */
export function contentHeaders(contentType: string, portalOrigin: string): Record<string, string> {
  const common: Record<string, string> = {
    'Content-Type': contentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
  if (!needsSandbox(contentType)) {
    return { ...common, 'Content-Security-Policy': `frame-ancestors ${portalOrigin}` };
  }
  const sources = ARTIFACT_CDNS.join(' ');
  const csp = [
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads',
    `default-src 'none'`,
    `script-src 'unsafe-inline' 'unsafe-eval' ${sources}`,
    `style-src 'unsafe-inline' ${sources}`,
    `font-src data: ${sources}`,
    `img-src data: blob: https:`,
    `media-src data: blob: https:`,
    `connect-src 'none'`,
    `form-action 'none'`,
    `base-uri 'none'`,
    `frame-ancestors ${portalOrigin}`,
  ].join('; ');
  return { ...common, 'Content-Security-Policy': csp };
}

const NOTICE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const NOTICE_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export interface NoticePage {
  headers: Record<string, string>;
  body: string;
}

/**
 * Bilingual page without script that leads back to the portal. It can appear inside the frame of
 * the portal (frame-ancestors), so the link opens in a new tab instead of loading the portal into its
 * own frame.
 */
function noticePage(portalOrigin: string, german: string, english: string): NoticePage {
  const link = portalOrigin === '' ? '/' : `${portalOrigin}/`;
  const ancestors = portalOrigin === '' ? "'none'" : portalOrigin;
  const body = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>SQUER Share</title>
<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6f8;color:#2c3747}
main{max-width:28rem;padding:2rem;text-align:center}a{color:#0b7fb3;font-weight:600}p{line-height:1.5}</style></head>
<body><main><p>${german}</p>
<p lang="en">${english}</p>
<p><a href="${link}" target="_blank" rel="noopener noreferrer">SQUER Share</a></p></main></body></html>`;
  return {
    headers: { ...NOTICE_HEADERS, 'Content-Security-Policy': `${NOTICE_CSP}; frame-ancestors ${ancestors}` },
    body,
  };
}

/**
 * Page for a ticket that is unknown, was not redeemed in time or is used up, e.g. after a reload of
 * the frame: the person needs a way back to the portal.
 */
export function expiredPage(portalOrigin: string): NoticePage {
  return noticePage(
    portalOrigin,
    'Dieser Link ist abgelaufen oder nicht mehr gültig. Bitte öffne den Inhalt erneut über das Portal.',
    'This link has expired or is no longer valid. Please open the content again from the portal.',
  );
}

/** Page for a ticket URL opened directly in the address bar; nothing is delivered there (S-31). */
export function portalOnlyPage(portalOrigin: string): NoticePage {
  return noticePage(
    portalOrigin,
    'Dieser Inhalt lässt sich nicht direkt aufrufen. Bitte öffne das Artefakt über das Portal.',
    'This content cannot be opened directly. Please open the artifact from the portal.',
  );
}
