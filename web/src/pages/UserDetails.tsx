import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { placePath } from '../lib/places.js';
import { navigate } from '../lib/router.js';
import { MEMBER_LEVELS, type ExternalAccess, type InternalAccess, type UserPerson } from '../lib/types.js';
import { shortName } from '../lib/users.js';
import { localized } from '../lib/variants.js';

interface Props {
  person: UserPerson;
  /** Reloads the list after a change. */
  onChanged(): void;
  onFailed(): void;
  onChangeExpiry(grant: ExternalAccess): void;
}

type Item = ExternalAccess | InternalAccess;

function Title({ item }: { item: Item }) {
  const { t, language } = useI18n();
  return (
    <>
      <button className="textlink" onClick={() => navigate(`/admin/a/${item.artifactId}`)}>
        {localized(language, item.artifactTitle, item.artifactTitleEn)}
      </button>{' '}
      {item.archived && <span className="tag">{t('adminArchived')}</span>}
      {item.deleted && <span className="tag revoked">{t('trashTag')}</span>}
      {item.place && (
        <span className="sub-t" title={t('infoPlace')}>{[item.place.workspaceName, ...item.place.folders].join(' › ')}</span>
      )}
    </>
  );
}

/** Shown instead of actions where the signed-in person may look but not change. */
function OnlyOwner({ item }: { item: Item }) {
  const { t } = useI18n();
  // In a workspace nobody owns an artifact; the rights come from the level there.
  if (item.place) return <span className="small muted">{t('usersOnlyWorkspace')}</span>;
  return <span className="small muted" title={item.ownerEmail}>{t('usersOnly', { owner: shortName(item.ownerEmail) })}</span>;
}

/**
 * The artifacts of one person, opened below their row: per grant end, who shared and how often it
 * was opened; per membership the level. Actions appear only where the API said the signed-in person
 * may change this artifact (canShare, canManage); the API checks again on every call. Access that
 * comes from a workspace is marked and changed only there.
 */
export function UserDetails({ person, onChanged, onFailed, onChangeExpiry }: Props) {
  const { t, language } = useI18n();

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      onChanged();
    } catch {
      onFailed();
    }
  }

  function revoke(item: ExternalAccess) {
    if (!window.confirm(t('grantRevokeConfirm', { email: person.email }))) return;
    void run(() => adminApi.revoke(item.artifactId, item.grantId));
  }

  function remove(item: InternalAccess) {
    if (!window.confirm(t('membersRemoveConfirm', { email: person.email }))) return;
    void run(() => adminApi.removeMember(item.artifactId, person.email));
  }

  if (person.kind === 'external') {
    return (
      <table className="cardable details">
        <thead>
          <tr><th>{t('usersColArtifact')}</th><th>{t('usersColGrantedBy')}</th><th>{t('grantExpires')}</th><th>{t('usersColOpened')}</th><th>{t('extColStatus')}</th><th /></tr>
        </thead>
        <tbody>
          {person.grants.map((item) => (
            <tr key={item.grantId}>
              <td data-label={t('usersColArtifact')}><Title item={item} /></td>
              <td data-label={t('usersColGrantedBy')} title={item.grantedBy}>{shortName(item.grantedBy)}</td>
              <td data-label={t('grantExpires')}>{item.expiresAt ? formatDate(language, item.expiresAt) : t('grantUnlimited')}</td>
              <td data-label={t('usersColOpened')}>{t('usersOpened', { count: item.views })}</td>
              <td data-label={t('extColStatus')}>
                <span className={`tag ${item.expiresSoon ? 'expiring' : item.status}`}>{t(`grantStatus_${item.status}`)}</span>
              </td>
              <td className="row-actions">
                {item.status === 'revoked' ? null : item.canShare ? (
                  <span className="actions">
                    <button className="btn small" onClick={() => onChangeExpiry(item)}>{t('grantChangeExpiry')}</button>
                    <button className="btn small danger" onClick={() => revoke(item)}>{t('grantRevoke')}</button>
                  </span>
                ) : <OnlyOwner item={item} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <table className="cardable details">
      <thead>
        <tr><th>{t('usersColArtifact')}</th><th>{t('membersColAccess')}</th><th>{t('usersColAddedBy')}</th><th /></tr>
      </thead>
      <tbody>
        {person.memberships.map((item) => (
          <tr key={item.artifactId}>
            <td data-label={t('usersColArtifact')}><Title item={item} /></td>
            <td data-label={t('membersColAccess')}>
              {item.viaWorkspace && (
                <>
                  <span className="tag">{t(`memberAccess_${item.role === 'owner' ? 'edit' : item.role}`)}</span>{' '}
                  <span className="small muted">{t('usersViaWorkspace', { name: item.viaWorkspace.name })}</span>
                </>
              )}
              {!item.viaWorkspace && <>
              {item.role === 'owner' && <span className="tag brand">{t('membersOwner')}</span>}
              {item.role !== 'owner' && !item.canManage && <span className="tag">{t(`memberAccess_${item.role}`)}</span>}
              {item.role !== 'owner' && item.canManage && (
                <select aria-label={t('membersColAccess')} value={item.role}
                  onChange={(e) => {
                    const level = MEMBER_LEVELS.find((entry) => entry === e.target.value);
                    if (level) void run(() => adminApi.changeMember(item.artifactId, { email: person.email, level }));
                  }}>
                  {MEMBER_LEVELS.map((level) => <option key={level} value={level}>{t(`memberAccess_${level}`)}</option>)}
                </select>
              )}
              </>}
            </td>
            <td data-label={t('usersColAddedBy')} title={item.addedBy ?? undefined}>
              {item.addedBy && item.addedAt ? `${shortName(item.addedBy)} · ${formatDate(language, item.addedAt)}` : t('none')}
            </td>
            <td className="row-actions">
              {item.viaWorkspace ? (
                <button className="textlink small" onClick={() => navigate(placePath({ kind: 'workspace', workspaceId: item.viaWorkspace?.id ?? '', folderId: null }))}>
                  {t('usersManageInWorkspace')}
                </button>
              ) : item.role === 'owner' ? null : item.canManage
                ? <button className="btn small danger" onClick={() => remove(item)}>{t('membersRemove')}</button>
                : <OnlyOwner item={item} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
