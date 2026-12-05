import { useState } from 'react';
import { translate, useI18n, type Language } from '../i18n/index.js';
import { bodyToHtml, draftMemberMail } from '../lib/invitation.js';
import { useEscape } from '../lib/useEscape.js';
import { mailConfigured, sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import type { Artifact, ArtifactMember } from '../lib/types.js';
import { localized } from '../lib/variants.js';

interface Props {
  artifact: Artifact;
  member: ArtifactMember;
  senderEmail: string;
  onClose(): void;
}

/**
 * Optional note to a colleague after sharing internally: same mechanism as the invitation, from
 * the sender's own mailbox after seeing the exact text. The membership exists already; the mail
 * only informs, so nothing is recorded.
 */
export function MemberMailDialog({ artifact, member, senderEmail, onClose }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const link = portalUrl(`/admin/a/${artifact.id}`);
  const draft = (language: Language) => draftMemberMail({
    language,
    title: localized(language, artifact.title, artifact.titleEn),
    link,
    rights: translate(language, `memberAccess_${member.level}`),
    sender: senderEmail,
  });
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [subject, setSubject] = useState(draft(uiLanguage).subject);
  const [body, setBody] = useState(draft(uiLanguage).body);
  const [busy, setBusy] = useState(false);
  useEscape(onClose, !busy);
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
      await sendFromOwnMailbox(senderEmail, { to: member.email, subject, html: bodyToHtml(body, link) });
      onClose();
    } catch (error) {
      setMessage(error instanceof WrongAccountError ? t('inviteWrongAccount', { account: error.account, email: senderEmail }) : t('error'));
      setBusy(false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <span className="eyebrow">{t('membersSection')}</span>
        <h2>{t('memberMailTitle', { email: member.email })}</h2>
        <p className="small muted">{t('inviteFrom', { email: senderEmail })}</p>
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
          <textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        {message && <p className="error">{message}</p>}
        <div className="actions">
          <button className="btn" onClick={onClose} disabled={busy}>{t('memberMailSkip')}</button>
          <button className="btn primary" onClick={send} disabled={busy || !mailConfigured() || !subject.trim() || !body.trim()}>
            {t('inviteSendAgain')}
          </button>
        </div>
      </div>
    </div>
  );
}
