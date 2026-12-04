import { useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { GuestArtifact } from '../lib/types.js';
import { localized } from '../lib/variants.js';
import { VariantTags } from './VariantTags.js';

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
              <button className="btn primary" onClick={() => navigate(`/a/${item.id}`)}>{t('open')}</button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
