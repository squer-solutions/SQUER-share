import { useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { logoutUrl } from '../lib/login.js';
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
    return <div className="actions"><button className="btn primary" onClick={() => navigate(viewerPath(item.id))}>{t('open')}</button></div>;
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

/** One shared artifact: what it is, who shared it, until when, and whether there is something new (S-62). */
function Card({ item }: { item: GuestArtifact }) {
  const { t, language } = useI18n();
  const description = localized(language, item.description, item.descriptionEn);
  return (
    <li className={item.mark ? 'card marked' : 'card'}>
      <div className="card-head">
        <h2>{localized(language, item.title, item.titleEn)}</h2>
        {item.mark === 'new' && <span className="tag new">{t('guestMarkNew')}</span>}
        {item.mark === 'updated' && (
          <span className="tag new">{t('guestMarkUpdated', { date: formatDate(language, item.contentUpdatedAt) })}</span>
        )}
      </div>
      {description && <p className="muted">{description}</p>}
      <VariantTags variants={item.variants} />
      <ul className="card-meta small muted">
        <li>{t('guestSharedBy', { email: item.sharedBy })}</li>
        {item.expiresAt === null && <li>{t('guestUnlimited')}</li>}
        {item.expiresAt !== null && !item.expiresSoon && <li>{t('guestUntil', { date: formatDate(language, item.expiresAt) })}</li>}
        {item.expiresAt !== null && item.expiresSoon && (
          <li><span className="tag expired">{t('guestExpiresSoon', { date: formatDate(language, item.expiresAt) })}</span></li>
        )}
      </ul>
      <OpenButtons item={item} />
    </li>
  );
}

/** Artifacts shared with the signed-in address, new and updated ones first (order from the API). */
export function GuestList({ email }: { email: string }) {
  const { t } = useI18n();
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
      {items?.length === 0 && (
        <section className="panel empty">
          <h2>{t('guestEmptyTitle')}</h2>
          <p>{t('guestEmpty')}</p>
          <p className="signed-in">{t('youAreSignedInAs')} <strong>{email}</strong></p>
          <p className="muted">{t('guestEmptyHint')}</p>
          <div className="actions"><a className="btn" href={logoutUrl('/')}>{t('guestOtherAddress')}</a></div>
        </section>
      )}
      {items && items.length > 0 && <ul className="cards">{items.map((item) => <Card key={item.id} item={item} />)}</ul>}
    </main>
  );
}
