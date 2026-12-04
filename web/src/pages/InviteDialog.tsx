import { useState } from 'react';
import { useI18n, type Language } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { bodyToHtml, draftInvitation } from '../lib/invitation.js';
import { mailConfigured, sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import type { Artifact, GrantView } from '../lib/types.js';

interface Props {
  artifact: Artifact;
  grant: GrantView;
  senderEmail: string;
  onDone(): void;
  onCancel(): void;
}

/** The sender sees and edits the exact text; nothing is sent before the click on "send". */
export function InviteDialog({ artifact, grant, senderEmail, onDone, onCancel }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const link = portalUrl(`/a/${artifact.id}`);
  const draft = (language: Language) => draftInvitation({
    language, title: artifact.title, link, email: grant.email, expiresAt: grant.expiresAt, sender: senderEmail,
  });
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [subject, setSubject] = useState(draft(uiLanguage).subject);
  const [body, setBody] = useState(draft(uiLanguage).body);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function switchLanguage(next: Language) {
    setLanguage(next);
    setSubject(draft(next).subject);
    setBody(draft(next).body);
  }

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      await sendFromOwnMailbox(senderEmail, { to: grant.email, subject, html: bodyToHtml(body, link) });
      await adminApi.recordInvitation(artifact.id, grant.id);
      onDone();
    } catch (error) {
      setMessage(error instanceof WrongAccountError
        ? t('inviteWrongAccount', { account: error.account, email: senderEmail })
        : t('error'));
      setBusy(false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <h2>{t('inviteTitle', { email: grant.email })}</h2>
        <p className="muted small">{t('inviteFrom', { email: senderEmail })}</p>
        {!mailConfigured() && <p className="error">{t('inviteNotConfigured')}</p>}
        <label>{t('inviteLanguage')}
          <select value={language} onChange={(e) => switchLanguage(e.target.value === 'en' ? 'en' : 'de')}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>{t('inviteSubject')}<input value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} /></label>
        <label>{t('inviteBody')}<textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        {message && <p className="error">{message}</p>}
        <div className="actions">
          <button onClick={onCancel} disabled={busy}>{t('inviteCancel')}</button>
          <button className="primary" onClick={send} disabled={busy || !mailConfigured() || !subject.trim() || !body.trim()}>
            {t('inviteSend')}
          </button>
        </div>
      </div>
    </div>
  );
}
