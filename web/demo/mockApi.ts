// Demo only: answers /.auth/me and /api/* in the browser with the real services of the API
// (api/src/services) on the in-memory store. No network request leaves the page.
import type { Clock, Ids } from '../../api/src/domain/ports.js';
import type { Principal } from '../../api/src/domain/types.js';
import { ShareError } from '../../api/src/domain/errors.js';
import * as admin from '../../api/src/services/admin.js';
import { fileForTicket } from '../../api/src/services/content.js';
import { listForGuest, openArtifact } from '../../api/src/services/guest.js';
import { MemoryStore } from '../../api/src/store/memoryStore.js';
import { diagramSvg, offerHtml, pitchHtml } from './samples.js';

export type DemoRole = 'anonymous' | 'guest' | 'admin';

export const DEMO_ADMIN: Principal = { id: 'demo-admin', provider: 'aad', email: 'demo.admin@squer.io', roles: ['share_admin'] };
export const DEMO_GUEST: Principal = { id: 'demo-guest', provider: 'externalid', email: 'maria.huber@example.com', roles: ['guest'] };
const OTHER_ADMIN: Principal = { ...DEMO_ADMIN, email: 'demo.kollegin@squer.io' };

const CONTENT_BASE = 'demo-content:';
const store = new MemoryStore();
const clock: Clock = { now: () => new Date() };
const ids: Ids = {
  id: () => crypto.randomUUID(),
  token: () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(''),
};
const deps = { store, clock, ids, contentBaseUrl: CONTENT_BASE };

let role: DemoRole = 'anonymous';
export function setRole(next: DemoRole): void { role = next; }
export function getRole(): DemoRole { return role; }

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const encode = (text: string) => new TextEncoder().encode(text);

async function seed(): Promise<void> {
  const pitch = await admin.createArtifact(deps, DEMO_ADMIN, {
    title: 'Pitch: Plattform-Modernisierung',
    description: 'Unser Vorschlag in drei Phasen, als interaktive Seite.',
  });
  await admin.uploadFile(deps, DEMO_ADMIN, pitch.id, 'pitch-plattform.html', encode(pitchHtml));
  const g1 = await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: DEMO_GUEST.email, expiresAt: daysFromNow(30) });
  const g2 = await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: 'thomas.berger@example.com', expiresAt: null });
  const g3 = await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: 'alt.kontakt@example.com', expiresAt: null });
  await admin.revokeGrant(deps, DEMO_ADMIN, pitch.id, g3.id);
  await admin.recordInvitation(deps, DEMO_ADMIN, pitch.id, g1.id);
  await admin.recordInvitation(deps, DEMO_ADMIN, pitch.id, g2.id);
  for (const [grant, email, hoursAgo] of [[g1, DEMO_GUEST.email, 26], [g1, DEMO_GUEST.email, 3], [g2, 'thomas.berger@example.com', 50]] as const) {
    await store.addView({ id: ids.id(), artifactId: pitch.id, grantId: grant.id, email, at: new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString() });
  }

  const offer = await admin.createArtifact(deps, OTHER_ADMIN, { title: 'Angebot – Übersicht', description: 'Zusammenfassung des Angebots.' });
  await admin.uploadFile(deps, OTHER_ADMIN, offer.id, 'angebot.html', encode(offerHtml));
  await admin.grantAccess(deps, OTHER_ADMIN, offer.id, { email: DEMO_GUEST.email, expiresAt: null });
  const expired = await admin.grantAccess(deps, OTHER_ADMIN, offer.id, { email: 'einkauf@example.com', expiresAt: daysFromNow(1) });
  await store.putGrant({ ...expired, expiresAt: new Date(Date.now() - 2 * DAY).toISOString() });

  const diagram = await admin.createArtifact(deps, DEMO_ADMIN, { title: 'Architekturskizze', description: 'Zielbild als Grafik.' });
  await admin.uploadFile(deps, DEMO_ADMIN, diagram.id, 'architektur.svg', encode(diagramSvg));
  await admin.grantAccess(deps, DEMO_ADMIN, diagram.id, { email: DEMO_GUEST.email, expiresAt: daysFromNow(7) });

  const old = await admin.createArtifact(deps, DEMO_ADMIN, { title: 'Pitch 2025 (alte Fassung)', description: '' });
  await admin.uploadFile(deps, DEMO_ADMIN, old.id, 'pitch-2025.html', encode(offerHtml));
  await admin.grantAccess(deps, DEMO_ADMIN, old.id, { email: DEMO_GUEST.email, expiresAt: null });
  await admin.updateArtifact(deps, DEMO_ADMIN, old.id, { archived: true });

  await admin.createArtifact(deps, DEMO_ADMIN, { title: 'Workshop-Unterlagen (Entwurf)', description: '' });
}

const ready = seed();

function bytesToDataUrl(contentType: string, body: Uint8Array): string {
  let binary = '';
  for (const byte of body) binary += String.fromCharCode(byte);
  return `data:${contentType.split(';')[0]};base64,${btoa(binary)}`;
}

/** The content host, played in the browser: ticket → data URL, through the real ticket check. */
async function resolveContent(url: string): Promise<string> {
  const file = await fileForTicket(store, clock, url.slice(`${CONTENT_BASE}/api/content/`.length));
  return file ? bytesToDataUrl(file.contentType, file.body) : 'about:blank';
}

function principal(): Principal | null {
  if (role === 'guest') return DEMO_GUEST;
  if (role === 'admin') return DEMO_ADMIN;
  return null;
}

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function readBody(init?: RequestInit): Promise<Record<string, unknown>> {
  if (typeof init?.body !== 'string') return {};
  const parsed: unknown = JSON.parse(init.body);
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const expiry = (value: unknown) => (typeof value === 'string' ? value : null);

async function route(method: string, url: URL, init?: RequestInit): Promise<Response> {
  await ready;
  const path = url.pathname;
  const me = principal();
  if (path === '/.auth/me') {
    return respond(200, { clientPrincipal: me && { identityProvider: me.provider, userDetails: me.email, userRoles: ['authenticated', ...me.roles] } });
  }
  if (!me) return respond(401, { error: 'unauthenticated' });

  if (path.startsWith('/api/me/')) {
    if (!me.roles.includes('guest')) return respond(403, { error: 'forbidden' });
    if (path === '/api/me/artifacts') return respond(200, { items: await listForGuest(deps, me) });
    const open = /^\/api\/me\/artifacts\/([^/]+)\/open$/.exec(path);
    if (open?.[1]) {
      const opened = await openArtifact(deps, me, open[1]);
      return respond(200, { ...opened, contentUrl: await resolveContent(opened.contentUrl) });
    }
  }

  if (path.startsWith('/api/admin/')) {
    if (!me.roles.includes('share_admin')) return respond(403, { error: 'forbidden' });
    const body = await readBody(init);
    if (path === '/api/admin/artifacts') {
      if (method === 'GET') return respond(200, { items: await admin.listArtifacts(deps) });
      return respond(201, await admin.createArtifact(deps, me, { title: str(body.title), description: str(body.description) }));
    }
    const parts = path.replace('/api/admin/artifacts/', '').split('/');
    const [id = '', sub, grantId, tail] = parts;
    if (parts.length === 1) {
      if (method === 'GET') return respond(200, await admin.artifactDetails(deps, id));
      return respond(200, await admin.updateArtifact(deps, me, id, body));
    }
    if (sub === 'file' && init?.body instanceof Blob) {
      const bytes = new Uint8Array(await init.body.arrayBuffer());
      return respond(200, await admin.uploadFile(deps, me, id, url.searchParams.get('name') ?? '', bytes));
    }
    if (sub === 'preview') {
      return respond(200, { contentUrl: await resolveContent(await admin.previewTicket(deps, me, id)) });
    }
    if (sub === 'grants' && !grantId) {
      return respond(201, await admin.grantAccess(deps, me, id, { email: str(body.email), expiresAt: expiry(body.expiresAt) }));
    }
    if (sub === 'grants' && grantId && tail === 'invitations') return respond(201, await admin.recordInvitation(deps, me, id, grantId));
    if (sub === 'grants' && grantId && method === 'DELETE') return respond(200, await admin.revokeGrant(deps, me, id, grantId));
    if (sub === 'grants' && grantId) return respond(200, await admin.changeExpiry(deps, id, grantId, expiry(body.expiresAt)));
  }
  return respond(404, { error: 'not_found' });
}

export function installMockApi(): void {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'https://demo.invalid');
    try {
      return await route((init?.method ?? 'GET').toUpperCase(), url, init);
    } catch (error) {
      if (error instanceof ShareError) return respond(error.code === 'not_found' ? 404 : 400, { error: error.code });
      return respond(500, { error: 'internal' });
    }
  };
}
