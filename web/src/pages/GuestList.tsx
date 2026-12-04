import { useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import { viewerPath } from '../lib/routes.js';
import type { GuestArtifact } from '../lib/types.js';
import { languagesOf, localized } from '../lib/variants.js';
import { VariantTags } from './VariantTags.js';

/** One button per language; a single language needs no choice. Both lead to the viewer in the same tab. */
function OpenButtons({ item }: { item: GuestArtifact }) {
  const { t } = useI18n();
  const languages = languagesOf(item.variants);
  if (languages.length === 1) {
    return <button className="btn primary" onClick={() => navigate(viewerPath(item.id))}>{t('open')}</button>;
  }
  return (
    <div className="actions">
      {languages.map((language) => (
        <button key={language} className="btn primary" onClick={() => navigate(viewerPath(item.id, language))}>
          {t(`openIn_${language}`)}
        </button>
      ))}
    </div>
  );
}

/** Artifacts shared with the signed-in address. */
export function GuestList() {
  const { t, language } = useI18n();
  const [items, setItems] = useState<GuestArtifact[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    guestApi.list().then(setItems, () => setFailed(true));
  }, []);

  return (
    <main>
      <div className="page-head"><div><span className="eyebrow">{t('guestEyebrow')}</span><h1>{t('guestTitle')}</h1></div></div>
      {failed && <p className="error">{t('error')}</p>}
      {!failed && !items && <p className="muted">{t('loading')}</p>}
      {items?.length === 0 && <div className="panel"><p className="muted">{t('guestEmpty')}</p></div>}
      {items && items.length > 0 && (
        <ul className="cards">
          {items.map((item) => (
            <li key={item.id} className="card">
              <h2>{localized(language, item.title, item.titleEn)}</h2>
              {localized(language, item.description, item.descriptionEn) && (
                <p className="muted">{localized(language, item.description, item.descriptionEn)}</p>
              )}
              <VariantTags variants={item.variants} />
              <p className="small muted">
                {item.expiresAt ? t('guestUntil', { date: formatDate(language, item.expiresAt) }) : t('guestUnlimited')}
              </p>
              <OpenButtons item={item} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
