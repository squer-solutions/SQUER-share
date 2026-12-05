import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useI18n } from '../i18n/index.js';
import { adminApi, ApiError } from '../lib/api.js';
import type { Device, Language, OpenedArtifact } from '../lib/types.js';
import { DEVICES, deviceOf, languageOf, languagesOf, localized, variantKey } from '../lib/variants.js';
import { Frame } from './Frame.js';

type State = { status: 'loading' } | { status: 'open'; opened: OpenedArtifact } | { status: 'noFile' | 'failed' };

/**
 * The artifact inside the artifact page, exactly as the viewer shows it (pages/Viewer.tsx): the
 * same endpoint, the same sandboxed frame, a fresh one-time ticket for every load and every change
 * of language or view. `refresh` changes when a file was replaced, so the frame loads again.
 */
export function ArtifactPreview({ id, refresh }: { id: string; refresh: string }) {
  const { t, language: uiLanguage } = useI18n();
  const [language, setLanguage] = useState<Language>(uiLanguage);
  const [device, setDevice] = useState<Device>('desktop');
  const [state, setState] = useState<State>({ status: 'loading' });
  const [shown, setShown] = useState<OpenedArtifact | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    setState({ status: 'loading' });
    adminApi.open(id, language, device).then(
      (opened) => { if (current) { setShown(opened); setState({ status: 'open', opened }); } },
      (error: unknown) => { if (current) setState({ status: error instanceof ApiError && error.status === 400 ? 'noFile' : 'failed' }); },
    );
    return () => { current = false; };
  }, [id, language, device, refresh]);

  const shownLanguage = shown ? languageOf(shown.variant) : language;
  const shownDevice = shown ? deviceOf(shown.variant) : device;
  const languages = shown ? languagesOf(shown.variants) : [];
  const devices = shown ? DEVICES.filter((item) => shown.variants.includes(variantKey(shownLanguage, item))) : [];
  const title = shown ? localized(shownLanguage, shown.title, shown.titleEn) : '';
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;

  return (
    <section className="prev">
      <div className="chrome">
        {languages.length > 1 && (
          <div className="seg" role="group" aria-label={t('viewerLanguage')}>
            {languages.map((item) => (
              <button type="button" key={item} className={item === shownLanguage ? 'on' : ''} aria-pressed={item === shownLanguage}
                onClick={() => setLanguage(item)}>{t(`lang_${item}`)}</button>
            ))}
          </div>
        )}
        {devices.length > 1 && (
          <div className="seg" role="group" aria-label={t('viewerDevice')}>
            {devices.map((item) => (
              <button type="button" key={item} className={item === shownDevice ? 'on' : ''} aria-pressed={item === shownDevice}
                onClick={() => setDevice(item)}>{t(`device_${item}`)}</button>
            ))}
          </div>
        )}
        <span className="spacer" />
        {canFullscreen && state.status === 'open' && (
          <button type="button" className="btn small ghost" onClick={() => { void stage.current?.requestFullscreen().catch(() => undefined); }}>
            <Icon name="expand" />{t('viewerFullscreen')}
          </button>
        )}
      </div>
      <div className="viewer-stage prev-stage" ref={stage}>
        {state.status === 'open' && (
          <Frame key={state.opened.contentUrl} url={state.opened.contentUrl} contentType={state.opened.contentType}
            title={title} device={deviceOf(state.opened.variant)} />
        )}
        {state.status === 'loading' && <p className="muted viewer-wait">{t('opening')}</p>}
        {state.status === 'noFile' && <p className="muted viewer-wait">{t('infoNoFile')}</p>}
        {state.status === 'failed' && <p className="error viewer-wait">{t('viewerFailed')}</p>}
      </div>
    </section>
  );
}
