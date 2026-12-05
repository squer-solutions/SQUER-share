import { useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { folderTree } from '../lib/places.js';
import type { Artifact, WorkspaceView } from '../lib/types.js';
import { MoveDialog, type MoveTarget } from './MoveDialog.js';

interface Props {
  artifact: Pick<Artifact, 'id' | 'title' | 'workspaceId' | 'folderId'>;
  workspaces: readonly WorkspaceView[];
  onClose(): void;
  onMoved(): void;
}

const MINE = 'mine';
const keyOf = (workspaceId: string, folderId: string | null) => `${workspaceId}/${folderId ?? ''}`;

/**
 * "Move to …" for an artifact (S-41): into a workspace or one of its folders where the person has
 * "edit", or out of a workspace into the own private space. The API checks the same.
 */
export function ArtifactMove({ artifact, workspaces, onClose, onMoved }: Props) {
  const { t } = useI18n();
  const here = artifact.workspaceId === null ? MINE : keyOf(artifact.workspaceId, artifact.folderId);
  const targets: MoveTarget[] = [];
  // Out of a workspace it lands in the own private space; between private spaces nothing moves.
  if (artifact.workspaceId !== null) {
    targets.push({ key: MINE, label: t('place_mine'), icon: 'person', depth: 0, current: false, note: t('moveToMineNote') });
  }
  for (const workspace of workspaces.filter((item) => item.level === 'edit')) {
    const note = workspace.id === artifact.workspaceId ? undefined : t('moveToWorkspaceNote', { name: workspace.name, count: workspace.members.length });
    const base = { current: false, ...(note ? { note } : {}) };
    const top = keyOf(workspace.id, null);
    targets.push({ ...base, key: top, label: workspace.name, icon: 'workspace', depth: 0, current: top === here });
    for (const { folder, depth } of folderTree(workspace.folders)) {
      const key = keyOf(workspace.id, folder.id);
      targets.push({ ...base, key, label: folder.name, icon: 'folder', depth: depth + 1, current: key === here });
    }
  }

  async function move(key: string) {
    if (key === MINE) {
      await adminApi.move(artifact.id, { workspaceId: null, folderId: null });
    } else {
      const [workspaceId = '', folderId = ''] = key.split('/');
      await adminApi.move(artifact.id, { workspaceId, folderId: folderId === '' ? null : folderId });
    }
    onMoved();
  }

  return <MoveDialog title={t('moveTitle', { title: artifact.title })} hint={t('moveHint')} targets={targets} onMove={move} onClose={onClose} />;
}
