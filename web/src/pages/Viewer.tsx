import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { Device, Language, OpenedArtifact } from '../lib/types.js';
import { detectDevice, DEVICES, deviceOf, LANGUAGES, languageOf, localized, variantKey } from '../lib/variants.js';
import { Frame } from './Frame.js';

/**
 * Opens the version that fits the viewer's language and screen. The viewer can switch to every
 * language and view that exists; the API picks the next best when a combination is missing.
 */
export function Viewer({ id }: { id: string }) {
  const { t, language: uiLanguage } = useI18n();
  const [wish, setWish] = useState<{ language: Language; device: Device }>({ language: uiLanguage, device: detectDevice() });
  const [opened, setOpened] = useState<OpenedArtifact | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    guestApi.open(id, wish.language, wish.device).then(setOpened, () => setFailed(true));
  }, [id, wish]);

  const shown = opened ? { language: languageOf(opened.variant), device: deviceOf(opened.variant) } : wish;
  const exists = (language: Language, device: Device) => opened?.variants.includes(variantKey(language, device)) ?? false;
  const hasLanguage = (language: Language) => DEVICES.some((device) => exists(language, device));
  const hasDevice = (device: Device) => LANGUAGES.some((language) => exists(language, device));
  const fallback = opened && opened.variant !== variantKey(wish.language, wish.device);
  const variantName = (language: Language, device: Device) =>
    t('variant_label', { language: t(`lang_${language}`), device: t(`device_${device}`) });

  return (
    <main className="wide">
      <div className="viewer-bar">
        <button className="btn" onClick={() => navigate('/')}>{t('back')}</button>
        {opened && <h1>{localized(uiLanguage, opened.title, opened.titleEn)}</h1>}
        <span className="spacer" />
        {opened && LANGUAGES.filter(hasLanguage).length > 1 && (
          <span className="seg" role="group" aria-label={t('viewerLanguage')}>
            {LANGUAGES.map((language) => (
              <button key={language} className={shown.language === language ? 'on' : ''} disabled={!hasLanguage(language)}
                onClick={() => setWish({ ...wish, language })}>{language.toUpperCase()}</button>
            ))}
          </span>
        )}
        {opened && DEVICES.filter(hasDevice).length > 1 && (
          <span className="seg" role="group" aria-label={t('viewerDevice')}>
            {DEVICES.map((device) => (
              <button key={device} className={shown.device === device ? 'on' : ''} disabled={!hasDevice(device)}
                onClick={() => setWish({ ...wish, device })}>{t(`device_${device}`)}</button>
            ))}
          </span>
        )}
        {opened && <a className="btn ghost" href={opened.contentUrl} target="_blank" rel="noreferrer noopener">{t('openNewTab')}</a>}
      </div>
      {fallback && <p className="small muted viewer-bar">{t('viewerFallback', { variant: variantName(shown.language, shown.device) })}</p>}
      {failed && <div className="panel"><p className="error">{t('notAvailable')}</p></div>}
      {!failed && !opened && <p className="muted">{t('loading')}</p>}
      {opened && (
        <Frame key={opened.contentUrl} url={opened.contentUrl} contentType={opened.contentType}
          title={localized(uiLanguage, opened.title, opened.titleEn)} device={shown.device} />
      )}
    </main>
  );
}
