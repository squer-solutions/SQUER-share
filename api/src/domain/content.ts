/** Rules for the files that may be shared and how the content host delivers them. */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Ten minutes: long enough to read and reload, short enough that a copied link is useless. */
export const TICKET_LIFETIME_MS = 10 * 60 * 1000;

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

/**
 * Page for an unknown or expired ticket, e.g. after a reload more than ten minutes later: artifacts
 * open in their own window, so the person needs a way back to the portal. Bilingual, no script.
 */
export function expiredPage(portalOrigin: string): { headers: Record<string, string>; body: string } {
  const link = portalOrigin === '' ? '/' : `${portalOrigin}/`;
  const body = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>SQUER Share</title>
<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6f8;color:#2c3747}
main{max-width:28rem;padding:2rem;text-align:center}a{color:#0b7fb3;font-weight:600}p{line-height:1.5}</style></head>
<body><main><p>Dieser Link ist abgelaufen oder nicht mehr gültig. Bitte öffne den Inhalt erneut über das Portal.</p>
<p lang="en">This link has expired or is no longer valid. Please open the content again from the portal.</p>
<p><a href="${link}">SQUER Share</a></p></main></body></html>`;
  return {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
    body,
  };
}
