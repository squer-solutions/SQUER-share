// Demo only: answers /.auth/me and /api/* in the browser with the real services of the API
// (api/src/services) on the in-memory store. No network request leaves the page.
import type { Clock, Ids } from '../../api/src/domain/ports.js';
import type { Principal } from '../../api/src/domain/types.js';
import { DEFAULT_INTERNAL_DOMAINS } from '../../api/src/domain/addresses.js';
import { ShareError } from '../../api/src/domain/errors.js';
import { artifactActivity, workspaceActivity } from '../../api/src/services/activity.js';
import { isDefaultExpiry } from '../../api/src/domain/expiry.js';
import * as admin from '../../api/src/services/admin.js';
import * as fileHistory from '../../api/src/services/fileHistory.js';
import { earlierFileOf } from '../../api/src/domain/fileHistory.js';
import { inspectFile } from '../../api/src/domain/inspect.js';
import { inspectionOf } from '../../api/src/domain/inspection.js';
import type { VariantKey } from '../../api/src/domain/variants.js';
import * as members from '../../api/src/services/members.js';
import { deletePerson } from '../../api/src/services/personDelete.js';
import * as trash from '../../api/src/services/trash.js';
import * as workspaces from '../../api/src/services/workspaces.js';
import { fileForTicket } from '../../api/src/services/content.js';
import { listForGuest, openArtifact } from '../../api/src/services/guest.js';
import { usersPage, type UsersQuery } from '../../api/src/services/overview.js';
import * as people from '../../api/src/services/people.js';
import { openForInternal } from '../../api/src/services/viewer.js';
import { parseVariant } from '../../api/src/domain/variants.js';
import { MemoryDirectory } from '../../api/src/store/memoryDirectory.js';
import { MemoryStore } from '../../api/src/store/memoryStore.js';
import { diagramSvg, diagramSvgEn, offerHtml, pitchHtml, workshopHtml } from './samples.js';

export type DemoRole = 'anonymous' | 'guest' | 'employee' | 'admin';

export const DEMO_ADMIN: Principal = { id: 'demo-admin', provider: 'aad', email: 'demo.admin@squer.io', roles: ['share_admin', 'employee'] };
export const DEMO_EMPLOYEE: Principal = { id: 'demo-employee', provider: 'aad', email: 'demo.mitarbeiterin@squer.io', roles: ['employee'] };
export const DEMO_GUEST: Principal = { id: 'demo-guest', provider: 'externalid', email: 'maria.huber@example.com', roles: ['guest'] };
/** An external address nothing is shared with: shows the empty list. */
export const DEMO_GUEST_EMPTY = 'neu.kontakt@example.com';
const OTHER_ADMIN: Principal = { ...DEMO_ADMIN, id: 'demo-colleague', email: 'demo.kollegin@squer.io', roles: ['employee'] };

const CONTENT_BASE = 'demo-content:';
const store = new MemoryStore();
// While the sample data is created the clock is set back (seedAt) and moves one second per reading,
// so the activity log of the demo has an order and a spread over two weeks; afterwards it is the real time.
let seedTime: number | null = null;
const clock: Clock = {
  now: () => {
    if (seedTime === null) return new Date();
    seedTime += 1000;
    return new Date(seedTime);
  },
};
const ids: Ids = {
  id: () => crypto.randomUUID(),
  token: () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join(''),
};
const deps = { store, directory: new MemoryDirectory(), clock, ids, contentBaseUrl: CONTENT_BASE };

let role: DemoRole = 'anonymous';
export function setRole(next: DemoRole): void { role = next; }
export function getRole(): DemoRole { return role; }

// The external person of the demo; the sign-in page of the demo sets the address that was typed.
let guestEmail = DEMO_GUEST.email;
export function setGuestEmail(email: string): void { guestEmail = email; }

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const encode = (text: string) => new TextEncoder().encode(text);
const seedAt = (daysAgo: number) => { seedTime = Date.now() - daysAgo * DAY; };

/**
 * An earlier file of a version with dates in the past (S-73): what an upload some days ago would
 * have left behind when it was replaced. `inspected` false stands for a file from before the report.
 */
async function earlierFile(
  artifactId: string, key: VariantKey, fileName: string, content: string,
  uploaded: { daysAgo: number; by: string }, replaced: { daysAgo: number; by: string }, inspected = true,
): Promise<void> {
  const body = encode(content);
  const contentType = fileName.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8';
  const uploadedAt = daysFromNow(-uploaded.daysAgo);
  const variant = { key, fileName, contentType, sizeBytes: body.byteLength, uploadedAt, uploadedBy: uploaded.by };
  const inspection = inspectionOf(inspectFile(fileName, contentType, body, key), uploadedAt);
  await store.putEarlierFile(
    earlierFileOf(artifactId, inspected ? { ...variant, inspection } : variant, ids.id(), daysFromNow(-replaced.daysAgo), replaced.by),
    { contentType, body },
  );
}

async function seed(): Promise<void> {
  seedAt(14);
  const pitch = await admin.createArtifact(deps, DEMO_ADMIN, {
    title: 'Pitch: Plattform-Modernisierung',
    description: 'Unser Vorschlag in drei Phasen, als interaktive Seite.',
    titleEn: 'Pitch: platform modernisation',
    descriptionEn: 'Our proposal in three phases, as an interactive page.',
  });
  await admin.uploadFile(deps, DEMO_ADMIN, pitch.id, 'de-desktop', 'pitch-de-desktop.html', encode(pitchHtml('de', false)));
  await admin.uploadFile(deps, DEMO_ADMIN, pitch.id, 'de-mobile', 'pitch-de-handy.html', encode(pitchHtml('de', true)));
  await admin.uploadFile(deps, DEMO_ADMIN, pitch.id, 'en-desktop', 'pitch-en-desktop.html', encode(pitchHtml('en', false)));
  await admin.uploadFile(deps, DEMO_ADMIN, pitch.id, 'en-mobile', 'pitch-en-mobile.html', encode(pitchHtml('en', true)));
  // Earlier files under "Bearbeiten": three drafts of the German desktop version (one with warnings,
  // one from before the report), one of the English one.
  await earlierFile(pitch.id, 'de-desktop', 'pitch-de-desktop.html', pitchHtml('de', true), { daysAgo: 6, by: OTHER_ADMIN.email }, { daysAgo: 2, by: DEMO_ADMIN.email });
  await earlierFile(pitch.id, 'de-desktop', 'pitch-entwurf.html', workshopHtml, { daysAgo: 12, by: DEMO_ADMIN.email }, { daysAgo: 6, by: OTHER_ADMIN.email });
  await earlierFile(pitch.id, 'de-desktop', 'pitch-alt.html', offerHtml, { daysAgo: 40, by: DEMO_ADMIN.email }, { daysAgo: 12, by: DEMO_ADMIN.email }, false);
  await earlierFile(pitch.id, 'en-desktop', 'pitch-en-draft.html', pitchHtml('en', true), { daysAgo: 9, by: DEMO_ADMIN.email }, { daysAgo: 2, by: DEMO_ADMIN.email });
  await members.addMember(deps, DEMO_ADMIN, pitch.id, { email: OTHER_ADMIN.email, level: 'edit' });
  const g1 = await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: DEMO_GUEST.email, expiresAt: daysFromNow(30) });
  const g2 = await admin.grantAccess(deps, OTHER_ADMIN, pitch.id, { email: 'thomas.berger@example.com', expiresAt: null });
  const g3 = await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: 'alt.kontakt@example.com', expiresAt: null });
  await admin.revokeGrant(deps, DEMO_ADMIN, pitch.id, g3.id);
  await admin.recordInvitation(deps, DEMO_ADMIN, pitch.id, g1.id);
  await admin.recordInvitation(deps, OTHER_ADMIN, pitch.id, g2.id);
  // Ends within seven days: shown as "läuft ab am …" in the user list, with "Verlängern" in the menu.
  await admin.grantAccess(deps, DEMO_ADMIN, pitch.id, { email: 'einkauf@example.com', expiresAt: daysFromNow(5) });
  await members.addMember(deps, DEMO_ADMIN, pitch.id, { email: 'demo.kollege@squer.io', level: 'share' });
  const seen = [
    [g1, DEMO_GUEST.email, 'de-desktop', 26], [g1, DEMO_GUEST.email, 'de-mobile', 3], [g2, 'thomas.berger@example.com', 'en-desktop', 50],
  ] as const;
  for (const [grant, email, variant, hoursAgo] of seen) {
    const at = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
    await store.addView({ id: ids.id(), artifactId: pitch.id, grantId: grant.id, variant, email, at });
  }

  seedAt(12);
  const offer = await admin.createArtifact(deps, OTHER_ADMIN, { title: 'Angebot – Übersicht', description: 'Zusammenfassung des Angebots.' });
  await admin.uploadFile(deps, OTHER_ADMIN, offer.id, 'de-desktop', 'angebot.html', encode(offerHtml));
  const g4 = await admin.grantAccess(deps, OTHER_ADMIN, offer.id, { email: DEMO_GUEST.email, expiresAt: null });
  await admin.recordInvitation(deps, OTHER_ADMIN, offer.id, g4.id);
  const expired = await admin.grantAccess(deps, OTHER_ADMIN, offer.id, { email: 'einkauf@example.com', expiresAt: daysFromNow(1) });
  await store.putGrant({ ...expired, expiresAt: new Date(Date.now() - 2 * DAY).toISOString() });
  const past = await admin.grantAccess(deps, OTHER_ADMIN, offer.id, { email: 'frueher.kunde@example.com', expiresAt: daysFromNow(1) });
  await store.putGrant({ ...past, expiresAt: new Date(Date.now() - 20 * DAY).toISOString() });

  seedAt(10);
  const diagram = await admin.createArtifact(deps, DEMO_ADMIN, {
    title: 'Architekturskizze', description: 'Zielbild als Grafik.', titleEn: 'Architecture sketch', descriptionEn: 'Target picture as a graphic.',
  });
  await admin.uploadFile(deps, DEMO_ADMIN, diagram.id, 'de-desktop', 'architektur.svg', encode(diagramSvg));
  await admin.uploadFile(deps, DEMO_ADMIN, diagram.id, 'en-desktop', 'architecture.svg', encode(diagramSvgEn));
  const g5 = await admin.grantAccess(deps, DEMO_ADMIN, diagram.id, { email: DEMO_GUEST.email, expiresAt: daysFromNow(21) });
  await admin.recordInvitation(deps, DEMO_ADMIN, diagram.id, g5.id);
  // Opened after the upload: no mark in the list of the external person, only "expires soon".
  await store.addView({ id: ids.id(), artifactId: diagram.id, grantId: g5.id, variant: 'de-desktop', email: DEMO_GUEST.email, at: new Date().toISOString() });

  const old = await admin.createArtifact(deps, DEMO_ADMIN, { title: 'Pitch 2025 (alte Fassung)', description: '' });
  await admin.uploadFile(deps, DEMO_ADMIN, old.id, 'de-desktop', 'pitch-2025.html', encode(offerHtml));
  await admin.grantAccess(deps, DEMO_ADMIN, old.id, { email: DEMO_GUEST.email, expiresAt: null });
  const archived = await admin.updateArtifact(deps, DEMO_ADMIN, old.id, { archived: true });
  // Uploaded before the inspection report existed: shown as "not inspected".
  await store.putArtifact({ ...archived, variants: archived.variants.map(({ inspection: _inspection, ...rest }) => rest) });

  // One example per verdict of the inspection report: the pitch is clean, the offer has notes
  // (no viewport), the workshop draft has warnings (blocked script, foreign frame, wrong file type).
  const workshop = await admin.createArtifact(deps, DEMO_ADMIN, { title: 'Workshop-Unterlagen (Entwurf)', description: 'Noch in Arbeit.' });
  await admin.uploadFile(deps, DEMO_ADMIN, workshop.id, 'de-desktop', 'workshop.html', encode(workshopHtml));
  await admin.uploadFile(deps, DEMO_ADMIN, workshop.id, 'en-desktop', 'agenda.pdf', encode(diagramSvgEn));
  await admin.createArtifact(deps, OTHER_ADMIN, { title: 'Kickoff-Folien (Entwurf)', description: '' });

  // Internal sharing and the trash, so the employee view has something to show.
  seedAt(8);
  await members.addMember(deps, DEMO_ADMIN, pitch.id, { email: DEMO_EMPLOYEE.email, level: 'read' });
  await members.addMember(deps, OTHER_ADMIN, offer.id, { email: DEMO_EMPLOYEE.email, level: 'edit' });
  const own = await admin.createArtifact(deps, DEMO_EMPLOYEE, {
    title: 'Projektbericht November', description: 'Status und nächste Schritte.', titleEn: 'Project report November', descriptionEn: '',
  });
  await admin.uploadFile(deps, DEMO_EMPLOYEE, own.id, 'de-desktop', 'bericht.html', encode(offerHtml));
  await members.addMember(deps, DEMO_EMPLOYEE, own.id, { email: OTHER_ADMIN.email, level: 'share' });
  const gone = await admin.createArtifact(deps, DEMO_EMPLOYEE, { title: 'Alter Entwurf', description: '' });
  await trash.moveToTrash(deps, DEMO_EMPLOYEE, gone.id);

  // Two workspaces with folders: one of the admin with the employee as reader, one of the employee.
  seedAt(6);
  const client = await workspaces.createWorkspace(deps, DEMO_ADMIN, 'Kunde Alpenbank');
  await workspaces.setWorkspaceMember(deps, DEMO_ADMIN, client.id, { email: OTHER_ADMIN.email, level: 'edit' });
  await workspaces.setWorkspaceMember(deps, DEMO_ADMIN, client.id, { email: DEMO_EMPLOYEE.email, level: 'read' });
  await workspaces.setWorkspaceMember(deps, DEMO_ADMIN, client.id, { email: 'max.senior@squer.io', level: 'share' });
  // External grants for this customer end after 14 days unless somebody chooses otherwise.
  await workspaces.setWorkspaceDefaultExpiry(deps, DEMO_ADMIN, client.id, 14);
  const pitchFolder = await workspaces.createFolder(deps, DEMO_ADMIN, client.id, { name: 'Pitch 2026' });
  const workshops = await workspaces.createFolder(deps, DEMO_ADMIN, client.id, { name: 'Workshops' });
  await workspaces.createFolder(deps, DEMO_ADMIN, client.id, { name: 'Workshop März', parentId: workshops.id });
  const phase2 = await admin.createArtifact(deps, DEMO_ADMIN, {
    title: 'Angebot Phase 2', description: 'Umfang und Zeitplan der zweiten Phase.', workspaceId: client.id, folderId: pitchFolder.id,
  });
  await admin.uploadFile(deps, DEMO_ADMIN, phase2.id, 'de-desktop', 'angebot-phase-2.html', encode(offerHtml));
  const g6 = await admin.grantAccess(deps, DEMO_ADMIN, phase2.id, { email: DEMO_GUEST.email, expiresAt: daysFromNow(5) });
  await admin.recordInvitation(deps, DEMO_ADMIN, phase2.id, g6.id);
  const kpi = await admin.createArtifact(deps, OTHER_ADMIN, {
    title: 'KPI-Dashboard Q4', description: '', workspaceId: client.id, folderId: pitchFolder.id,
  });
  await admin.uploadFile(deps, OTHER_ADMIN, kpi.id, 'de-desktop', 'kpi.html', encode(pitchHtml('de', false)));
  await admin.uploadFile(deps, OTHER_ADMIN, kpi.id, 'de-mobile', 'kpi-handy.html', encode(pitchHtml('de', true)));
  const target = await admin.createArtifact(deps, DEMO_ADMIN, {
    title: 'Zielbild Plattform', description: '', titleEn: 'Target picture platform', workspaceId: client.id,
  });
  await admin.uploadFile(deps, DEMO_ADMIN, target.id, 'de-desktop', 'zielbild.svg', encode(diagramSvg));
  await admin.uploadFile(deps, DEMO_ADMIN, target.id, 'en-desktop', 'target.svg', encode(diagramSvgEn));
  const agenda = await admin.createArtifact(deps, OTHER_ADMIN, {
    title: 'Agenda Workshop', description: '', workspaceId: client.id, folderId: workshops.id,
  });
  await admin.uploadFile(deps, OTHER_ADMIN, agenda.id, 'de-desktop', 'agenda.html', encode(offerHtml));

  const templates = await workspaces.createWorkspace(deps, DEMO_EMPLOYEE, 'SQUER Vorlagen');
  await workspaces.setWorkspaceMember(deps, DEMO_EMPLOYEE, templates.id, { email: DEMO_ADMIN.email, level: 'share' });
  const decks = await workspaces.createFolder(deps, DEMO_EMPLOYEE, templates.id, { name: 'Präsentationen' });
  const template = await admin.createArtifact(deps, DEMO_EMPLOYEE, {
    title: 'Vorlage Angebot', description: '', workspaceId: templates.id, folderId: decks.id,
  });
  await admin.uploadFile(deps, DEMO_EMPLOYEE, template.id, 'de-desktop', 'vorlage.html', encode(offerHtml));
  await admin.createArtifact(deps, DEMO_EMPLOYEE, { title: 'Vorlage Statusbericht (in Arbeit)', description: '', workspaceId: templates.id });

  // An entry from before internal sharing took SQUER addresses only (S-84), written past the service:
  // the page "Benutzer" marks it, and it can be removed there.
  const stored = await store.getArtifact(pitch.id);
  if (stored) {
    await store.putArtifact({
      ...stored,
      members: [...stored.members, { email: 'someone@gmail.com', level: 'read', addedAt: new Date(clock.now()).toISOString(), addedBy: OTHER_ADMIN.email }],
    });
  }

  // A few more changes for the activity log ("Aufrufe & Verlauf" of the pitch, history of the workspace).
  seedAt(4);
  await admin.updateArtifact(deps, OTHER_ADMIN, pitch.id, { titleEn: 'Pitch: platform modernisation 2027' });
  await members.changeMember(deps, DEMO_ADMIN, pitch.id, { email: 'demo.kollege@squer.io', level: 'edit' });
  await workspaces.renameWorkspace(deps, DEMO_ADMIN, client.id, 'Kunde Alpenbank AG');
  await workspaces.setWorkspaceMember(deps, OTHER_ADMIN, client.id, { email: 'max.senior@squer.io', level: 'read' });
  await workspaces.moveArtifact(deps, OTHER_ADMIN, agenda.id, { workspaceId: client.id, folderId: null });
  seedAt(2);
  await admin.updateArtifact(deps, OTHER_ADMIN, pitch.id, { titleEn: 'Pitch: platform modernisation' });
  await admin.changeExpiry(deps, DEMO_ADMIN, pitch.id, g1.id, daysFromNow(60));
  await admin.updateArtifact(deps, DEMO_ADMIN, pitch.id, { archived: true });
  await admin.updateArtifact(deps, DEMO_ADMIN, pitch.id, { archived: false });
  await workspaces.renameWorkspace(deps, DEMO_ADMIN, client.id, 'Kunde Alpenbank');
  await workspaces.setWorkspaceMember(deps, DEMO_ADMIN, client.id, { email: 'max.senior@squer.io', level: 'share' });
  await workspaces.moveArtifact(deps, OTHER_ADMIN, agenda.id, { workspaceId: client.id, folderId: workshops.id });
  // Replaced an hour ago, after the last opening: the external person sees "Aktualisiert".
  seedAt(0.04);
  await admin.uploadFile(deps, OTHER_ADMIN, pitch.id, 'en-mobile', 'pitch-en-mobile-v2.html', encode(pitchHtml('en', true)));
}

const ready = seed().finally(() => { seedTime = null; });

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
  if (role === 'guest') return { ...DEMO_GUEST, id: `demo-guest-${guestEmail}`, email: guestEmail };
  if (role === 'admin') return DEMO_ADMIN;
  if (role === 'employee') return DEMO_EMPLOYEE;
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
const optionalId = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
const levelOf = (value: unknown) => (value === 'edit' ? 'edit' as const : value === 'share' ? 'share' as const : 'read' as const);

/** ?limit=&after= of the activity log; the services clamp the limit. */
function activityPageOf(url: URL): { limit: number | undefined; after: string | undefined } {
  const limit = Number(url.searchParams.get('limit'));
  return { limit: Number.isFinite(limit) && limit > 0 ? limit : undefined, after: url.searchParams.get('after') ?? undefined };
}

/** /api/manage/workspaces…: the sidebar, workspaces, their members and folders. */
async function workspaceRoute(method: string, url: URL, me: Principal, body: Record<string, unknown>): Promise<Response> {
  const [id, sub, folderId] = url.pathname.replace(/^\/api\/manage\/workspaces\/?/, '').split('/');
  if (!id) {
    if (method === 'GET') return respond(200, await workspaces.sidebar(deps, me));
    return respond(201, await workspaces.createWorkspace(deps, me, str(body.name)));
  }
  if (!sub) {
    if (method === 'DELETE') { await workspaces.deleteWorkspace(deps, me, id); return respond(200, { deleted: true }); }
    if ('defaultExpiry' in body) {
      // Matches the contract of the real API: days, "unlimited" or null; anything else is refused there.
      const value = isDefaultExpiry(body.defaultExpiry) ? body.defaultExpiry : 0;
      return respond(200, await workspaces.setWorkspaceDefaultExpiry(deps, me, id, value));
    }
    return respond(200, await workspaces.renameWorkspace(deps, me, id, str(body.name)));
  }
  if (sub === 'members') {
    if (method === 'DELETE') return respond(200, await workspaces.removeWorkspaceMember(deps, me, id, url.searchParams.get('email') ?? ''));
    return respond(200, await workspaces.setWorkspaceMember(deps, me, id, { email: str(body.email), level: levelOf(body.level) }));
  }
  if (sub === 'folders' && !folderId) {
    return respond(201, await workspaces.createFolder(deps, me, id, { name: str(body.name), parentId: optionalId(body.parentId) }));
  }
  if (sub === 'folders' && folderId) {
    if (method === 'DELETE') { await workspaces.deleteFolder(deps, me, id, folderId); return respond(200, { deleted: true }); }
    return respond(200, await workspaces.updateFolder(deps, me, id, folderId, {
      name: typeof body.name === 'string' ? body.name : undefined,
      parentId: 'parentId' in body ? optionalId(body.parentId) : undefined,
    }));
  }
  if (sub === 'activity') return respond(200, await workspaceActivity(deps, me, id, activityPageOf(url)));
  return respond(404, { error: 'not_found' });
}

/** Search text, limit and cursor as the real routes read them (contracts/schemas.ts); the services clamp the limit. */
function pageOf(read: (name: string) => unknown): { q: string | undefined; limit: number | undefined; cursor: string | undefined } {
  const limit = Number(read('limit') ?? Number.NaN);
  return {
    q: str(read('q')).trim() || undefined,
    limit: Number.isFinite(limit) ? limit : undefined,
    cursor: str(read('cursor')) || undefined,
  };
}

function usersQueryOf(body: Record<string, unknown>): UsersQuery {
  const { kind, status } = body;
  return {
    ...pageOf((name) => body[name]),
    kind: kind === 'external' || kind === 'internal' ? kind : 'all',
    status: status === 'active' || status === 'expired' || status === 'revoked' ? status : undefined,
  };
}

// Matches the zod defaults of the real API; the demo skips the schema check.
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
      const body = await readBody(init);
      const language = body.language === 'en' ? 'en' : 'de';
      const device = body.device === 'mobile' ? 'mobile' : 'desktop';
      const opened = await openArtifact(deps, me, open[1], { language, device });
      return respond(200, { ...opened, contentUrl: await resolveContent(opened.contentUrl) });
    }
  }

  if (path.startsWith('/api/manage/')) {
    if (me.provider !== 'aad' || !(me.roles.includes('share_admin') || me.roles.includes('employee'))) return respond(403, { error: 'forbidden' });
    const body = await readBody(init);
    if (path === '/api/manage/settings') return respond(200, { internalDomains: DEFAULT_INTERNAL_DOMAINS });
    if (path === '/api/manage/overview/users') return respond(200, await usersPage(store, clock, me, method === 'POST' ? usersQueryOf(body) : {}));
    if (path === '/api/manage/people/revoke') return respond(200, await people.revokeAllGrants(deps, me, str(body.email)));
    if (path === '/api/manage/people/expiry') return respond(200, await people.changeAllExpiries(deps, me, str(body.email), expiry(body.expiresAt)));
    if (path === '/api/manage/people/extend') return respond(200, await people.extendExpiring(deps, me, str(body.email), body.days === 90 ? 90 : 30));
    if (path === '/api/manage/people/delete') return respond(200, await deletePerson(deps, me, str(body.email)));
    if (path === '/api/manage/people/remove-member') return respond(200, await people.removeFromAll(deps, me, str(body.email)));
    if (path === '/api/manage/trash') return respond(200, { items: await trash.listTrash(deps, me) });
    if (path.startsWith('/api/manage/workspaces')) return workspaceRoute(method, url, me, body);
    if (path === '/api/manage/artifacts') {
      const filter = url.searchParams.get('filter');
      const workspaceId = url.searchParams.get('workspace');
      const wanted: admin.ListPlace = workspaceId
        ? { workspaceId, folderId: optionalId(url.searchParams.get('folder')) }
        : filter === 'mine' || filter === 'shared' ? filter : 'all';
      if (method === 'GET') {
        const sort = url.searchParams.get('sort') === 'title' ? 'title' as const : 'updated' as const;
        return respond(200, await admin.listArtifactsPage(deps, me, wanted, { ...pageOf((name) => url.searchParams.get(name)), sort }));
      }
      return respond(201, await admin.createArtifact(deps, me, {
        title: str(body.title), description: str(body.description), titleEn: str(body.titleEn), descriptionEn: str(body.descriptionEn),
        workspaceId: optionalId(body.workspaceId), folderId: optionalId(body.folderId),
      }));
    }
    const parts = path.replace('/api/manage/artifacts/', '').split('/');
    const [id = '', sub, grantId, tail] = parts;
    if (parts.length === 1) {
      if (method === 'GET') return respond(200, await admin.artifactDetails(deps, me, id));
      return respond(200, await admin.updateArtifact(deps, me, id, body));
    }
    if (sub === 'trash') {
      return respond(200, method === 'DELETE' ? await trash.restoreFromTrash(deps, me, id) : await trash.moveToTrash(deps, me, id));
    }
    if (sub === 'activity') return respond(200, await artifactActivity(deps, me, id, activityPageOf(url)));
    if (sub === 'owner') return respond(200, await admin.changeOwner(deps, me, id, str(body.email)));
    if (sub === 'place') {
      return respond(200, await workspaces.moveArtifact(deps, me, id, { workspaceId: optionalId(body.workspaceId), folderId: optionalId(body.folderId) }));
    }
    if (sub === 'members') {
      if (method === 'DELETE') return respond(200, await members.removeMember(deps, me, id, url.searchParams.get('email') ?? ''));
      const member = { email: str(body.email), level: levelOf(body.level) };
      if (method === 'PATCH') return respond(200, await members.changeMember(deps, me, id, member));
      return respond(200, await members.addMember(deps, me, id, member));
    }
    if (sub === 'file-history') {
      if (!grantId) return respond(200, { items: await fileHistory.listEarlierFiles(deps, me, id) });
      if (tail === 'restore') return respond(200, await fileHistory.restoreEarlierFile(deps, me, id, grantId));
      if (tail === 'preview') {
        const preview = await fileHistory.previewEarlierFile(deps, me, id, grantId);
        return respond(200, { ...preview, contentUrl: await resolveContent(preview.contentUrl) });
      }
    }
    const variant = parseVariant(sub === 'variants' ? grantId : url.searchParams.get('variant'));
    if (sub === 'file' && init?.body instanceof Blob && variant) {
      const bytes = new Uint8Array(await init.body.arrayBuffer());
      return respond(200, await admin.uploadFile(deps, me, id, variant, url.searchParams.get('name') ?? '', bytes));
    }
    if (sub === 'variants' && variant) return respond(200, await admin.removeVariant(deps, me, id, variant));
    if (sub === 'open') {
      const opened = await openForInternal(deps, me, id, { language: body.language === 'en' ? 'en' : 'de', device: body.device === 'mobile' ? 'mobile' : 'desktop' });
      return respond(200, { ...opened, contentUrl: await resolveContent(opened.contentUrl) });
    }
    if (sub === 'preview' && variant) {
      return respond(200, { contentUrl: await resolveContent(await admin.previewTicket(deps, me, id, variant)) });
    }
    if (sub === 'grants' && !grantId) {
      return respond(201, await admin.grantAccess(deps, me, id, { email: str(body.email), expiresAt: 'expiresAt' in body ? expiry(body.expiresAt) : undefined }));
    }
    if (sub === 'grants' && grantId && tail === 'invitations') return respond(201, await admin.recordInvitation(deps, me, id, grantId));
    if (sub === 'grants' && grantId && method === 'DELETE') return respond(200, await admin.revokeGrant(deps, me, id, grantId));
    if (sub === 'grants' && grantId) return respond(200, await admin.changeExpiry(deps, me, id, grantId, expiry(body.expiresAt)));
  }
  return respond(404, { error: 'not_found' });
}

export function installMockApi(): void {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'https://demo.invalid');
    try {
      return await route((init?.method ?? 'GET').toUpperCase(), url, init);
    } catch (error) {
      if (error instanceof ShareError) {
        const status = error.code === 'not_found' ? 404 : error.code === 'forbidden' ? 403 : 400;
        return respond(status, { error: error.code, ...(error.reason ? { reason: error.reason } : {}) });
      }
      return respond(500, { error: 'internal' });
    }
  };
}
