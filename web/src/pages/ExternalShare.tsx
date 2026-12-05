import { useState, type FormEvent } from 'react';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { addressProblem } from '../lib/addresses.js';
import { adminApi } from '../lib/api.js';
import { useInternalDomains } from '../lib/settings.js';
import { initialExpiryChoice } from '../lib/expiry.js';
import { expiryFrom } from '../lib/invitation.js';
import type { DefaultExpiry, GrantView } from '../lib/types.js';
import { ExpiryPicker } from './ExpiryPicker.js';
import type { InviteTarget } from './InviteDialog.js';

interface InviteFormProps {
  /** The workspace the artifact lies in: its default expiry is preselected; every other period stays selectable. */
  workspace?: { name: string; defaultExpiry: DefaultExpiry };
  /** Address the form starts with, e.g. after "invite as external" in the internal tab. */
  initialEmail?: string;
  onInvite(target: InviteTarget): void;
  /** Offered next to "this is a SQUER address": continue with it as a member. */
  onShareInternal?(email: string): void;
}

/**
 * Sharing with externals: the invitation form and the table of invited people. A SQUER address is
 * refused here before anything is shown (S-85); colleagues are members, not guests.
 */
export function InviteForm({ workspace, initialEmail = '', onInvite, onShareInternal }: InviteFormProps) {
  const { t } = useI18n();
  const domains = useInternalDomains();
  const [email, setEmail] = useState(initialEmail);
  const [internal, setInternal] = useState<string | null>(null);
  const preset = workspace?.defaultExpiry ?? null;
  const [choice, setChoice] = useState(() => initialExpiryChoice(preset));
  const [date, setDate] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (addressProblem(address, 'external', domains)) {
      setInternal(address);
      return;
    }
    onInvite({ kind: 'new', email: address, expiresAt: expiryFrom(choice, date, new Date()) });
    setEmail('');
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="hint small">{t('inviteHint')}</p>
      <div className="row">
        <input type="email" required placeholder={t('inviteEmail')} aria-label={t('inviteEmail')} value={email}
          onChange={(e) => { setEmail(e.target.value); setInternal(null); }} style={{ flex: '1 1 240px' }} />
        <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
        <button className="btn primary">{t('inviteStart')}</button>
      </div>
      {internal !== null && (
        <p className="error" role="alert">
          {t('problem_address_internal')}{' '}
          {onShareInternal && <button type="button" className="btn small" onClick={() => onShareInternal(internal)}>{t('problemShareInternal')}</button>}
        </p>
      )}
      {workspace && preset !== null && (
        <p className="small muted">
          {t('inviteWorkspaceDefault', { name: workspace.name, period: preset === 'unlimited' ? t('grantUnlimited') : t('grantDays', { days: preset }) })}
        </p>
      )}
    </form>
  );
}

interface GrantRowProps {
  artifactId: string;
  grant: GrantView;
  canShare: boolean;
  onChanged(): void;
  onInvite(target: InviteTarget): void;
}

function GrantRow({ artifactId, grant, canShare, onChanged, onInvite }: GrantRowProps) {
  const { t, language } = useI18n();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('unlimited');
  const [date, setDate] = useState('');
  const active = grant.status === 'active';

  async function saveExpiry() {
    await adminApi.changeExpiry(artifactId, grant.id, expiryFrom(choice, date, new Date()));
    setEditing(false);
    onChanged();
  }

  async function revoke() {
    if (!window.confirm(t('grantRevokeConfirm', { email: grant.email }))) return;
    await adminApi.revoke(artifactId, grant.id);
    onChanged();
  }

  return (
    <tr>
      <td><strong>{grant.email}</strong><br /><span className="small muted">{grant.createdBy}</span></td>
      <td><span className={`tag ${grant.status}`}>{t(`grantStatus_${grant.status}`)}</span></td>
      <td>
        {editing ? (
          <span className="row">
            <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
            <button className="btn small primary" onClick={saveExpiry}>{t('save')}</button>
          </span>
        ) : (grant.expiresAt ? formatDate(language, grant.expiresAt) : t('grantUnlimited'))}
      </td>
      <td>
        {grant.lastInvitationAt ? formatDateTime(language, grant.lastInvitationAt)
          : <span className="tag expired">{t('grantNotInvited')}</span>}
      </td>
      <td>{grant.lastViewAt ? formatDateTime(language, grant.lastViewAt) : t('never')} <span className="muted">({grant.views})</span></td>
      <td>
        {active && canShare && (
          <div className="actions">
            <button className="btn small" onClick={() => onInvite({ kind: 'again', grantId: grant.id, email: grant.email, expiresAt: grant.expiresAt })}>
              {t('grantInviteAgain')}
            </button>
            {!editing && <button className="btn small" onClick={() => setEditing(true)}>{t('grantChangeExpiry')}</button>}
            <button className="btn small danger" onClick={revoke}>{t('grantRevoke')}</button>
          </div>
        )}
      </td>
    </tr>
  );
}

interface GrantsTableProps {
  artifactId: string;
  grants: readonly GrantView[];
  canShare: boolean;
  onChanged(): void;
  onInvite(target: InviteTarget): void;
}

/** Everybody ever invited to the artifact, with status, expiry, invitation and last view. */
export function GrantsTable({ artifactId, grants, canShare, onChanged, onInvite }: GrantsTableProps) {
  const { t } = useI18n();
  if (grants.length === 0) return <p className="muted">{t('grantEmpty')}</p>;
  return (
    <div className="tablewrap"><table>
      <thead>
        <tr>
          <th>{t('inviteEmail')}</th><th>{t('extColStatus')}</th><th>{t('grantExpires')}</th>
          <th>{t('grantInvited')}</th><th>{t('grantLastView')}</th><th />
        </tr>
      </thead>
      <tbody>
        {grants.map((grant) => (
          <GrantRow key={grant.id} artifactId={artifactId} grant={grant} canShare={canShare} onChanged={onChanged} onInvite={onInvite} />
        ))}
      </tbody>
    </table></div>
  );
}
