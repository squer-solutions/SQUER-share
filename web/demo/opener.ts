// Demo only: the demo is one file without a server, so the new window gets the content written in
// directly instead of loading a portal page that redirects to the content host.
import { adminApi, guestApi } from '../src/lib/api.js';
import { parseRoute } from '../src/lib/routes.js';
import { detectDevice, deviceOf } from '../src/lib/variants.js';

/** fetch is answered by the mock API in the demo, so data URLs are decoded by hand. */
function htmlOf(url: string): string | undefined {
  if (!url.startsWith('data:text/html')) return undefined;
  const comma = url.indexOf(',');
  const meta = url.slice(0, comma);
  const data = url.slice(comma + 1);
  if (!meta.endsWith(';base64')) return decodeURIComponent(data);
  return new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)));
}

function escapeAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

async function contentFor(path: string, width: number): Promise<{ url: string; mobile: boolean } | undefined> {
  const route = parseRoute(path);
  if (route.page === 'opening') {
    const opened = await guestApi.open(route.id, route.language, detectDevice(width));
    return { url: opened.contentUrl, mobile: deviceOf(opened.variant) === 'mobile' };
  }
  if (route.page === 'adminPreview') {
    const { contentUrl } = await adminApi.preview(route.id, route.variant);
    return { url: contentUrl, mobile: deviceOf(route.variant) === 'mobile' };
  }
  return undefined;
}

// The blank new window has no viewport meta tag yet (phones report 980 px), so the opener's width decides.
async function render(win: Window, path: string): Promise<void> {
  const content = await contentFor(path, window.innerWidth);
  if (!content) return;
  const html = htmlOf(content.url);
  const framed = content.mobile && detectDevice() === 'desktop';
  const source = html !== undefined ? `srcdoc="${escapeAttribute(html)}"` : `src="${escapeAttribute(content.url)}"`;
  win.document.open();
  if (html !== undefined && !framed) {
    win.document.write(html);
  } else {
    const size = framed
      ? 'width:390px;height:min(780px,calc(100vh - 48px));border:10px solid #2c3747;border-radius:28px'
      : 'width:100vw;height:100vh;border:0';
    win.document.write(`<!doctype html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#eef0f3">
<iframe ${source} style="${size};background:#fff"></iframe></body>`);
  }
  win.document.close();
}

/** Where popups are blocked (e.g. a sandboxed preview of this file), a full-screen layer stands in for the window. */
async function overlay(path: string): Promise<void> {
  const content = await contentFor(path, window.innerWidth);
  if (!content) return;
  const html = htmlOf(content.url);
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;z-index:1000;background:#eef0f3;display:grid;place-items:center';
  const frame = document.createElement('iframe');
  if (html !== undefined) frame.srcdoc = html; else frame.src = content.url;
  const framed = content.mobile && detectDevice() === 'desktop';
  frame.style.cssText = framed
    ? 'width:390px;height:min(780px,calc(100vh - 48px));border:10px solid #2c3747;border-radius:28px;background:#fff'
    : 'width:100vw;height:100vh;border:0;background:#fff';
  const close = document.createElement('button');
  close.textContent = '✕ Fenster schließen (Demo)';
  close.style.cssText = 'position:fixed;top:8px;right:8px;z-index:1001;padding:6px 10px;font:12px sans-serif;background:#2c3747;color:#fff;border:0;border-radius:3px;cursor:pointer;opacity:.85';
  close.onclick = () => { layer.remove(); close.remove(); };
  layer.append(frame);
  document.body.append(layer, close);
}

export function openInNewWindow(path: string): void {
  let win: Window | null = null;
  try { win = window.open('', '_blank'); } catch { win = null; }
  if (!win) { void overlay(path); return; }
  win.document.write('<p style="font-family:sans-serif;padding:2rem">Wird geöffnet …</p>');
  void render(win, path);
}
