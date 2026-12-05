import { useState } from 'react';
import { formatDate, useI18n, type Language } from '../i18n/index.js';
import { problemKey } from '../lib/problems.js';
import { adminApi } from '../lib/api.js';
import { useEscape } from '../lib/useEscape.js';
import { bodyToHtml, draftInvitation } from '../lib/invitation.js';
import { mailConfigured, sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import type { Artifact } from '../lib/types.js';
import { localized } from '../lib/variants.js';

/** A new invitation (shares on send) or a repeated one for an existing grant. */
export type InviteTarget =
  | { kind: 'new'; email: string; expiresAt: string | null }
  | { kind: 'again'; grantId: string; email: string; expiresAt: string | null };

interface Props {
  artifact: Artifact;
  target: InviteTarget;
  senderEmail: string;
  onDone(message: string, ok: boolean): void;
  onCancel(): void;
}

/**
 * The sender sees and edits the exact text. On "send" the artifact is shared with the address
 * (for a new invitation), the mail goes out from the sender's own mailbox and the invitation is
 * recorded. Nothing happens before the click.
 */
export function InviteDialog({ artifact, target, senderEmail, onDone, onCancel }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const link = portalUrl(`/a/${artifact.id}`);
  const draft = (language: Language) => draftInvitation({
    language,
    title: localized(language, artifact.title, artifact.titleEn),
    link,
    email: target.email,
    expiresAt: target.expiresAt,
    sender: senderEmail,
  });
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [subject, setSubject] = useState(draft(uiLanguage).subject);
  const [body, setBody] = useState(draft(uiLanguage).body);
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);
  const [message, setMessage] = useState<string | null>(null);
  const access = target.expiresAt ? formatDate(uiLanguage, target.expiresAt) : t('grantUnlimited');

  function switchLanguage(next: Language) {
    setLanguage(next);
    setSubject(draft(next).subject);
    setBody(draft(next).body);
  }

  async function send() {
    setBusy(true);
    setMessage(null);
    let grantId = target.kind === 'again' ? target.grantId : '';
    try {
      if (target.kind === 'new') grantId = (await adminApi.grant(artifact.id, target.email, target.expiresAt)).id;
    } catch (error) {
      setMessage(t(problemKey(error)));
      setBusy(false);
      return;
    }
    try {
      await sendFromOwnMailbox(senderEmail, { to: target.email, subject, html: bodyToHtml(body, link) });
      await adminApi.recordInvitation(artifact.id, grantId);
      onDone(t('inviteSent', { email: target.email }), true);
    } catch (error) {
      const reason = error instanceof WrongAccountError
        ? t('inviteWrongAccount', { account: error.account, email: senderEmail })
        : '';
      if (target.kind === 'again') {
        setMessage(reason || t('error'));
        setBusy(false);
        return;
      }
      // The grant exists now; the list shows it as "shared, e-mail not sent" with "invite again".
      onDone(`${reason} ${t('inviteGrantedNotSent', { email: target.email })}`.trim(), false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <span className="eyebrow">{t('inviteSection')}</span>
        <h2>{t('inviteTitle', { email: target.email })}</h2>
        <p className="small muted">{t('inviteFrom', { email: senderEmail })}</p>
        <p className="small"><span className="tag active">{t('inviteAccess', { access })}</span></p>
        {!mailConfigured() && <p className="warnbox">{t('inviteNotConfigured')}</p>}
        <label className="field"><span>{t('inviteLanguage')}</span>
          <span className="seg">
            {(['de', 'en'] as const).map((item) => (
              <button type="button" key={item} className={language === item ? 'on' : ''} onClick={() => switchLanguage(item)}>{t(`lang_${item}`)}</button>
            ))}
          </span>
        </label>
        <label className="field"><span>{t('inviteSubject')}</span>
          <input value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="field"><span>{t('inviteBody')}</span>
          <textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        {message && <p className="error">{message}</p>}
        <div className="actions">
          <button className="btn" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
          <button className="btn primary" onClick={send} disabled={busy || !mailConfigured() || !subject.trim() || !body.trim()}>
            {target.kind === 'new' ? t('inviteSend') : t('inviteSendAgain')}
          </button>
        </div>
      </div>
    </div>
  );
}
