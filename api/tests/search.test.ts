import { describe, expect, it } from 'vitest';
import { artifactListQuery, usersQuery } from '../src/contracts/schemas.js';
import { ShareError } from '../src/domain/errors.js';
import { clampPageSize, decodeCursor, encodeCursor, MAX_PAGE_SIZE, paginate, type Position } from '../src/domain/paging.js';
import { matchesSearch, normalizeText, searchTerms } from '../src/domain/search.js';
import type { Principal } from '../src/domain/types.js';
import { handleRpc, parseRpc } from '../src/mcp/protocol.js';
import * as adminService from '../src/services/admin.js';
import { addMember } from '../src/services/members.js';
import { usersPage } from '../src/services/overview.js';
import { moveToTrash } from '../src/services/trash.js';
import * as ws from '../src/services/workspaces.js';
import { admin, colleague, employee, guest, outsider, setup } from './helpers.js';

const html = new TextEncoder().encode('<p>x</p>');

describe('search: normalising and matching', () => {
  it('ignores case and diacritics', () => {
    expect(normalizeText('Überblick ÄÖÜ Café Straße ŁÓDŹ')).toBe('uberblick aou cafe strasse łodz');
    expect(normalizeText('ｆｕｌｌ ﬁn')).toBe('full fin');
    // Composed and decomposed forms of the same letter are equal.
    expect(normalizeText('über')).toBe(normalizeText('über'));
  });

  it('splits a search text into words and drops blanks', () => {
    expect(searchTerms('  Pitch   MÜNCHEN ')).toEqual(['pitch', 'munchen']);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms(undefined)).toEqual([]);
    expect(searchTerms('   ')).toEqual([]);
  });

  it('finds umlauts typed with, without and as two letters', () => {
    const fields = ['Angebot für Müller', 'Offer', '', 'größe.de-desktop.html'];
    for (const query of ['müller', 'muller', 'mueller', 'MÜLLER', 'fur', 'fuer', 'grosse', 'groesse', 'größe', 'DE-DESKTOP']) {
      expect(matchesSearch(searchTerms(query), fields), query).toBe(true);
    }
    expect(matchesSearch(searchTerms('meier'), fields)).toBe(false);
  });

  it('needs every word, in any field, and never matches across fields', () => {
    const fields = ['Pitch Wien', 'Pitch Vienna', 'Quartalszahlen', ''];
    expect(matchesSearch(searchTerms('vienna quartal'), fields)).toBe(true);
    expect(matchesSearch(searchTerms('vienna berlin'), fields)).toBe(false);
    expect(matchesSearch(searchTerms('wienpitch'), fields)).toBe(false);
    expect(matchesSearch([], [])).toBe(true);
  });
});

describe('paging: cursor', () => {
  interface Row { id: string; at: string }
  const at = (row: Row): Position => ({ key: row.at, id: row.id });
  const rows = (count: number): Row[] => Array.from({ length: count }, (_, index) => ({ id: `r${String(index).padStart(2, '0')}`, at: `2026-01-${String(index + 1).padStart(2, '0')}` }));
  const all = <T>(list: readonly T[], position: (row: T) => Position, limit: number, direction: 'asc' | 'desc' = 'desc') => {
    const seen: T[] = [];
    let cursor: string | undefined;
    do {
      const page = paginate(list, position, 'updated', direction, { limit, cursor });
      seen.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return seen;
  };

  it('walks through every row exactly once, in order', () => {
    const list = rows(7);
    expect(all(list, at, 3).map((row) => row.id)).toEqual(['r06', 'r05', 'r04', 'r03', 'r02', 'r01', 'r00']);
    expect(all(list, at, 3, 'asc').map((row) => row.id)).toEqual(['r00', 'r01', 'r02', 'r03', 'r04', 'r05', 'r06']);
    expect(paginate(list, at, 'updated', 'desc', { limit: 3 })).toMatchObject({ total: 7 });
    expect(paginate(list, at, 'updated', 'desc', { limit: 7 }).nextCursor).toBeNull();
    expect(paginate(list, at, 'updated', 'desc', {})).toMatchObject({ nextCursor: null, total: 7 });
    expect(paginate([], at, 'updated', 'desc', { limit: 3 })).toEqual({ items: [], nextCursor: null, total: 0 });
  });

  it('orders rows with the same sort value by id, so none is lost or repeated', () => {
    const same = ['c', 'a', 'e', 'b', 'd'].map((id) => ({ id, at: '2026-01-01' }));
    expect(all(same, at, 2).map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('stays stable when rows appear or vanish between two pages', () => {
    const list = rows(6);
    const first = paginate(list, at, 'updated', 'desc', { limit: 2 });
    expect(first.items.map((row) => row.id)).toEqual(['r05', 'r04']);
    // A newer row appears, the last row of the first page and one later row vanish.
    const changed = [{ id: 'new', at: '2026-02-01' }, ...list.filter((row) => row.id !== 'r04' && row.id !== 'r02')];
    const second = paginate(changed, at, 'updated', 'desc', { limit: 2, cursor: first.nextCursor ?? '' });
    expect(second.items.map((row) => row.id)).toEqual(['r03', 'r01']);
    const third = paginate(changed, at, 'updated', 'desc', { limit: 2, cursor: second.nextCursor ?? '' });
    expect(third.items.map((row) => row.id)).toEqual(['r00']);
    expect(third.nextCursor).toBeNull();
  });

  it('rejects a damaged cursor and one of another sort order', () => {
    const cursor = encodeCursor('updated', { key: 'Übersicht ✓', id: 'x' });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor('updated', cursor)).toEqual({ key: 'Übersicht ✓', id: 'x' });
    expect(() => decodeCursor('title', cursor)).toThrow(ShareError);
    for (const bad of ['', '%%%', 'abc', encodeCursor('updated', { key: 'a', id: 'b' }).slice(2), btoa('[1,2,3]'), btoa('{"a":1}')]) {
      expect(() => decodeCursor('updated', bad), bad).toThrow(ShareError);
    }
  });

  it('keeps the page size within its bounds', () => {
    expect(clampPageSize(0)).toBe(1);
    expect(clampPageSize(10_000)).toBe(MAX_PAGE_SIZE);
    expect(clampPageSize(2.9)).toBe(2);
    expect(paginate(rows(3), at, 'updated', 'desc', { limit: -5 }).items).toHaveLength(1);
  });

  it('reads the query parameters of the routes', () => {
    expect(artifactListQuery.parse({})).toEqual({ sort: 'updated' });
    expect(artifactListQuery.parse({ q: '  Pitch ', limit: '25', cursor: 'abc', sort: 'title', filter: 'all' }))
      .toEqual({ q: 'Pitch', limit: 25, cursor: 'abc', sort: 'title' });
    for (const bad of [{ limit: '0' }, { limit: '201' }, { limit: 'x' }, { sort: 'views' }, { q: 'x'.repeat(201) }, { cursor: '' }]) {
      expect(artifactListQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(usersQuery.parse({ kind: 'external', status: 'expired', limit: '5' })).toEqual({ kind: 'external', status: 'expired', limit: 5 });
    expect(usersQuery.safeParse({ kind: 'guest' }).success).toBe(false);
    expect(usersQuery.safeParse({ status: 'expiring' }).success).toBe(false);
  });
});

/**
 * ben (colleague) owns the workspace "Kunde Müller" with the folder "Angebote" and, below it,
 * "2026". Artifacts, all with "Pitch" in the title:
 * - "Pitch Top" at the top level of the workspace
 * - "Pitch Angebot" in "Angebote", "Pitch Jahresplan" in "Angebote › 2026"
 * - "Pitch Privat Ben" in ben's private space
 * - "Pitch Geteilt" in ben's private space, shared with eva (read)
 * - "Pitch Eva" in eva's private space
 * - "Pitch Geheim" in olaf's private space
 * - "Pitch Papierkorb" of eva, in the trash
 */
async function world(evaInWorkspace = false) {
  const deps = setup();
  const titles = new Map<string, string>();
  const make = async (owner: Principal, title: string, place: { workspaceId?: string; folderId?: string } = {}, description = '') => {
    deps.advance(1000);
    const created = await adminService.createArtifact(deps, owner, { title, description, ...place });
    titles.set(created.id, title);
    return created;
  };
  const space = await ws.createWorkspace(deps, colleague, 'Kunde Müller');
  const offers = await ws.createFolder(deps, colleague, space.id, { name: 'Angebote' });
  const year = await ws.createFolder(deps, colleague, space.id, { name: '2026', parentId: offers.id });
  if (evaInWorkspace) await ws.setWorkspaceMember(deps, colleague, space.id, { email: employee.email, level: 'read' });
  const top = await make(colleague, 'Pitch Top', { workspaceId: space.id });
  const offer = await make(colleague, 'Pitch Angebot', { workspaceId: space.id, folderId: offers.id });
  const plan = await make(colleague, 'Pitch Jahresplan', { workspaceId: space.id, folderId: year.id });
  const benPrivate = await make(colleague, 'Pitch Privat Ben');
  const shared = await make(colleague, 'Pitch Geteilt');
  await addMember(deps, colleague, shared.id, { email: employee.email, level: 'read' });
  const own = await make(employee, 'Pitch Eva', {}, 'Größenvergleich für den Vorstand');
  const secret = await make(outsider, 'Pitch Geheim');
  const trashed = await make(employee, 'Pitch Papierkorb');
  await moveToTrash(deps, employee, trashed.id);
  const search = async (who: Principal, place: adminService.ListPlace, options: adminService.ListOptions = {}) => {
    const page = await adminService.listArtifactsPage(deps, who, place, options);
    return { ...page, titles: page.items.map((item) => item.title) };
  };
  return { deps, space, offers, year, top, offer, plan, benPrivate, shared, own, secret, trashed, search, titles };
}

describe('artifact search: rights', () => {
  it('finds and counts only what the person may view: employee, workspace member, admin', async () => {
    const outside = await world(false);
    const eva = await outside.search(employee, 'all', { q: 'pitch', limit: 50 });
    expect(eva.titles).toEqual(['Pitch Eva', 'Pitch Geteilt']);
    expect(eva.total).toBe(2);

    const inside = await world(true);
    const member = await inside.search(employee, 'all', { q: 'pitch', limit: 50 });
    expect(member.titles).toEqual(['Pitch Eva', 'Pitch Geteilt', 'Pitch Jahresplan', 'Pitch Angebot', 'Pitch Top']);
    expect(member.total).toBe(5);

    const everything = await inside.search(admin, 'all', { q: 'pitch', limit: 50 });
    expect(everything.titles).toEqual(['Pitch Geheim', 'Pitch Eva', 'Pitch Geteilt', 'Pitch Privat Ben', 'Pitch Jahresplan', 'Pitch Angebot', 'Pitch Top']);
    expect(everything.total).toBe(7);

    // An external person never gets anything, whatever is asked.
    expect(await inside.search(guest, 'all', { q: 'pitch' })).toMatchObject({ items: [], total: 0, nextCursor: null });
  });

  it('gives the same total and no cursor to rows of others, also page by page', async () => {
    const { search } = await world(false);
    const first = await search(employee, 'all', { q: 'pitch', limit: 1 });
    expect(first).toMatchObject({ titles: ['Pitch Eva'], total: 2 });
    const second = await search(employee, 'all', { q: 'pitch', limit: 1, cursor: first.nextCursor ?? '' });
    expect(second).toMatchObject({ titles: ['Pitch Geteilt'], total: 2, nextCursor: null });
    // The title of a hidden artifact as search text gives nothing, as if it did not exist.
    expect(await search(employee, 'all', { q: 'geheim' })).toMatchObject({ items: [], total: 0 });
    expect(await search(employee, 'all', { q: 'jahresplan' })).toMatchObject({ items: [], total: 0 });
  });

  it('answers not_found for a search in a workspace the person does not belong to', async () => {
    const { search, space, deps } = await world(false);
    await expect(search(employee, { workspaceId: space.id, folderId: null }, { q: 'pitch' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(search(outsider, { workspaceId: space.id, folderId: null })).rejects.toMatchObject({ code: 'not_found' });
    await expect(adminService.listArtifactsPage(deps, employee, { workspaceId: deps.ids.id(), folderId: null }, { q: 'x' }))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('never finds what lies in the trash', async () => {
    const { search } = await world(true);
    expect((await search(employee, 'all', { q: 'papierkorb' })).total).toBe(0);
    expect((await search(admin, 'all', { q: 'papierkorb' })).total).toBe(0);
  });
});

describe('artifact search: scope, place and order', () => {
  it('searches a whole workspace, or a folder with everything below it', async () => {
    const { search, space, offers, year } = await world(true);
    const here = { workspaceId: space.id, folderId: null };
    // Without a search text: exactly one level, as before.
    expect((await search(employee, here)).titles).toEqual(['Pitch Top']);
    expect((await search(employee, { ...here, folderId: offers.id })).titles).toEqual(['Pitch Angebot']);
    // With a search text: everything below.
    expect((await search(employee, here, { q: 'pitch' })).titles).toEqual(['Pitch Jahresplan', 'Pitch Angebot', 'Pitch Top']);
    expect((await search(employee, { ...here, folderId: offers.id }, { q: 'pitch' })).titles).toEqual(['Pitch Jahresplan', 'Pitch Angebot']);
    expect((await search(employee, { ...here, folderId: year.id }, { q: 'pitch' })).titles).toEqual(['Pitch Jahresplan']);
    // Nothing from outside the workspace, also not the person's own artifacts.
    expect((await search(employee, here, { q: 'eva' })).total).toBe(0);
  });

  it('keeps the filters "mine" and "shared" while searching', async () => {
    const { search } = await world(true);
    expect((await search(employee, 'mine', { q: 'pitch' })).titles).toEqual(['Pitch Eva']);
    expect((await search(employee, 'shared', { q: 'pitch' })).titles).toEqual(['Pitch Geteilt']);
  });

  it('returns the place of every hit: workspace and folder path, null in a private space', async () => {
    const { search, space } = await world(true);
    const hits = await search(employee, 'all', { q: 'pitch' });
    const places = Object.fromEntries(hits.items.map((item) => [item.title, item.place]));
    expect(places['Pitch Jahresplan']).toEqual({ workspaceId: space.id, workspaceName: 'Kunde Müller', folders: ['Angebote', '2026'] });
    expect(places['Pitch Angebot']).toEqual({ workspaceId: space.id, workspaceName: 'Kunde Müller', folders: ['Angebote'] });
    expect(places['Pitch Top']).toEqual({ workspaceId: space.id, workspaceName: 'Kunde Müller', folders: [] });
    expect(places['Pitch Eva']).toBeNull();
    expect(places['Pitch Geteilt']).toBeNull();
  });

  it('searches descriptions, English texts and file names, ignoring case and diacritics', async () => {
    const { search, deps, own, shared } = await world(false);
    await adminService.updateArtifact(deps, colleague, shared.id, { titleEn: 'Shared deck', descriptionEn: 'Quarterly figures' });
    await adminService.uploadFile(deps, employee, own.id, 'de-desktop', 'Vorstand-Zahlen.de-desktop.html', html);
    for (const q of ['GROSSENVERGLEICH', 'größenvergleich vorstand', 'vorstand-zahlen', 'ZAHLEN.de-desktop']) {
      expect((await search(employee, 'all', { q })).titles, q).toEqual(['Pitch Eva']);
    }
    expect((await search(employee, 'all', { q: 'deck' })).titles).toEqual(['Pitch Geteilt']);
    expect((await search(employee, 'all', { q: 'quarterly FIGURES' })).titles).toEqual(['Pitch Geteilt']);
    expect((await search(employee, 'all', { q: 'pitch deck vorstand' })).total).toBe(0);
  });

  it('sorts by last change or by title and pages through both', async () => {
    const { search, deps, top } = await world(true);
    expect((await search(admin, 'all', { sort: 'title' })).titles).toEqual(
      ['Pitch Angebot', 'Pitch Eva', 'Pitch Geheim', 'Pitch Geteilt', 'Pitch Jahresplan', 'Pitch Privat Ben', 'Pitch Top']);
    const first = await search(admin, 'all', { sort: 'title', limit: 3 });
    const second = await search(admin, 'all', { sort: 'title', limit: 3, cursor: first.nextCursor ?? '' });
    expect([...first.titles, ...second.titles]).toEqual(['Pitch Angebot', 'Pitch Eva', 'Pitch Geheim', 'Pitch Geteilt', 'Pitch Jahresplan', 'Pitch Privat Ben']);
    await expect(search(admin, 'all', { limit: 3, cursor: first.nextCursor ?? '' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(search(admin, 'all', { limit: 3, cursor: 'nonsense' })).rejects.toMatchObject({ code: 'invalid' });
    // A change moves the artifact to the front of the default order.
    deps.advance(1000);
    await adminService.updateArtifact(deps, colleague, top.id, { description: 'neu' });
    expect((await search(admin, 'all', { limit: 1 })).titles).toEqual(['Pitch Top']);
  });

  it('keeps the list without parameters as it was and can leave out deactivated artifacts', async () => {
    const { deps, search, own } = await world(false);
    const plain = await adminService.listArtifacts(deps, employee);
    expect(plain.map((item) => item.title)).toEqual(['Pitch Eva', 'Pitch Geteilt']);
    expect(plain[0]).toMatchObject({ activeGrants: 0, grants: 0, views: 0, access: { view: true, owner: true } });
    await adminService.updateArtifact(deps, employee, own.id, { archived: true });
    expect((await search(employee, 'all', { includeArchived: false })).titles).toEqual(['Pitch Geteilt']);
    expect((await search(employee, 'all')).total).toBe(2);
  });
});

describe('users page: search, filters and pages', () => {
  const DAY = 24 * 60 * 60 * 1000;

  /** eva owns "Angebot Müller" (kunde active, alt expired) and "Workshop" (weg revoked, ben member). olaf owns "Geheim" (fremd). */
  async function people() {
    const deps = setup();
    const offer = await adminService.createArtifact(deps, employee, { title: 'Angebot Müller', description: '', titleEn: 'Offer' });
    const workshop = await adminService.createArtifact(deps, employee, { title: 'Workshop', description: '' });
    const hidden = await adminService.createArtifact(deps, outsider, { title: 'Geheim', description: '' });
    const soon = new Date(deps.clock.now().getTime() + DAY).toISOString();
    await adminService.grantAccess(deps, employee, offer.id, { email: 'kunde@example.com', expiresAt: null });
    await adminService.grantAccess(deps, employee, offer.id, { email: 'alt@example.com', expiresAt: soon });
    const gone = await adminService.grantAccess(deps, employee, workshop.id, { email: 'weg@example.com', expiresAt: null });
    await adminService.revokeGrant(deps, employee, workshop.id, gone.id);
    await addMember(deps, employee, workshop.id, { email: colleague.email, level: 'read' });
    await adminService.grantAccess(deps, outsider, hidden.id, { email: 'fremd@example.com', expiresAt: null });
    deps.advance(2 * DAY);
    const page = async (who: Principal, query: Parameters<typeof usersPage>[3] = {}) => {
      const result = await usersPage(deps.store, deps.clock, who, query);
      return { ...result, emails: result.items.map((person) => person.email) };
    };
    return { deps, page };
  }

  it('shows and counts only people of artifacts the viewer may see', async () => {
    const { page } = await people();
    const eva = await page(employee);
    expect(eva.emails).toEqual(['alt@example.com', 'ben@squer.io', 'eva@squer.io', 'kunde@example.com', 'weg@example.com']);
    expect(eva).toMatchObject({ total: 5, counts: { all: 5, external: 3, internal: 2 }, nextCursor: null });
    // Neither the stranger nor olaf's artifact can be found or counted.
    expect(await page(employee, { q: 'fremd' })).toMatchObject({ items: [], total: 0, counts: { all: 0, external: 0, internal: 0 } });
    expect(await page(employee, { q: 'geheim' })).toMatchObject({ items: [], total: 0 });
    expect((await page(admin, { q: 'geheim' })).emails).toEqual(['fremd@example.com', 'olaf@squer.io']);
    expect((await page(admin)).counts).toEqual({ all: 7, external: 4, internal: 3 });
    // ben sees only the artifact he is a member of.
    expect((await page(colleague)).emails).toEqual(['ben@squer.io', 'eva@squer.io', 'weg@example.com']);
    expect(await page(guest)).toMatchObject({ items: [], total: 0 });
  });

  it('searches address and artifact titles and filters by kind and status', async () => {
    const { page } = await people();
    expect((await page(employee, { q: 'KUNDE' })).emails).toEqual(['kunde@example.com']);
    expect((await page(employee, { q: 'mueller' })).emails).toEqual(['alt@example.com', 'eva@squer.io', 'kunde@example.com']);
    expect((await page(employee, { q: 'offer', kind: 'external' })).emails).toEqual(['alt@example.com', 'kunde@example.com']);
    expect((await page(employee, { q: 'offer', kind: 'internal' })).emails).toEqual(['eva@squer.io']);
    // The numbers of the switch follow search and status, not the chosen kind.
    expect(await page(employee, { q: 'offer', kind: 'internal' })).toMatchObject({ total: 1, counts: { all: 3, external: 2, internal: 1 } });
    expect((await page(employee, { status: 'expired' })).emails).toEqual(['alt@example.com']);
    expect((await page(employee, { status: 'revoked' })).emails).toEqual(['weg@example.com']);
    expect((await page(employee, { status: 'active', kind: 'external' })).emails).toEqual(['kunde@example.com']);
    expect((await page(employee, { status: 'active' })).counts).toEqual({ all: 3, external: 1, internal: 2 });
  });

  it('pages by address with a stable cursor', async () => {
    const { page } = await people();
    const first = await page(employee, { limit: 2 });
    expect(first).toMatchObject({ emails: ['alt@example.com', 'ben@squer.io'], total: 5 });
    const second = await page(employee, { limit: 2, cursor: first.nextCursor ?? '' });
    expect(second.emails).toEqual(['eva@squer.io', 'kunde@example.com']);
    const third = await page(employee, { limit: 2, cursor: second.nextCursor ?? '' });
    expect(third).toMatchObject({ emails: ['weg@example.com'], nextCursor: null });
    await expect(page(employee, { cursor: 'nonsense' })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('connector: list_artifacts with query, limit and cursor', () => {
  const rpc = (args: Record<string, unknown>) => parseRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_artifacts', arguments: args } });

  async function call(deps: Awaited<ReturnType<typeof world>>['deps'], who: Principal, args: Record<string, unknown>) {
    const message = rpc(args);
    if (!message) throw new Error('no message');
    const answer = await handleRpc(deps, who, message);
    const result = answer && 'result' in answer ? (answer.result as { content: { text: string }[]; isError: boolean }) : undefined;
    return { isError: result?.isError, data: result && !result.isError ? JSON.parse(result.content[0]?.text ?? 'null') as unknown : undefined };
  }
  interface Paged { items: { title: string; place: unknown }[]; nextCursor: string | null; total: number }

  it('keeps the plain list without the new parameters', async () => {
    const { deps } = await world(true);
    const plain = await call(deps, employee, {});
    expect(Array.isArray(plain.data)).toBe(true);
    expect((plain.data as { title: string }[]).map((item) => item.title)).toEqual(['Pitch Eva', 'Pitch Geteilt', 'Pitch Jahresplan', 'Pitch Angebot', 'Pitch Top']);
    expect((await call(deps, employee, { filter: 'mine' })).data).toHaveLength(1);
  });

  it('searches with the rights of the person and pages with the cursor', async () => {
    const { deps, space, own } = await world(true);
    const first = (await call(deps, employee, { query: 'PITCH', limit: 2 })).data as Paged;
    expect(first.items.map((item) => item.title)).toEqual(['Pitch Eva', 'Pitch Geteilt']);
    expect(first.total).toBe(5);
    const second = (await call(deps, employee, { query: 'PITCH', limit: 2, cursor: first.nextCursor })).data as Paged;
    expect(second.items.map((item) => item.title)).toEqual(['Pitch Jahresplan', 'Pitch Angebot']);
    expect(second.items[0]?.place).toEqual({ workspaceId: space.id, workspaceName: 'Kunde Müller', folders: ['Angebote', '2026'] });

    const inWorkspace = (await call(deps, employee, { query: 'jahres', workspaceId: space.id })).data as Paged;
    expect(inWorkspace).toMatchObject({ total: 1, nextCursor: null });
    // olaf is not in the workspace and sees neither the hits nor their number.
    expect((await call(deps, outsider, { query: 'pitch' })).data).toMatchObject({ total: 1, items: [{ title: 'Pitch Geheim' }] });
    expect((await call(deps, outsider, { query: 'pitch', workspaceId: space.id })).isError).toBe(true);

    await adminService.updateArtifact(deps, employee, own.id, { archived: true });
    expect(((await call(deps, employee, { query: 'eva' })).data as Paged).total).toBe(0);
    expect(((await call(deps, employee, { query: 'eva', includeDeactivated: true })).data as Paged).total).toBe(1);
    expect((await call(deps, employee, { limit: 500 })).isError).toBe(true);
    expect((await call(deps, employee, { cursor: 'nonsense' })).isError).toBe(true);
  });
});
