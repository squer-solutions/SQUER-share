import { useCallback, useState, type FormEvent } from 'react';
import { Avatars } from '../components/Avatars.js';
import { Icon } from '../components/Icon.js';
import { useI18n } from '../i18n/index.js';
import { addressProblem, isInternalAddress } from '../lib/addresses.js';
import { adminApi } from '../lib/api.js';
import { problemKey, reasonOf } from '../lib/problems.js';
import { useInternalDomains } from '../lib/settings.js';
import { settingChoice, settingChoices, settingFromChoice, STANDARD_CHOICE, STANDARD_GRANT_DAYS } from '../lib/expiry.js';
import { displayName } from '../lib/places.js';
import { MEMBER_LEVELS, type MemberLevel, type WorkspaceView } from '../lib/types.js';
import { useEscape } from '../lib/useEscape.js';
import { ActivityList } from './ActivityList.js';

interface Props {
  workspace: WorkspaceView;
  myEmail: string;
  onChanged(): void;
  onClose(): void;
}

function toLevel(value: string): MemberLevel {
  return MEMBER_LEVELS.find((level) => level === value) ?? 'read';
}

/**
 * "Share workspace": its members with one of the three levels. Members with "edit" and admins add,
 * change and remove; everybody else only sees the list. New members are SQUER addresses only
 * (S-84). The API refuses any other address and to leave the workspace without a member with
 * "edit" (api/src/services/workspaces.ts). Below the members: the default
 * expiry of new external grants for artifacts in this workspace, changed by the same people.
 */
export function WorkspaceDialog({ workspace, myEmail, onChanged, onClose }: Props) {
  const { t } = useI18n();
  const manage = workspace.level === 'edit';
  const domains = useInternalDomains();
  const notInternal = t('problemWorkspaceNotInternal');
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<MemberLevel>('read');
  const [problem, setProblem] = useState<string | null>(null);
  useEscape(onClose);
  const [history, setHistory] = useState(false);
  const loadActivity = useCallback((limit: number, after?: string) => adminApi.workspaceActivity(workspace.id, limit, after), [workspace.id]);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setProblem(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      setProblem(reasonOf(error) === 'address_not_internal' ? notInternal : t(problemKey(error)));
      return false;
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (addressProblem(email, 'internal', domains)) {
      setProblem(notInternal);
      return;
    }
    if (await run(() => adminApi.setWorkspaceMember(workspace.id, { email: email.trim().toLowerCase(), level }))) setEmail('');
  }

  const expiryLabel = (value: string) => {
    if (value === STANDARD_CHOICE) return t('wsDefaultExpiryStandard', { days: STANDARD_GRANT_DAYS });
    return value === 'unlimited' ? t('grantUnlimited') : t('grantDays', { days: value });
  };

  const title = t(manage ? 'wsShareTitle' : 'wsMembersTitle', { name: workspace.name });
  return (
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <div className="panel">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="dots" aria-label={t('close')} title={t('close')} onClick={onClose}><Icon name="close" /></button>
        </div>
        {manage && (
          <form className="row" onSubmit={add}>
            <input type="email" required placeholder={t('membersEmail')} aria-label={t('membersEmail')} value={email}
              onChange={(e) => { setEmail(e.target.value); setProblem(null); }} style={{ flex: '1 1 220px' }} />
            <select aria-label={t('membersColAccess')} value={level} onChange={(e) => setLevel(toLevel(e.target.value))}>
              {MEMBER_LEVELS.map((item) => <option key={item} value={item}>{t(`memberAccess_${item}`)}</option>)}
            </select>
            <button className="btn primary">{t('membersAdd')}</button>
          </form>
        )}
        {problem && <p className="error" role="alert">{problem}</p>}
        <p className="small muted">{t('wsShareHint')}</p>
        <ul className="people">
          {workspace.members.map((member) => (
            <li key={member.email}>
              <Avatars emails={[member.email]} />
              <span className="people-name">
                <strong>{displayName(member.email)}{member.email === myEmail ? ` (${t('wsYou')})` : ''}</strong>
                <span className="small muted">{member.email}</span>
                {domains && !isInternalAddress(member.email, domains) && (
                  <span className="tag expired" title={t('usersNotInternalHint')}>{t('usersNotInternal')}</span>
                )}
              </span>
              {manage ? (
                <>
                  <select aria-label={t('membersColAccess')} value={member.level}
                    onChange={(e) => void run(() => adminApi.setWorkspaceMember(workspace.id, { email: member.email, level: toLevel(e.target.value) }))}>
                    {MEMBER_LEVELS.map((item) => <option key={item} value={item}>{t(`memberAccess_${item}`)}</option>)}
                  </select>
                  <button type="button" className="dots" aria-label={t('membersRemove')} title={t('membersRemove')}
                    onClick={() => { if (window.confirm(t('membersRemoveConfirm', { email: member.email }))) void run(() => adminApi.removeWorkspaceMember(workspace.id, member.email)); }}>
                    <Icon name="close" />
                  </button>
                </>
              ) : <span className="small muted">{t(`memberAccess_${member.level}`)}</span>}
            </li>
          ))}
        </ul>
        {!manage && <p className="small muted">{t('wsReadOnly')}</p>}
        <div className="stack">
          <label className="row">
            <strong>{t('wsDefaultExpiry')}</strong>
            {manage ? (
              <select value={settingChoice(workspace.defaultExpiry)}
                onChange={(e) => void run(() => adminApi.setWorkspaceDefaultExpiry(workspace.id, settingFromChoice(e.target.value)))}>
                {settingChoices(workspace.defaultExpiry).map((item) => <option key={item} value={item}>{expiryLabel(item)}</option>)}
              </select>
            ) : <span>{expiryLabel(settingChoice(workspace.defaultExpiry))}</span>}
          </label>
          <p className="small muted">{t('wsDefaultExpiryHint')}</p>
        </div>
        <details className="more" onToggle={(event) => setHistory(event.currentTarget.open)}>
          <summary>{t('activityWorkspace')}</summary>
          {history && <ActivityList load={loadActivity} refresh={workspace.members.map((member) => `${member.email}${member.level}`).join()} />}
        </details>
        <div className="actions end"><button type="button" className="btn primary" onClick={onClose}>{t('shareDone')}</button></div>
      </div>
    </div>
  );
}
