import { useState, type FormEvent } from 'react';
import { formatDate, useI18n, type TextKey } from '../i18n/index.js';
import { addressProblem, isInternalAddress } from '../lib/addresses.js';
import { adminApi } from '../lib/api.js';
import { problemKey, reasonOf } from '../lib/problems.js';
import { useInternalDomains } from '../lib/settings.js';
import { MEMBER_LEVELS, type Access, type Artifact, type ArtifactMember, type MemberLevel } from '../lib/types.js';
import { MemberMailDialog } from './MemberMailDialog.js';

interface Props {
  artifact: Artifact;
  access: Access;
  senderEmail: string;
  admin: boolean;
  onChanged(): void;
  /** Set when the artifact lies in a workspace: its members have access through it, and there is no owner. */
  workspace?: { name: string; memberCount: number };
  /** Address the form starts with, e.g. after "share internally" in the external tab. */
  initialEmail?: string;
  /** Offered next to "not a SQUER address": continue with this address as an external invitation. */
  onInviteExternal?(email: string): void;
}

/**
 * Internal sharing with three levels (read < share < edit). Owner and admins add, change and remove
 * members; members with "share" or "edit" add new ones with at most their own level. New members
 * are SQUER addresses only (S-84): the form says so before the request, with the domains the API
 * gave. The API checks the same (api/src/services/members.ts).
 */
function toLevel(value: string): MemberLevel {
  return MEMBER_LEVELS.find((level) => level === value) ?? 'read';
}

export function Members({ artifact, access, senderEmail, admin, onChanged, workspace, initialEmail = '', onInviteExternal }: Props) {
  const { t, language } = useI18n();
  // The own level comes from the artifact or, in a workspace, from the workspace (access.level).
  const maxLevel: MemberLevel = access.manageMembers ? 'edit' : access.level ?? 'read';
  const offered = MEMBER_LEVELS.slice(0, MEMBER_LEVELS.indexOf(maxLevel) + 1);
  const domains = useInternalDomains();
  const [email, setEmail] = useState(initialEmail);
  const [level, setLevel] = useState<MemberLevel>('read');
  const [notify, setNotify] = useState(true);
  // external: the address that was refused as not internal; it can go on as an external invitation.
  const [problem, setProblem] = useState<{ key: TextKey; external?: string } | null>(null);
  const [mailTo, setMailTo] = useState<ArtifactMember | null>(null);
  const [owner, setOwner] = useState('');

  async function run(action: () => Promise<unknown>, address?: string): Promise<boolean> {
    setProblem(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      const external = address !== undefined && reasonOf(error) === 'address_not_internal' ? { external: address } : {};
      setProblem({ key: problemKey(error), ...external });
      return false;
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const member = { email: email.trim().toLowerCase(), level };
    const early = addressProblem(member.email, 'internal', domains);
    if (early) {
      setProblem({ key: early, external: member.email });
      return;
    }
    if (!(await run(() => adminApi.addMember(artifact.id, member), member.email))) return;
    if (notify) setMailTo({ ...member, addedAt: '', addedBy: senderEmail });
    setEmail('');
  }

  async function changeOwner(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm(t('ownerChangeConfirm', { email: owner.trim() }))) return;
    if (await run(() => adminApi.changeOwner(artifact.id, owner.trim()))) setOwner('');
  }

  return (
    <section className="panel">
      <div className="panel-head"><h2>{t('membersSection')}</h2></div>
      <p className="small muted">{t('membersHint')}</p>
      <div className="tablewrap"><table>
        <thead><tr><th>{t('membersColPerson')}</th><th>{t('membersColAccess')}</th><th /></tr></thead>
        <tbody>
          {workspace ? (
            <tr>
              <td><strong>{t('shareWorkspace', { name: workspace.name })}</strong><br />
                <span className="small muted">{t('shareWorkspaceMembers', { count: workspace.memberCount })}</span></td>
              <td><span className="tag brand">{t('navWorkspaces')}</span></td>
              <td />
            </tr>
          ) : (
            <tr>
              <td><strong>{artifact.ownerEmail}</strong></td>
              <td><span className="tag brand">{t('membersOwner')}</span></td>
              <td />
            </tr>
          )}
          {artifact.members.map((member) => (
            <tr key={member.email}>
              <td>
                <strong>{member.email}</strong>{' '}
                {domains && !isInternalAddress(member.email, domains) && (
                  <span className="tag expired" title={t('usersNotInternalHint')}>{t('usersNotInternal')}</span>
                )}<br />
                <span className="small muted">{t('membersAdded', { by: member.addedBy, date: member.addedAt ? formatDate(language, member.addedAt) : '' })}</span>
              </td>
              <td>
                {access.manageMembers ? (
                  <select aria-label={t('membersColAccess')} value={member.level}
                    onChange={(e) => void run(() => adminApi.changeMember(artifact.id, { email: member.email, level: toLevel(e.target.value) }))}>
                    {MEMBER_LEVELS.map((item) => <option key={item} value={item}>{t(`memberAccess_${item}`)}</option>)}
                  </select>
                ) : t(`memberAccess_${member.level}`)}
              </td>
              <td>
                {access.manageMembers && (
                  <button className="btn small danger"
                    onClick={() => { if (window.confirm(t('membersRemoveConfirm', { email: member.email }))) void run(() => adminApi.removeMember(artifact.id, member.email)); }}>
                    {t('membersRemove')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {access.share && (
        <form className="row" onSubmit={add}>
          <input type="email" required placeholder={t('membersEmail')} aria-label={t('membersEmail')} value={email}
            onChange={(e) => { setEmail(e.target.value); setProblem(null); }} style={{ flex: '1 1 220px' }} />
          <select aria-label={t('membersColAccess')} value={level} onChange={(e) => setLevel(toLevel(e.target.value))}>
            {offered.map((item) => <option key={item} value={item}>{t(`memberAccess_${item}`)}</option>)}
          </select>
          <label className="row small"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />{t('membersNotify')}</label>
          <button className="btn primary">{t('membersAdd')}</button>
        </form>
      )}
      {!access.manageMembers && access.share && <p className="small muted">{t('membersLimitHint')}</p>}
      {admin && !workspace && (
        <form className="row" onSubmit={changeOwner}>
          <span className="small muted">{t('ownerChange')}</span>
          <input type="email" required placeholder={t('membersEmail')} aria-label={t('ownerChange')} value={owner}
            onChange={(e) => setOwner(e.target.value)} style={{ flex: '1 1 220px' }} />
          <button className="btn small">{t('ownerChangeButton')}</button>
        </form>
      )}
      {problem && (
        <p className="error" role="alert">
          {t(problem.key)}{' '}
          {problem.external !== undefined && onInviteExternal && (
            <button type="button" className="btn small" onClick={() => onInviteExternal(problem.external ?? '')}>{t('problemInviteExternal')}</button>
          )}
        </p>
      )}
      {mailTo && (
        <MemberMailDialog artifact={artifact} member={mailTo} senderEmail={senderEmail} onClose={() => setMailTo(null)} />
      )}
    </section>
  );
}
