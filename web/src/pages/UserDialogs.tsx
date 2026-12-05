import { useEffect, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { useEscape } from '../lib/useEscape.js';
import { bodyToHtml, draftMultiInvitation, expiryFrom } from '../lib/invitation.js';
import { sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import type { UserKind, UserPerson } from '../lib/types.js';
import { changeable } from '../lib/users.js';
import { localized } from '../lib/variants.js';
import { ExpiryPicker } from './ExpiryPicker.js';
import { InviteInternalDialog } from './InviteInternalDialog.js';
import { InvitePersonDialog } from './InvitePersonDialog.js';
import { MailFields, useMailText } from './MailText.js';

interface InviteProps {
  /** Which kind opens first; with a fixed address the kind cannot be switched. */
  kind: UserKind;
  email?: string;
  /** Artifacts an external person can already open; not offered again. */
  excluded?: readonly string[];
  senderEmail: string;
  onDone(message: string, ok: boolean): void;
  onCancel(): void;
}

/** "Person einladen": one entry for both kinds, externals by mail invitation, colleagues as members. */
export function InviteUserDialog({ kind: initialKind, email, excluded, senderEmail, onDone, onCancel }: InviteProps) {
  const { t } = useI18n();
  const [kind, setKind] = useState<UserKind>(initialKind);
  const header = email ? undefined : (
    <span className="seg" role="tablist">
      {(['external', 'internal'] as const).map((item) => (
        <button type="button" role="tab" aria-selected={kind === item} key={item} className={kind === item ? 'on' : ''}
          onClick={() => setKind(item)}>{t(`usersKind_${item}`)}</button>
      ))}
    </span>
  );
  if (kind === 'internal') {
    return <InviteInternalDialog email={email} senderEmail={senderEmail} header={header} onDone={onDone} onCancel={onCancel} />;
  }
  return <InvitePersonDialog email={email} excluded={excluded} senderEmail={senderEmail} header={header} onDone={onDone} onCancel={onCancel} />;
}

interface ExpiryProps {
  title: string;
  hint?: string;
  onSave(expiresAt: string | null): Promise<void>;
  onCancel(): void;
}

/** One new end for one grant or for all grants of a person the signed-in person may change. */
export function ExpiryDialog({ title, hint, onSave, onCancel }: ExpiryProps) {
  const { t } = useI18n();
  const [choice, setChoice] = useState('30');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onSave(expiryFrom(choice, date, new Date()));
    setBusy(false);
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <form className="panel" onSubmit={submit}>
        <span className="eyebrow">{t('grantChangeExpiry')}</span>
        <h2>{title}</h2>
        {hint && <p className="hint small">{hint}</p>}
        <div className="field"><span>{t('inviteDuration')}</span>
          <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy}>{t('save')}</button>
        </div>
      </form>
    </div>
  );
}

interface ReinviteProps {
  person: UserPerson;
  senderEmail: string;
  onDone(message: string, ok: boolean): void;
  onCancel(): void;
}

/**
 * Sends the invitation again for the active grants the signed-in person may share: one mail with
 * every link from their own mailbox, after they saw the text. The grants stay as they are.
 */
export function ReinviteDialog({ person, senderEmail, onDone, onCancel }: ReinviteProps) {
  const { t } = useI18n();
  const grants = changeable(person).filter((item) => !item.archived && !item.deleted);
  const links = grants.map((item) => portalUrl(`/a/${item.artifactId}`));
  const ends = new Set(grants.map((item) => item.expiresAt));
  const [onlyEnd = null] = ends.size === 1 ? [...ends] : [];
  const text = useMailText((language) => draftMultiInvitation({
    language,
    items: grants.map((item) => ({
      title: localized(language, item.artifactTitle, item.artifactTitleEn), link: portalUrl(`/a/${item.artifactId}`),
    })),
    email: person.email,
    expiresAt: onlyEnd,
    sender: senderEmail,
  }));
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);
  const [message, setMessage] = useState<string | null>(null);

  // The proposal is drafted once when the dialog opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => text.reset(), []);

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      await sendFromOwnMailbox(senderEmail, { to: person.email, subject: text.subject, html: bodyToHtml(text.body, links) });
      for (const grant of grants) await adminApi.recordInvitation(grant.artifactId, grant.grantId);
      onDone(t('usersReinviteSent', { email: person.email, count: grants.length }), true);
    } catch (error) {
      setMessage(error instanceof WrongAccountError ? t('inviteWrongAccount', { account: error.account, email: senderEmail }) : t('error'));
      setBusy(false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <span className="eyebrow">{t('grantInviteAgain')}</span>
        <h2>{t('inviteTitle', { email: person.email })}</h2>
        <p className="hint small">{t('usersReinviteHint', { count: grants.length })}</p>
        <MailFields text={text} senderEmail={senderEmail} />
        {message && <p className="error">{message}</p>}
        <div className="actions">
          <button className="btn" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
          <button className="btn primary" onClick={() => void send()} disabled={busy || grants.length === 0 || !text.ready}>{t('inviteSendAgain')}</button>
        </div>
      </div>
    </div>
  );
}
