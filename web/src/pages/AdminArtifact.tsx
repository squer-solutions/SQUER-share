import { useCallback, useEffect, useState } from 'react';
import { Avatars } from '../components/Avatars.js';
import { Icon } from '../components/Icon.js';
import { Menu, type MenuItem } from '../components/Menu.js';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { artifactPath, displayName, mayMove, placePath, statusOf, type ArtifactView, type Place } from '../lib/places.js';
import { portalUrl } from '../lib/portal.js';
import { navigate } from '../lib/router.js';
import { viewerPath } from '../lib/routes.js';
import { isAdmin, type ArtifactDetails, type Me, type WorkspaceView } from '../lib/types.js';
import { localized } from '../lib/variants.js';
import { ArtifactEdit } from './ArtifactEdit.js';
import { ArtifactHistory } from './ArtifactHistory.js';
import { ArtifactMove } from './ArtifactMove.js';
import { ArtifactPreview } from './ArtifactPreview.js';
import { VerdictTag, worstVerdict } from './InspectionReport.js';
import { ShareDialog } from './ShareDialog.js';
import { VariantTags } from './VariantTags.js';

const STATUS_TAG = { active: 'active', inactive: 'expired', draft: '', trash: 'revoked' } as const;
const SOON_MS = 7 * 24 * 60 * 60 * 1000;

/** Purge date of an artifact in the trash; the API keeps it 30 days (api/src/domain/trash.ts). */
function purgeDate(deletedAt: string): string {
  return new Date(new Date(deletedAt).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * The artifact page, preview first (S-43): the artifact in the frame on the left, a narrow column
 * with the facts on the right. Buttons appear by right: "Share" opens one dialog for internal and
 * external sharing, "Edit" the versions and texts, the menu everything else. `view` comes from the
 * address, so each of them has its own link.
 */
export function AdminArtifact({ id, me, view }: { id: string; me: Me; view?: ArtifactView }) {
  const { t, language } = useI18n();
  const [details, setDetails] = useState<ArtifactDetails | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceView[]>([]);
  const [failed, setFailed] = useState(false);
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(() => {
    adminApi.details(id).then(setDetails, () => setFailed(true));
  }, [id]);

  useEffect(load, [load]);
  useEffect(() => {
    adminApi.sidebar().then((data) => setWorkspaces(data.workspaces), () => undefined);
  }, [id]);

  if (failed) return <main><p className="error">{t('error')}</p></main>;
  if (!details) return <main><p className="muted">{t('loading')}</p></main>;
  const { artifact, access, place } = details;
  const deleted = artifact.deletedAt !== null;
  const status = statusOf(artifact, details.grants.length);
  const title = localized(language, artifact.title, artifact.titleEn);
  const description = localized(language, artifact.description, artifact.descriptionEn);
  const here = artifactPath(id);
  // The worst verdict of the inspection among the versions (S-32); the findings are on the edit view.
  const verdict = worstVerdict(artifact.variants.map((variant) => variant.inspection?.verdict));

  // Where the artifact lies, for the breadcrumb and "back".
  const home: Place = place.workspace
    ? { kind: 'workspace', workspaceId: place.workspace.id, folderId: place.folders[place.folders.length - 1]?.id ?? null }
    : artifact.ownerEmail === me.email ? { kind: 'mine' }
      : artifact.members.some((member) => member.email === me.email) ? { kind: 'shared' } : { kind: 'all' };
  const crumbs: { label: string; to?: Place }[] = place.workspace
    ? [
      { label: t('navWorkspaces') },
      { label: place.workspace.name, to: { kind: 'workspace', workspaceId: place.workspace.id, folderId: null } },
      ...place.folders.map((folder) => ({ label: folder.name, to: { kind: 'workspace' as const, workspaceId: place.workspace?.id ?? '', folderId: folder.id } })),
    ]
    : [{ label: t('navArtifacts') }, { label: t(`place_${home.kind === 'workspace' ? 'mine' : home.kind}`), to: home }];
  const placeText = place.workspace
    ? [place.workspace.name, ...place.folders.map((folder) => folder.name)].join(' › ')
    : artifact.ownerEmail === me.email ? t('place_mine') : t('infoPlaceOf', { name: displayName(artifact.ownerEmail) });

  const active = details.grants.filter((grant) => grant.status === 'active');
  const soon = active.filter((grant) => grant.expiresAt !== null && new Date(grant.expiresAt).getTime() - Date.now() < SOON_MS).length;
  const single = artifact.members.map((member) => member.email);
  const internal = place.workspace
    ? [...place.workspace.memberEmails, ...single]
    : [artifact.ownerEmail, ...single];
  const internalCount = place.workspace
    ? place.workspace.memberCount + single.filter((email) => !place.workspace?.memberEmails.includes(email)).length
    : new Set(internal).size;

  async function copied(): Promise<{ text: string; ok: boolean }> {
    const link = portalUrl(viewerPath(id));
    try {
      await navigator.clipboard.writeText(link);
      return { text: t('detailLinkCopied', { link }), ok: true };
    } catch {
      return { text: t('detailLinkManual', { link }), ok: false };
    }
  }

  async function copyLink() {
    setNotice(await copied());
  }

  async function act(action: () => Promise<unknown>) {
    setNotice(null);
    try {
      await action();
    } catch {
      setNotice({ text: t('error'), ok: false });
    }
    load();
  }

  const menu: MenuItem[] = [];
  if (!deleted) {
    menu.push({ label: t('detailCopyLink'), icon: 'link', run: () => { void copyLink(); } });
    menu.push({ label: t('menuFullView'), icon: 'expand', run: () => navigate(viewerPath(id)) });
    if (mayMove(artifact, access.edit, workspaces)) menu.push({ label: t('menuMove'), icon: 'move', separated: true, run: () => setMoving(true) });
    if (access.edit) {
      menu.push(artifact.archivedAt
        ? { label: t('menuActivate'), icon: 'play', run: () => { void act(() => adminApi.update(id, { archived: false })); } }
        : { label: t('menuDeactivate'), icon: 'pause', hint: t('menuDeactivateHint'), run: () => { void act(() => adminApi.update(id, { archived: true })); } });
    }
    menu.push({ label: t('menuHistory'), icon: 'chart', run: () => navigate(artifactPath(id, 'history')) });
    if (access.delete) {
      menu.push({
        label: t('menuTrash'), icon: 'trash', danger: true, separated: true,
        run: () => { if (window.confirm(t('detailDeleteConfirm', { title: artifact.title }))) void act(() => adminApi.moveToTrash(id)); },
      });
    }
  }

  const sub = view === 'edit' && access.edit && !deleted ? 'edit' : view === 'history' ? 'history' : 'preview';
  const sharing = view === 'share' && !deleted;

  return (
    <main className="apage">
      <div>
        <nav className="crumbs" aria-label={t('infoPlace')}>
          {crumbs.map((crumb, index) => (
            <span key={`${index}${crumb.label}`}>
              {index > 0 && ' › '}
              {crumb.to ? <button type="button" className="linkish" onClick={() => navigate(placePath(crumb.to ?? home))}>{crumb.label}</button> : crumb.label}
            </span>
          ))}
        </nav>
        <div className="ttl">
          <h1>{title}</h1>
          <span className={`tag ${STATUS_TAG[status]}`}>{t(`status_${status}`)}</span>
          <span className="spacer" />
          {sub !== 'preview' && <button type="button" className="btn" onClick={() => navigate(here)}><Icon name="eye" />{t('pageBackPreview')}</button>}
          {access.share && !deleted && <button type="button" className="btn" onClick={() => navigate(artifactPath(id, 'share'))}><Icon name="people" />{t('pageShare')}</button>}
          {access.edit && !deleted && sub !== 'edit' && <button type="button" className="btn" onClick={() => navigate(artifactPath(id, 'edit'))}><Icon name="edit" />{t('menuEdit')}</button>}
          {access.delete && deleted && <button type="button" className="btn primary" onClick={() => { void act(() => adminApi.restore(id)); }}><Icon name="restore" />{t('trashRestore')}</button>}
          <Menu label={t('menuMore')} items={menu} className="btn"><Icon name="dots" /></Menu>
        </div>
        {description && sub === 'preview' && <p className="small muted">{description}</p>}
      </div>
      {deleted && artifact.deletedAt && (
        <p className="warnbox">{t('detailDeletedHint', { date: formatDate(language, purgeDate(artifact.deletedAt)), by: artifact.deletedBy ?? '' })}</p>
      )}
      {artifact.archivedAt && !deleted && <p className="warnbox">{t('inactiveHint')}</p>}
      {notice && <p className={notice.ok ? 'notice' : 'warnbox'} role="status">{notice.text}</p>}

      {sub === 'edit' && <ArtifactEdit artifact={artifact} onChanged={load} onNotice={setNotice} />}
      {sub === 'history' && <ArtifactHistory details={details} senderEmail={me.email} onChanged={load} onNotice={setNotice} />}
      {sub === 'preview' && (
        <div className="split">
          <ArtifactPreview id={id} refresh={artifact.variants.map((variant) => `${variant.key}${variant.uploadedAt}`).join()} />
          <aside className="panel info">
            <span className="eyebrow">{t('infoTitle')}</span>
            <dl>
              <dt>{t('infoUploadedBy')}</dt><dd title={artifact.createdBy}>{displayName(artifact.createdBy)}</dd>
              <dt>{t('infoPlace')}</dt><dd>{placeText}</dd>
              <dt>{t('adminColVariants')}</dt>
              <dd>{artifact.variants.length > 0 ? <VariantTags variants={artifact.variants.map((variant) => variant.key)} /> : t('none')}</dd>
              {verdict && (
                <>
                  <dt>{t('inspectTitle')}</dt>
                  <dd>
                    <VerdictTag verdict={verdict} />
                    {access.edit && !deleted && (
                      <>{' '}<button type="button" className="linkish" onClick={() => navigate(artifactPath(id, 'edit'))}>{t('inspectShow')}</button></>
                    )}
                  </dd>
                </>
              )}
              <dt>{t('adminColUpdated')}</dt><dd>{formatDate(language, artifact.updatedAt)}, {displayName(artifact.updatedBy)}</dd>
              {!deleted && (
                <>
                  <dt>{t('infoLink')}</dt>
                  <dd className="linkline">
                    <span className="clip">{portalUrl(viewerPath(id)).replace(/^https?:\/\//, '')}</span>
                    <button type="button" className="dots" aria-label={t('detailCopyLink')} title={t('detailCopyLink')} onClick={() => { void copyLink(); }}><Icon name="copy" /></button>
                  </dd>
                </>
              )}
            </dl>
            <span className="eyebrow">{t('infoAccess')}</span>
            <div className="who-row">
              <Icon name={place.workspace ? 'workspace' : 'people'} /><Avatars emails={internal} />
              <span className="small muted">
                {place.workspace ? t('infoInternalWorkspace', { name: place.workspace.name, count: internalCount }) : t('sharedInternal', { count: internalCount })}
              </span>
            </div>
            <div className="who-row">
              <Icon name="globe" /><Avatars emails={active.map((grant) => grant.email)} />
              <span className="small muted">
                {t('sharedExternal', { count: active.length })}{soon > 0 ? ` · ${t('infoExpiring', { count: soon })}` : ''}
              </span>
            </div>
            <p className="small muted">
              {t(access.owner ? 'detailYouOwner' : access.manageMembers ? (isAdmin(me) ? 'detailYouAdmin' : 'detailYouEdit') : access.edit ? 'detailYouEdit' : access.share ? 'detailYouShare' : 'detailYouRead')}
            </p>
            {access.share && !deleted && (
              <button type="button" className="linkish" onClick={() => navigate(artifactPath(id, 'share'))}>{t('infoManage')}</button>
            )}
            <span className="eyebrow">{t('infoViews')}</span>
            <p className="small muted">
              {details.views[0]
                ? t('infoViewsLine', { count: details.views.length, date: formatDateTime(language, details.views[0].at) })
                : t('viewsEmpty')}
            </p>
            <button type="button" className="linkish" onClick={() => navigate(artifactPath(id, 'history'))}>
              <Icon name="chart" /> {t('infoHistory')}
            </button>
          </aside>
        </div>
      )}

      {sharing && (
        <ShareDialog details={details} senderEmail={me.email} admin={isAdmin(me)} onChanged={load}
          onCopyLink={copied} onClose={() => navigate(here)} />
      )}
      {moving && (
        <ArtifactMove artifact={artifact} workspaces={workspaces} onClose={() => setMoving(false)} onMoved={() => { setMoving(false); load(); }} />
      )}
    </main>
  );
}
