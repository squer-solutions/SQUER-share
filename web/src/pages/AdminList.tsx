import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatars } from '../components/Avatars.js';
import { Icon } from '../components/Icon.js';
import { Menu, type MenuItem } from '../components/Menu.js';
import { useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { artifactPath, displayName, folderTargets, folderTrail, mayMove, placePath, type Place } from '../lib/places.js';
import { portalUrl } from '../lib/portal.js';
import { navigate } from '../lib/router.js';
import { viewerPath } from '../lib/routes.js';
import { PAGE_SIZE, placeLabel, reloadSize, useDebounced } from '../lib/search.js';
import {
  isAdmin, type ArtifactHit, type ArtifactSort, type ArtifactSummary, type FolderView, type Me, type Page, type Sidebar as SidebarData,
} from '../lib/types.js';
import { ArtifactMove } from './ArtifactMove.js';
import { ArtifactRows } from './ArtifactRows.js';
import { MoveDialog, type MoveTarget } from './MoveDialog.js';
import { NameDialog } from './NameDialog.js';
import { Sidebar } from './Sidebar.js';
import { Trash } from './Trash.js';
import { UploadDialog } from './UploadDialog.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

export { ACCEPT } from '../lib/variants.js';

type Dialog =
  | { kind: 'upload' | 'export' | 'newFolder' | 'newWorkspace' | 'renameWorkspace' | 'shareWorkspace' }
  | { kind: 'renameFolder' | 'moveFolder'; folder: FolderView }
  | { kind: 'moveArtifact'; item: ArtifactSummary };

const TOP = '';
const SORTS: readonly ArtifactSort[] = ['updated', 'title'];

/** What is typed into the search field belongs to one place; in another place the field is empty again. */
interface Typed {
  path: string;
  text: string;
  /** Search everything the person may see instead of the place shown. */
  everywhere: boolean;
}

/** The rows loaded so far, with the request they answer. */
interface Loaded extends Page<ArtifactHit> {
  key: string;
}

/**
 * The artifact area (S-43): the sidebar with workspaces, private space, shared, all and trash on
 * the left; on the right the artifacts of the chosen place. A click on a row opens the preview;
 * everything else is in the row's menu, which offers only what the person may do. The API checks
 * every action again. The API also searches, sorts and pages (S-79, S-80): the field asks it when
 * typing pauses, "Mehr laden" fetches the next page. In a workspace the search covers the whole
 * workspace; "Überall" covers everything the person may see.
 */
export function AdminList({ place, me }: { place: Place; me: Me }) {
  const { t } = useI18n();
  const admin = isAdmin(me);
  const [side, setSide] = useState<SidebarData | null>(null);
  const [list, setList] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState<Typed>({ path: '', text: '', everywhere: false });
  const [sort, setSort] = useState<ArtifactSort>('updated');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [version, setVersion] = useState(0);
  const path = placePath(place);
  const workspaceId = place.kind === 'workspace' ? place.workspaceId : null;
  const folderId = place.kind === 'workspace' ? place.folderId : null;

  const query = typed.path === path ? typed.text : '';
  const search = useDebounced(query.trim());
  const everywhere = typed.path === path && typed.everywhere && search !== '' && place.kind !== 'all';
  // With a search text a workspace is searched as a whole, from every folder of it.
  const scope = everywhere || place.kind === 'trash' ? 'all' as const
    : place.kind === 'workspace' ? { workspaceId: place.workspaceId, folderId: search === '' ? place.folderId : null }
      : place.kind;
  const key = JSON.stringify([path, scope, search, sort]);
  const shown = list?.key === key ? list : null;
  const latest = useRef({ rows: 0 });
  latest.current = { rows: shown?.items.length ?? 0 };

  const reload = useCallback(() => setVersion((count) => count + 1), []);

  useEffect(() => {
    let current = true;
    adminApi.sidebar().then((data) => { if (current) setSide(data); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [path, version]);

  useEffect(() => {
    let current = true;
    setFailed(false);
    setMore('idle');
    if (place.kind === 'trash') return undefined;
    // After a change the rows shown are loaded again, as many as there were.
    adminApi.page({ place: scope, q: search, sort, limit: reloadSize(latest.current.rows) })
      .then((data) => { if (current) setList({ ...data, key }); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
    // The key describes place, scope, search text and order completely.
  }, [key, version]);

  useEffect(() => { setNotice(null); }, [path]);

  async function loadMore(from: Loaded) {
    if (from.nextCursor === null) return;
    setMore('loading');
    try {
      const next = await adminApi.page({ place: scope, q: search, sort, limit: PAGE_SIZE, cursor: from.nextCursor });
      // Dropped when the list was loaded anew in the meantime.
      setList((now) => (now === from ? { ...next, items: [...from.items, ...next.items], key: from.key } : now));
      setMore('idle');
    } catch {
      setMore('failed');
    }
  }

  const workspace = side?.workspaces.find((item) => item.id === workspaceId);
  const trail = workspace ? folderTrail(workspace.folders, folderId) : [];
  const folder = trail[trail.length - 1];
  const mayEdit = workspace?.level === 'edit';
  const placeName = place.kind === 'workspace' ? folder?.name ?? workspace?.name ?? '' : t(`place_${place.kind}`);
  const targetLabel = workspace ? [workspace.name, ...trail.map((item) => item.name)].join(' › ') : t('place_mine');
  // New artifacts go where the list is; from "shared" and "all" into the own private space.
  const target = workspace ? { workspaceId: workspace.id, folderId } : { workspaceId: null, folderId: null };
  const mayAdd = place.kind !== 'trash' && (place.kind !== 'workspace' || mayEdit);

  async function act(action: () => Promise<unknown>, failure: 'error' | 'folderDeleteFailed' = 'error'): Promise<void> {
    setNotice(null);
    try {
      await action();
    } catch {
      setNotice({ text: t(failure), ok: false });
    }
    reload();
  }

  async function copyLink(id: string) {
    const link = portalUrl(viewerPath(id));
    try {
      await navigator.clipboard.writeText(link);
      setNotice({ text: t('detailLinkCopied', { link }), ok: true });
    } catch {
      setNotice({ text: t('detailLinkManual', { link }), ok: false });
    }
  }

  function artifactMenu(item: ArtifactSummary): MenuItem[] {
    const { access } = item;
    const menu: MenuItem[] = [{ label: t('menuOpen'), icon: 'eye', run: () => navigate(artifactPath(item.id)) }];
    if (access.edit) menu.push({ label: t('menuEdit'), icon: 'edit', run: () => navigate(artifactPath(item.id, 'edit')) });
    if (access.share) menu.push({ label: t('menuShare'), icon: 'people', run: () => navigate(artifactPath(item.id, 'share')) });
    menu.push({ label: t('detailCopyLink'), icon: 'link', run: () => { void copyLink(item.id); } });
    if (mayMove(item, access.edit, side?.workspaces ?? [])) {
      menu.push({ label: t('menuMove'), icon: 'move', separated: true, run: () => setDialog({ kind: 'moveArtifact', item }) });
    }
    if (access.edit) {
      menu.push(item.archivedAt
        ? { label: t('menuActivate'), icon: 'play', run: () => { void act(() => adminApi.update(item.id, { archived: false })); } }
        : { label: t('menuDeactivate'), icon: 'pause', hint: t('menuDeactivateHint'), run: () => { void act(() => adminApi.update(item.id, { archived: true })); } });
    }
    menu.push({ label: t('menuHistory'), icon: 'chart', run: () => navigate(artifactPath(item.id, 'history')) });
    if (access.delete) {
      menu.push({
        label: t('menuTrash'), icon: 'trash', danger: true, separated: true,
        run: () => { if (window.confirm(t('detailDeleteConfirm', { title: item.title }))) void act(() => adminApi.moveToTrash(item.id)); },
      });
    }
    return menu;
  }

  function folderMenu(item: FolderView): MenuItem[] {
    if (!mayEdit || !workspace) return [];
    return [
      { label: t('folderRename'), icon: 'edit', run: () => setDialog({ kind: 'renameFolder', folder: item }) },
      { label: t('folderMove'), icon: 'move', run: () => setDialog({ kind: 'moveFolder', folder: item }) },
      {
        label: t('folderDelete'), icon: 'trash', danger: true, separated: true,
        run: () => {
          if (window.confirm(t('folderDeleteConfirm', { name: item.name }))) void act(() => adminApi.deleteFolder(workspace.id, item.id), 'folderDeleteFailed');
        },
      },
    ];
  }

  const addMenu: MenuItem[] = [
    { label: t('addUpload'), icon: 'upload', run: () => setDialog({ kind: 'upload' }) },
    { label: t('addExport'), icon: 'upload', run: () => setDialog({ kind: 'export' }) },
  ];
  if (workspace && mayEdit) addMenu.push({ label: t('addFolder'), icon: 'folder', run: () => setDialog({ kind: 'newFolder' }) });

  const workspaceMenu: MenuItem[] = workspace && mayEdit && folderId === null ? [
    { label: t('wsRename'), icon: 'edit', run: () => setDialog({ kind: 'renameWorkspace' }) },
    {
      label: t('wsDelete'), icon: 'trash', danger: true, separated: true,
      run: () => {
        if (!window.confirm(t('wsDeleteConfirm', { name: workspace.name }))) return;
        setNotice(null);
        adminApi.deleteWorkspace(workspace.id).then(() => navigate('/admin'), () => setNotice({ text: t('wsDeleteFailed'), ok: false }));
      },
    },
  ] : [];

  function folderMoveTargets(moving: FolderView): MoveTarget[] {
    if (!workspace) return [];
    const top: MoveTarget = { key: TOP, label: `${workspace.name} (${t('moveTopLevel')})`, icon: 'workspace', depth: 0, current: moving.parentId === null };
    return [top, ...folderTargets(workspace.folders, moving.id).map(({ folder: entry, depth }): MoveTarget => ({
      key: entry.id, label: entry.name, icon: 'folder', depth: depth + 1, current: entry.id === moving.parentId,
    }))];
  }

  /** Where a search hit lies: workspace and folders, the own private space, or the one of its owner. */
  function hitPlace(item: ArtifactHit): string {
    if (item.place) return placeLabel(item.place);
    return item.ownerEmail === me.email ? t('place_mine') : t('placeOf', { name: displayName(item.ownerEmail) });
  }

  const close = () => setDialog(null);
  const done = () => { close(); reload(); };
  const missing = place.kind === 'workspace' && side !== null && !workspace;
  const subfolders = workspace ? workspace.folders.filter((item) => item.parentId === folderId) : [];

  return (
    <div className="shell">
      <Sidebar data={side} place={place} admin={admin} current={placeName || t('navArtifacts')} onNewWorkspace={() => setDialog({ kind: 'newWorkspace' })} />
      {place.kind === 'trash' ? <Trash onChanged={reload} /> : (
        <main className="content">
          <div>
            <nav className="crumbs" aria-label={t('infoPlace')}>
              {workspace ? (
                <>
                  <span>{t('navWorkspaces')}</span>
                  {[{ id: null, name: workspace.name }, ...trail].map((item, index, all) => (
                    <span key={item.id ?? TOP}>
                      {' › '}
                      {index === all.length - 1 ? item.name : (
                        <button type="button" className="linkish"
                          onClick={() => navigate(placePath({ kind: 'workspace', workspaceId: workspace.id, folderId: item.id }))}>{item.name}</button>
                      )}
                    </span>
                  ))}
                </>
              ) : <span>{t('navArtifacts')}</span>}
            </nav>
            <div className="ttl">
              <h1>{missing ? t('wsNotFound') : placeName || t('loading')}</h1>
              <Menu label={t('menuMore')} items={workspaceMenu}><Icon name="dots" /></Menu>
              <span className="spacer" />
              {workspace && (
                <>
                  <Avatars emails={workspace.members.map((member) => member.email)} />
                  <button type="button" className="btn" onClick={() => setDialog({ kind: 'shareWorkspace' })}>
                    <Icon name="people" />{t(mayEdit ? 'wsShare' : 'wsMembers')}
                  </button>
                </>
              )}
              {mayAdd && !missing && <Menu label={t('addMenu')} items={addMenu} className="iconbtn"><Icon name="plus" size={20} /></Menu>}
            </div>
          </div>
          {place.kind !== 'workspace' && <p className="small muted">{t(`placeHint_${place.kind}`)}</p>}
          {notice && <p className={notice.ok ? 'notice' : 'warnbox'} role="status">{notice.text}</p>}
          {!missing && (
            <section className="panel list" aria-busy={!failed && !shown}>
              <div className="bar">
                <input type="search" className="search" placeholder={t('listSearch')} aria-label={t('listSearch')} value={query}
                  onChange={(e) => setTyped({ path, text: e.target.value, everywhere: typed.path === path && typed.everywhere })} />
                {search !== '' && place.kind !== 'all' && (
                  <span className="seg" role="group" aria-label={t('searchScope')}>
                    <button type="button" className={everywhere ? '' : 'on'} aria-pressed={!everywhere}
                      onClick={() => setTyped({ path, text: query, everywhere: false })}>
                      {t('searchScopeHere', { name: workspace?.name ?? placeName })}
                    </button>
                    <button type="button" className={everywhere ? 'on' : ''} aria-pressed={everywhere}
                      onClick={() => setTyped({ path, text: query, everywhere: true })}>{t('searchScopeAll')}</button>
                  </span>
                )}
                {search !== '' && shown && <span className="small muted" role="status">{t('searchHits', { count: shown.total })}</span>}
                <span className="spacer" />
                <select className="sort" aria-label={t('sortLabel')} value={sort}
                  onChange={(e) => setSort(SORTS.find((item) => item === e.target.value) ?? 'updated')}>
                  {SORTS.map((item) => <option key={item} value={item}>{t(`sort_${item}`)}</option>)}
                </select>
              </div>
              {failed && <p className="error pad">{t('error')}</p>}
              {!failed && !shown && <p className="muted pad">{t(search === '' ? 'loading' : 'searchLoading')}</p>}
              {!failed && shown && (
                <ArtifactRows items={shown.items} query={search}
                  folders={everywhere ? [] : subfolders}
                  placeOf={search === '' ? undefined : hitPlace}
                  empty={t(place.kind === 'workspace' ? 'wsEmpty' : `adminEmpty_${place.kind}`)}
                  onOpenFolder={(item) => navigate(placePath({ kind: 'workspace', workspaceId: item.workspaceId, folderId: item.id }))}
                  artifactMenu={artifactMenu} folderMenu={folderMenu} />
              )}
              {!failed && shown && shown.nextCursor !== null && (
                <div className="pager">
                  <span className="small muted">{t('listShown', { shown: shown.items.length, total: shown.total })}</span>
                  <button type="button" className="btn" disabled={more === 'loading'} onClick={() => { void loadMore(shown); }}>
                    {t(more === 'loading' ? 'loading' : 'listMore')}
                  </button>
                  {more === 'failed' && <span className="error small" role="alert">{t('error')}</span>}
                </div>
              )}
            </section>
          )}
        </main>
      )}

      {(dialog?.kind === 'upload' || dialog?.kind === 'export') && (
        <UploadDialog mode={dialog.kind === 'export' ? 'export' : 'single'} target={target} targetLabel={targetLabel}
          onClose={close} onDone={(id) => { close(); navigate(artifactPath(id)); }} />
      )}
      {dialog?.kind === 'newWorkspace' && (
        <NameDialog title={t('wsNew')} submitLabel={t('wsCreate')} onClose={close}
          onSubmit={async (name) => { const created = await adminApi.createWorkspace(name); navigate(placePath({ kind: 'workspace', workspaceId: created.id, folderId: null })); }} />
      )}
      {dialog?.kind === 'renameWorkspace' && workspace && (
        <NameDialog title={t('wsRename')} initial={workspace.name} submitLabel={t('save')} onClose={close}
          onSubmit={async (name) => { await adminApi.renameWorkspace(workspace.id, name); reload(); }} />
      )}
      {dialog?.kind === 'newFolder' && workspace && (
        <NameDialog title={t('addFolder')} submitLabel={t('wsCreate')} onClose={close}
          onSubmit={async (name) => { await adminApi.createFolder(workspace.id, name, folderId); reload(); }} />
      )}
      {dialog?.kind === 'renameFolder' && workspace && (
        <NameDialog title={t('folderRenameTitle')} initial={dialog.folder.name} submitLabel={t('save')} onClose={close}
          onSubmit={async (name) => { await adminApi.updateFolder(workspace.id, dialog.folder.id, { name }); reload(); }} />
      )}
      {dialog?.kind === 'moveFolder' && workspace && (
        <MoveDialog title={t('moveTitle', { title: dialog.folder.name })} targets={folderMoveTargets(dialog.folder)} onClose={close}
          onMove={async (key) => { await adminApi.updateFolder(workspace.id, dialog.folder.id, { parentId: key === TOP ? null : key }); reload(); }} />
      )}
      {dialog?.kind === 'moveArtifact' && (
        <ArtifactMove artifact={dialog.item} workspaces={side?.workspaces ?? []} onClose={close} onMoved={done} />
      )}
      {dialog?.kind === 'shareWorkspace' && workspace && (
        <WorkspaceDialog workspace={workspace} myEmail={me.email} onChanged={reload} onClose={close} />
      )}
    </div>
  );
}
