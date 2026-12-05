import { useEffect, useState } from 'react';
import { Icon, type IconName } from '../components/Icon.js';
import { useI18n } from '../i18n/index.js';
import { folderTree, placePath, samePlace, type Place } from '../lib/places.js';
import { navigate } from '../lib/router.js';
import type { Sidebar as SidebarData } from '../lib/types.js';

interface Props {
  data: SidebarData | null;
  place: Place;
  admin: boolean;
  /** Text of the toggle on phones: where the person is. */
  current: string;
  onNewWorkspace(): void;
}

/**
 * Left of the artifact list: the workspaces with their folder trees, then the private space, what
 * was shared one by one, for admins everything, and the trash. On phones it folds into one button.
 */
export function Sidebar({ data, place, admin, current, onNewWorkspace }: Props) {
  const { t } = useI18n();
  const activeWorkspace = place.kind === 'workspace' ? place.workspaceId : null;
  const [expanded, setExpanded] = useState<readonly string[]>(activeWorkspace ? [activeWorkspace] : []);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (activeWorkspace) setExpanded((ids) => (ids.includes(activeWorkspace) ? ids : [...ids, activeWorkspace]));
  }, [activeWorkspace]);

  function go(target: Place) {
    setOpen(false);
    navigate(placePath(target));
  }

  function toggle(id: string) {
    setExpanded((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  }

  const entry = (target: Place, icon: IconName, label: string, count: number | undefined, depth = 0) => (
    <button type="button" key={placePath(target)} className={samePlace(place, target) ? 'tree-item on' : 'tree-item'}
      style={{ paddingLeft: 8 + depth * 16 }} aria-current={samePlace(place, target) ? 'page' : undefined} onClick={() => go(target)}>
      <Icon name={icon} /><span className="tree-label">{label}</span>
      {count !== undefined && <span className="cnt">{count}</span>}
    </button>
  );

  return (
    <nav className={open ? 'side open' : 'side'} aria-label={t('sidebarToggle')}>
      <button type="button" className="side-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="menu" /><span>{current}</span>
      </button>
      <div className="tree">
        <span className="eyebrow tree-head">{t('navWorkspaces')}</span>
        {data?.workspaces.map((workspace) => {
          const isOpen = expanded.includes(workspace.id);
          const top: Place = { kind: 'workspace', workspaceId: workspace.id, folderId: null };
          return (
            <div key={workspace.id}>
              <div className={samePlace(place, top) ? 'tree-item on' : 'tree-item'}>
                <button type="button" className={isOpen ? 'twist open' : 'twist'} aria-expanded={isOpen}
                  aria-label={workspace.name} disabled={workspace.folders.length === 0} onClick={() => toggle(workspace.id)}>
                  <Icon name="chevron" size={12} />
                </button>
                <button type="button" className="tree-main" aria-current={samePlace(place, top) ? 'page' : undefined}
                  onClick={() => { if (!isOpen) toggle(workspace.id); go(top); }}>
                  <Icon name="workspace" /><span className="tree-label">{workspace.name}</span>
                  <span className="cnt">{workspace.artifacts}</span>
                </button>
              </div>
              {isOpen && folderTree(workspace.folders).map(({ folder, depth }) =>
                entry({ kind: 'workspace', workspaceId: workspace.id, folderId: folder.id }, 'folder', folder.name, folder.artifacts, depth + 2))}
            </div>
          );
        })}
        {data?.workspaces.length === 0 && <span className="small muted tree-note">{t('wsNone')}</span>}
        <button type="button" className="tree-item link" onClick={() => { setOpen(false); onNewWorkspace(); }}>
          <Icon name="plus" /><span className="tree-label">{t('wsNew')}</span>
        </button>
        <hr />
        {entry({ kind: 'mine' }, 'person', t('place_mine'), data?.counts.mine)}
        {entry({ kind: 'shared' }, 'people', t('place_shared'), data?.counts.shared)}
        {admin && entry({ kind: 'all' }, 'all', t('place_all'), data?.counts.all)}
        <hr />
        {entry({ kind: 'trash' }, 'trash', t('place_trash'), data?.counts.trash)}
      </div>
    </nav>
  );
}
