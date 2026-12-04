import { useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { GuestArtifact } from '../lib/types.js';

export function GuestList() {
  const { t, language } = useI18n();
  const [items, setItems] = useState<GuestArtifact[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    guestApi.list().then(setItems, () => setFailed(true));
  }, []);

  if (failed) return <main><p className="error">{t('error')}</p></main>;
  if (!items) return <main><p className="muted">{t('loading')}</p></main>;
  return (
    <main>
      <h1>{t('guestTitle')}</h1>
      {items.length === 0 && <p className="muted">{t('guestEmpty')}</p>}
      <ul className="cards">
        {items.map((item) => (
          <li key={item.id} className="card">
            <h2>{item.title}</h2>
            {item.description && <p>{item.description}</p>}
            <p className="muted small">
              {item.expiresAt ? t('guestUntil', { date: formatDate(language, item.expiresAt) }) : t('guestUnlimited')}
            </p>
            <button className="primary" onClick={() => navigate(`/a/${item.id}`)}>{t('open')}</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
