import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import { adminApi, ApiError, guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { Device, Language, OpenedArtifact } from '../lib/types.js';
import { DEVICES, detectDevice, deviceOf, languageOf, languagesOf, localized, variantKey } from '../lib/variants.js';
import { Frame } from './Frame.js';

type Problem = 'denied' | 'noFile' | 'failed';
type State = { status: 'loading' } | { status: 'open'; opened: OpenedArtifact } | { status: Problem };

interface Props {
  id: string;
  /** Decides the endpoint: internal people open by their right, externals by their grant. */
  internal: boolean;
  initialLanguage?: Language;
  initialDevice?: Device;
}

/** The API answers "not found" for unknown, not shared, expired and withdrawn alike; so does this page. */
function problemOf(error: unknown, internal: boolean): Problem {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 404 || status === 403) return 'denied';
  if (status === 400 && internal) return 'noFile';
  return 'failed';
}

/**
 * The one viewer for externals and internal people (S-30). The artifact always stays inside the
 * portal page, in a sandboxed frame from the content host; the address bar keeps /a/<id>.
 *
 * Tickets work once and only for a moment. So a ticket is fetched exactly when the frame is about to
 * load it: on mount (also after a reload), and again for every change of language or view. While a
 * new ticket is on its way the old frame is gone; no ticket URL is kept, linked or put into history.
 */
export function Viewer({ id, internal, initialLanguage, initialDevice }: Props) {
  const { t, language: uiLanguage } = useI18n();
  const [language, setLanguage] = useState<Language>(initialLanguage ?? uiLanguage);
  const [device, setDevice] = useState<Device>(initialDevice ?? detectDevice());
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: 'loading' });
  // What the bar shows; kept while the next ticket loads, so the bar does not flicker.
  const [shown, setShown] = useState<OpenedArtifact | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    setState({ status: 'loading' });
    const open = internal ? adminApi.open : guestApi.open;
    open(id, language, device).then(
      (opened) => { if (current) { setShown(opened); setState({ status: 'open', opened }); } },
      (error: unknown) => { if (current) setState({ status: problemOf(error, internal) }); },
    );
    return () => { current = false; };
  }, [id, internal, language, device, attempt]);

  const overview = internal ? '/admin' : '/';
  const backButton = <button className="btn" onClick={() => navigate(overview)}>{t('viewerBack')}</button>;

  if (state.status === 'denied') {
    return (
      <main className="narrow">
        <section className="login">
          <h1>{t('viewerDeniedTitle')}</h1>
          <p>{t('viewerDeniedText')}</p>
          <p>{t('viewerDeniedHint')}</p>
          <div className="actions">{backButton}</div>
        </section>
      </main>
    );
  }
  if (state.status === 'noFile' || state.status === 'failed') {
    return (
      <main className="narrow">
        <section className="login">
          <p className={state.status === 'failed' ? 'error' : undefined}>{t(state.status === 'failed' ? 'viewerFailed' : 'viewerNoFile')}</p>
          <div className="actions">
            {state.status === 'failed' && <button className="btn primary" onClick={() => setAttempt((count) => count + 1)}>{t('viewerRetry')}</button>}
            {state.status === 'noFile' && <button className="btn primary" onClick={() => navigate(`/admin/a/${id}`)}>{t('viewerManage')}</button>}
            {backButton}
          </div>
        </section>
      </main>
    );
  }

  const shownLanguage = shown ? languageOf(shown.variant) : language;
  const shownDevice = shown ? deviceOf(shown.variant) : device;
  const languages = shown ? languagesOf(shown.variants) : [];
  const devices = shown ? DEVICES.filter((item) => shown.variants.includes(variantKey(shownLanguage, item))) : [];
  const title = shown ? localized(shownLanguage, shown.title, shown.titleEn) : '';
  const mayManage = internal && shown?.access !== undefined && (shown.access.edit || shown.access.share);
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;

  return (
    <main className="viewer-page">
      <div className="viewer-bar">
        <button className="btn small" onClick={() => navigate(overview)} aria-label={t('viewerBack')} title={t('viewerBack')}>
          <span aria-hidden="true">←</span><span className="viewer-long">{t('viewerBack')}</span>
        </button>
        <h1 title={title}>{title}</h1>
        {languages.length > 1 && (
          <div className="seg" role="group" aria-label={t('viewerLanguage')}>
            {languages.map((item) => (
              <button key={item} className={item === shownLanguage ? 'on' : ''} aria-pressed={item === shownLanguage}
                title={t(`lang_${item}`)} onClick={() => setLanguage(item)}>{t(`viewerLang_${item}`)}</button>
            ))}
          </div>
        )}
        {internal && devices.length > 1 && (
          <div className="seg" role="group" aria-label={t('viewerDevice')}>
            {devices.map((item) => (
              <button key={item} className={item === shownDevice ? 'on' : ''} aria-pressed={item === shownDevice}
                onClick={() => setDevice(item)}>{t(`device_${item}`)}</button>
            ))}
          </div>
        )}
        {mayManage && <button className="btn small" onClick={() => navigate(`/admin/a/${id}`)}>{t('viewerManage')}</button>}
        {canFullscreen && (
          <button className="btn small" disabled={state.status !== 'open'}
            onClick={() => { void stage.current?.requestFullscreen().catch(() => undefined); }}>{t('viewerFullscreen')}</button>
        )}
      </div>
      <div className="viewer-stage" ref={stage}>
        {state.status === 'open'
          ? <Frame key={state.opened.contentUrl} url={state.opened.contentUrl} contentType={state.opened.contentType}
              title={title} device={deviceOf(state.opened.variant)} />
          : <p className="muted viewer-wait">{t('opening')}</p>}
      </div>
    </main>
  );
}
