import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { formatDate, useI18n, type Language } from '../i18n/index.js';
import { addressProblem } from '../lib/addresses.js';
import { adminApi } from '../lib/api.js';
import { problemKey } from '../lib/problems.js';
import { useInternalDomains } from '../lib/settings.js';
import { useEscape } from '../lib/useEscape.js';
import { bodyToHtml, draftMultiInvitation, expiryFrom } from '../lib/invitation.js';
import { mailConfigured, sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import type { ArtifactSummary } from '../lib/types.js';
import { localized } from '../lib/variants.js';
import { ExpiryPicker } from './ExpiryPicker.js';

interface Props {
  /** Fixed address when sharing more artifacts with a known person. */
  email?: string;
  /** Artifacts this person can already see; not offered again. */
  excluded?: readonly string[];
  senderEmail: string;
  /** Shown above the first step, e.g. the switch between external and internal in the user list. */
  header?: ReactNode;
  onDone(message: string, ok: boolean): void;
  onCancel(): void;
}

/**
 * Invites one person to several artifacts with one mail from the sender's own mailbox. Offered are
 * only artifacts the sender may share and that have a file. Step 1 chooses, step 2 shows the exact
 * text; only "send" shares (one grant per artifact), sends and records each invitation.
 */
export function InvitePersonDialog({ email: fixedEmail, excluded = [], senderEmail, header, onDone, onCancel }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const [artifacts, setArtifacts] = useState<ArtifactSummary[] | null>(null);
  const [email, setEmail] = useState(fixedEmail ?? '');
  const [selected, setSelected] = useState<string[]>([]);
  const [choice, setChoice] = useState('30');
  const [date, setDate] = useState('');
  const [step, setStep] = useState<'choose' | 'text'>('choose');
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    adminApi.list('all').then((items) => setArtifacts(items.filter((item) =>
      item.access.share && item.variants.length > 0 && item.archivedAt === null && !excluded.includes(item.id))), () => setMessage(t('error')));
    // excluded is fixed for the lifetime of the dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = (artifacts ?? []).filter((item) => selected.includes(item.id));
  const expiresAt = expiryFrom(choice, date, new Date());
  const links = chosen.map((item) => portalUrl(`/a/${item.id}`));
  const target = email.trim().toLowerCase();
  // Colleagues are shared with internally (S-85); a fixed address is a person invited already.
  const domains = useInternalDomains();
  const wrong = fixedEmail ? null : addressProblem(target, 'external', domains);

  function draft(next: Language) {
    return draftMultiInvitation({
      language: next,
      items: chosen.map((item) => ({ title: localized(next, item.title, item.titleEn), link: portalUrl(`/a/${item.id}`) })),
      email: target,
      expiresAt,
      sender: senderEmail,
    });
  }

  function showText(event: FormEvent) {
    event.preventDefault();
    const text = draft(language);
    setSubject(text.subject);
    setBody(text.body);
    setStep('text');
  }

  function switchLanguage(next: Language) {
    setLanguage(next);
    const text = draft(next);
    setSubject(text.subject);
    setBody(text.body);
  }

  function toggle(id: string) {
    setSelected(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  async function send() {
    setBusy(true);
    setMessage(null);
    const grants: { artifactId: string; grantId: string }[] = [];
    try {
      for (const item of chosen) grants.push({ artifactId: item.id, grantId: (await adminApi.grant(item.id, target, expiresAt)).id });
    } catch (error) {
      if (grants.length === 0) {
        setMessage(t(problemKey(error)));
        setBusy(false);
        return;
      }
      onDone(t('inviteManyPartly', { email: target, count: grants.length }), false);
      return;
    }
    try {
      await sendFromOwnMailbox(senderEmail, { to: target, subject, html: bodyToHtml(body, links) });
      for (const grant of grants) await adminApi.recordInvitation(grant.artifactId, grant.grantId);
      onDone(t('inviteManySent', { email: target, count: grants.length }), true);
    } catch (error) {
      const reason = error instanceof WrongAccountError ? t('inviteWrongAccount', { account: error.account, email: senderEmail }) : '';
      onDone(`${reason} ${t('inviteGrantedNotSent', { email: target })}`.trim(), false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <span className="eyebrow">{t('extInvite')}</span>
        {step === 'choose' ? (
          <form className="stack" onSubmit={showText}>
            {header}
            <h2>{fixedEmail ? t('extShareMoreTitle', { email: fixedEmail }) : t('extInvite')}</h2>
            <p className="hint small">{t('inviteHint')}</p>
            {!fixedEmail && (
              <label className="field"><span>{t('inviteEmail')}</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            )}
            {wrong && <p className="error" role="alert">{t(wrong)}</p>}
            <div className="field"><span>{t('extInviteArtifacts')}</span>
              {!artifacts && <p className="muted">{t('loading')}</p>}
              {artifacts?.length === 0 && <p className="muted">{t('extInviteNone')}</p>}
              <div className="checklist">
                {artifacts?.map((item) => (
                  <label key={item.id} className="row">
                    <input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
                    <span>{localized(uiLanguage, item.title, item.titleEn)}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="field"><span>{t('inviteDuration')}</span>
              <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
            </div>
            {message && <p className="error">{message}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={onCancel}>{t('cancel')}</button>
              <button className="btn primary" disabled={selected.length === 0 || target === '' || wrong !== null}>{t('extInviteShowText')}</button>
            </div>
          </form>
        ) : (
          <div className="stack">
            <h2>{t('inviteTitle', { email: target })}</h2>
            <p className="small muted">{t('inviteFrom', { email: senderEmail })}</p>
            <p className="small">
              <span className="tag active">{t('inviteAccess', { access: expiresAt ? formatDate(uiLanguage, expiresAt) : t('grantUnlimited') })}</span>{' '}
              <span className="tag brand">{t('extInviteCount', { count: chosen.length })}</span>
            </p>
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
              <textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} /></label>
            {message && <p className="error">{message}</p>}
            <div className="actions">
              <button className="btn" onClick={() => setStep('choose')} disabled={busy}>{t('back')}</button>
              <button className="btn primary" onClick={send} disabled={busy || !mailConfigured() || !subject.trim() || !body.trim()}>
                {t('inviteSend')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
