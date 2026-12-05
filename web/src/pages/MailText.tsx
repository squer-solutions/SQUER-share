import { useState } from 'react';
import { useI18n, type Language } from '../i18n/index.js';
import { mailConfigured } from '../lib/mail.js';

export interface MailDraft {
  subject: string;
  body: string;
}

export interface MailText extends MailDraft {
  language: Language;
  /** Fills subject and text with the proposal in the current language; called when the step opens. */
  reset(): void;
  switchLanguage(next: Language): void;
  setSubject(value: string): void;
  setBody(value: string): void;
  /** Mail is set up and neither field is empty. */
  ready: boolean;
}

/** Subject and text of a mail the sender sees and may change before it leaves their own mailbox. */
export function useMailText(draft: (language: Language) => MailDraft): MailText {
  const { language: uiLanguage } = useI18n();
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [text, setText] = useState<MailDraft>({ subject: '', body: '' });
  return {
    ...text,
    language,
    reset: () => setText(draft(language)),
    switchLanguage: (next) => { setLanguage(next); setText(draft(next)); },
    setSubject: (subject) => setText((current) => ({ ...current, subject })),
    setBody: (body) => setText((current) => ({ ...current, body })),
    ready: mailConfigured() && text.subject.trim() !== '' && text.body.trim() !== '',
  };
}

/** Language switch, subject and text; the same fields as in the invitation of one artifact. */
export function MailFields({ text, senderEmail, rows = 12 }: { text: MailText; senderEmail: string; rows?: number }) {
  const { t } = useI18n();
  return (
    <>
      <p className="small muted">{t('inviteFrom', { email: senderEmail })}</p>
      {!mailConfigured() && <p className="warnbox">{t('inviteNotConfigured')}</p>}
      <label className="field"><span>{t('inviteLanguage')}</span>
        <span className="seg">
          {(['de', 'en'] as const).map((item) => (
            <button type="button" key={item} className={text.language === item ? 'on' : ''} onClick={() => text.switchLanguage(item)}>{t(`lang_${item}`)}</button>
          ))}
        </span>
      </label>
      <label className="field"><span>{t('inviteSubject')}</span>
        <input value={text.subject} maxLength={250} onChange={(e) => text.setSubject(e.target.value)} /></label>
      <label className="field"><span>{t('inviteBody')}</span>
        <textarea rows={rows} value={text.body} onChange={(e) => text.setBody(e.target.value)} /></label>
    </>
  );
}
