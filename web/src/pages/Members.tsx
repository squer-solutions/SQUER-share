import { useState, type FormEvent } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import type { Access, Artifact, ArtifactMember, MemberAccess } from '../lib/types.js';
import { MemberMailDialog } from './MemberMailDialog.js';

interface Props {
  artifact: Artifact;
  access: Access;
  senderEmail: string;
  admin: boolean;
  onChanged(): void;
}

/**
 * Internal sharing. Owner and admins add, change and remove members; members who may share add
 * new ones with at most their own rights. The API checks the same (api/src/services/members.ts).
 */
export function Members({ artifact, access, senderEmail, admin, onChanged }: Props) {
  const { t, language } = useI18n();
  const own = artifact.members.find((item) => item.email === senderEmail);
  const maxAccess: MemberAccess = access.manageMembers || own?.access === 'edit' ? 'edit' : 'read';
  const [email, setEmail] = useState('');
  const [rights, setRights] = useState<MemberAccess>('read');
  const [canShare, setCanShare] = useState(false);
  const [notify, setNotify] = useState(true);
  const [failed, setFailed] = useState(false);
  const [mailTo, setMailTo] = useState<ArtifactMember | null>(null);
  const [owner, setOwner] = useState('');

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setFailed(false);
    try {
      await action();
      onChanged();
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const member = { email: email.trim().toLowerCase(), access: rights, canShare };
    if (!(await run(() => adminApi.addMember(artifact.id, member)))) return;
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
        <thead><tr><th>{t('membersColPerson')}</th><th>{t('membersColAccess')}</th><th>{t('membersColShare')}</th><th /></tr></thead>
        <tbody>
          <tr>
            <td><strong>{artifact.ownerEmail}</strong></td>
            <td><span className="tag brand">{t('membersOwner')}</span></td>
            <td>{t('yes')}</td>
            <td />
          </tr>
          {artifact.members.map((member) => (
            <tr key={member.email}>
              <td>
                <strong>{member.email}</strong><br />
                <span className="small muted">{t('membersAdded', { by: member.addedBy, date: member.addedAt ? formatDate(language, member.addedAt) : '' })}</span>
              </td>
              <td>
                {access.manageMembers ? (
                  <select aria-label={t('membersColAccess')} value={member.access}
                    onChange={(e) => void run(() => adminApi.changeMember(artifact.id, { ...member, access: e.target.value === 'edit' ? 'edit' : 'read' }))}>
                    <option value="read">{t('memberAccess_read')}</option>
                    <option value="edit">{t('memberAccess_edit')}</option>
                  </select>
                ) : t(`memberAccess_${member.access}`)}
              </td>
              <td>
                {access.manageMembers ? (
                  <input type="checkbox" aria-label={t('membersColShare')} checked={member.canShare}
                    onChange={(e) => void run(() => adminApi.changeMember(artifact.id, { ...member, canShare: e.target.checked }))} />
                ) : (member.canShare ? t('yes') : t('no'))}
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
            onChange={(e) => setEmail(e.target.value)} style={{ flex: '1 1 220px' }} />
          <select aria-label={t('membersColAccess')} value={rights} onChange={(e) => setRights(e.target.value === 'edit' ? 'edit' : 'read')}>
            <option value="read">{t('memberAccess_read')}</option>
            {maxAccess === 'edit' && <option value="edit">{t('memberAccess_edit')}</option>}
          </select>
          <label className="row small"><input type="checkbox" checked={canShare} onChange={(e) => setCanShare(e.target.checked)} />{t('membersCanShare')}</label>
          <label className="row small"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />{t('membersNotify')}</label>
          <button className="btn primary">{t('membersAdd')}</button>
        </form>
      )}
      {!access.manageMembers && access.share && <p className="small muted">{t('membersLimitHint')}</p>}
      {admin && (
        <form className="row" onSubmit={changeOwner}>
          <span className="small muted">{t('ownerChange')}</span>
          <input type="email" required placeholder={t('membersEmail')} aria-label={t('ownerChange')} value={owner}
            onChange={(e) => setOwner(e.target.value)} style={{ flex: '1 1 220px' }} />
          <button className="btn small">{t('ownerChangeButton')}</button>
        </form>
      )}
      {failed && <p className="error">{t('error')}</p>}
      {mailTo && (
        <MemberMailDialog artifact={artifact} member={mailTo} senderEmail={senderEmail} onClose={() => setMailTo(null)} />
      )}
    </section>
  );
}
