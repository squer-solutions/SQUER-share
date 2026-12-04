import { Fragment, useEffect, useState } from 'react';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { ExternalPerson } from '../lib/types.js';

/** Who outside SQUER can see what: one row per address, its artifacts on demand. */
export function Externals() {
  const { t, language } = useI18n();
  const [items, setItems] = useState<ExternalPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    adminApi.externals().then(setItems, () => setFailed(true));
  }, []);

  const needle = query.trim().toLowerCase();
  const shown = (items ?? []).filter((person) => needle === ''
    || person.email.includes(needle)
    || person.access.some((item) => item.artifactTitle.toLowerCase().includes(needle)));

  return (
    <main>
      <div className="page-head"><div><span className="eyebrow">{t('extEyebrow')}</span><h1>{t('extTitle')}</h1></div></div>
      <section className="panel">
        <input type="search" placeholder={t('extSearch')} aria-label={t('extSearch')} value={query} onChange={(e) => setQuery(e.target.value)} />
        {failed && <p className="error">{t('error')}</p>}
        {!failed && !items && <p className="muted">{t('loading')}</p>}
        {items?.length === 0 && <p className="muted">{t('extEmpty')}</p>}
        {shown.length > 0 && (
          <div className="tablewrap"><table>
            <thead>
              <tr><th>{t('extColEmail')}</th><th className="num">{t('extColActive')}</th><th>{t('extColLastView')}</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((person) => (
                <Fragment key={person.email}>
                  <tr className="clickable" onClick={() => setOpen(open === person.email ? null : person.email)}>
                    <td><strong>{person.email}</strong></td>
                    <td className="num">{person.activeCount}</td>
                    <td>{person.lastViewAt ? formatDateTime(language, person.lastViewAt) : t('never')}</td>
                    <td><button className="btn small ghost">{open === person.email ? t('hideDetails') : t('showDetails')}</button></td>
                  </tr>
                  {open === person.email && person.access.map((item) => (
                    <tr key={item.grantId} className="sub clickable" onClick={() => navigate(`/admin/a/${item.artifactId}`)}>
                      <td>
                        {item.artifactTitle}{' '}
                        {item.archived && <span className="tag">{t('adminArchived')}</span>}
                      </td>
                      <td className="num"><span className={`tag ${item.status}`}>{t(`grantStatus_${item.status}`)}</span></td>
                      <td className="small">
                        {t('grantExpires')}: {item.expiresAt ? formatDate(language, item.expiresAt) : t('grantUnlimited')}
                        {' · '}{t('adminColViews')}: {item.views}
                      </td>
                      <td className="small muted">{t('extColGrantedBy')}: {item.grantedBy}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </main>
  );
}
