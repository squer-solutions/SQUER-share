import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { translate, useI18n } from '../i18n/index.js';
import { addressProblem } from '../lib/addresses.js';
import { adminApi } from '../lib/api.js';
import { problemKey } from '../lib/problems.js';
import { useInternalDomains } from '../lib/settings.js';
import { useEscape } from '../lib/useEscape.js';
import { bodyToHtml, draftMemberMailMany } from '../lib/invitation.js';
import { sendFromOwnMailbox, WrongAccountError } from '../lib/mail.js';
import { portalUrl } from '../lib/portal.js';
import { MEMBER_LEVELS, type ArtifactSummary, type MemberLevel } from '../lib/types.js';
import { mayAdd } from '../lib/users.js';
import { localized } from '../lib/variants.js';
import { MailFields, useMailText } from './MailText.js';

interface Props {
  /** Fixed address when sharing more artifacts with a known colleague. */
  email?: string;
  senderEmail: string;
  /** Shown above the first step, e.g. the switch between external and internal. */
  header?: ReactNode;
  onDone(message: string, ok: boolean): void;
  onCancel(): void;
}

/**
 * Adds one colleague to several artifacts with one level. Offered are only artifacts where the
 * signed-in person may give this level to this address (lib/users.ts, mayAdd; the API decides).
 * Optionally a note goes out from the sender's own mailbox after they saw the exact text.
 */
export function InviteInternalDialog({ email: fixedEmail, senderEmail, header, onDone, onCancel }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const [artifacts, setArtifacts] = useState<ArtifactSummary[] | null>(null);
  const [email, setEmail] = useState(fixedEmail ?? '');
  const [level, setLevel] = useState<MemberLevel>('read');
  const [selected, setSelected] = useState<string[]>([]);
  const [notify, setNotify] = useState(true);
  const [step, setStep] = useState<'choose' | 'text'>('choose');
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    adminApi.list('all').then(setArtifacts, () => setMessage(t('error')));
    // loaded once per dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const target = email.trim().toLowerCase();
  // Only colleagues are added here (S-84); a fixed address is an entry that exists already.
  const domains = useInternalDomains();
  const wrong = fixedEmail ? null : addressProblem(target, 'internal', domains);
  const offered = wrong ? [] : (artifacts ?? []).filter((item) => mayAdd(item, senderEmail, target, level));
  const chosen = offered.filter((item) => selected.includes(item.id));
  const links = chosen.map((item) => portalUrl(`/admin/a/${item.id}`));
  const text = useMailText((language) => draftMemberMailMany({
    language,
    items: chosen.map((item) => ({ title: localized(language, item.title, item.titleEn), link: portalUrl(`/admin/a/${item.id}`) })),
    rights: translate(language, `memberAccess_${level}`),
    sender: senderEmail,
  }));

  function toggle(id: string) {
    setSelected(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  async function add(withMail: boolean) {
    setBusy(true);
    setMessage(null);
    let added = 0;
    try {
      for (const item of chosen) {
        await adminApi.addMember(item.id, { email: target, level });
        added += 1;
      }
    } catch (error) {
      if (added === 0) {
        setMessage(t(problemKey(error)));
        setBusy(false);
        return;
      }
      onDone(t('usersInternalPartly', { email: target, count: added }), false);
      return;
    }
    if (!withMail) {
      onDone(t('usersInternalDone', { email: target, count: added }), true);
      return;
    }
    try {
      await sendFromOwnMailbox(senderEmail, { to: target, subject: text.subject, html: bodyToHtml(text.body, links) });
      onDone(t('usersInternalDone', { email: target, count: added }), true);
    } catch (error) {
      const reason = error instanceof WrongAccountError ? t('inviteWrongAccount', { account: error.account, email: senderEmail }) : '';
      onDone(`${reason} ${t('usersInternalNotSent', { email: target, count: added })}`.trim(), false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!notify) {
      void add(false);
      return;
    }
    text.reset();
    setStep('text');
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <div className="panel">
        <span className="eyebrow">{t('membersSection')}</span>
        {step === 'choose' ? (
          <form className="stack" onSubmit={submit}>
            {header}
            <h2>{fixedEmail ? t('usersInternalMoreTitle', { email: fixedEmail }) : t('usersInternalTitle')}</h2>
            <p className="hint small">{t('usersInternalHint')}</p>
            <div className="grid2">
              {!fixedEmail && (
                <label className="field"><span>{t('inviteEmail')}</span>
                  <input type="email" required placeholder={t('membersEmail')} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              )}
              <label className="field"><span>{t('membersColAccess')}</span>
                <select value={level} onChange={(e) => setLevel(MEMBER_LEVELS.find((item) => item === e.target.value) ?? 'read')}>
                  {MEMBER_LEVELS.map((item) => <option key={item} value={item}>{t(`memberAccess_${item}`)}</option>)}
                </select>
              </label>
            </div>
            <div className="field"><span>{t('usersInternalArtifacts')}</span>
              {!artifacts && <p className="muted">{t('loading')}</p>}
              {wrong && <p className="error" role="alert">{t(wrong)}</p>}
              {artifacts && !wrong && offered.length === 0 && <p className="muted">{t('usersInternalNone')}</p>}
              {offered.length > 0 && (
                <div className="checklist">
                  {offered.map((item) => {
                    const current = item.members.find((member) => member.email === target);
                    return (
                      <label key={item.id} className="row">
                        <input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
                        <span>{localized(uiLanguage, item.title, item.titleEn)}</span>
                        {current && <span className="tag">{t('usersInternalCurrent', { level: t(`memberAccess_${current.level}`) })}</span>}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
            <label className="row"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {t('membersNotify')}</label>
            {message && <p className="error">{message}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
              <button className="btn primary" disabled={busy || chosen.length === 0 || target === ''}>
                {notify ? t('extInviteShowText') : t('usersInternalAdd')}
              </button>
            </div>
          </form>
        ) : (
          <div className="stack">
            <h2>{t('memberMailTitle', { email: target })}</h2>
            <p className="small">
              <span className="tag brand">{t(`memberAccess_${level}`)}</span>{' '}
              <span className="tag brand">{t('extInviteCount', { count: chosen.length })}</span>
            </p>
            <MailFields text={text} senderEmail={senderEmail} rows={10} />
            {message && <p className="error">{message}</p>}
            <div className="actions">
              <button className="btn" onClick={() => setStep('choose')} disabled={busy}>{t('back')}</button>
              <button className="btn primary" onClick={() => void add(true)} disabled={busy || !text.ready}>{t('usersInternalAddSend')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
