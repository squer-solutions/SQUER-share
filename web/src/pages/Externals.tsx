import { Fragment, useCallback, useEffect, useState } from 'react';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { ExternalAccess, ExternalPerson, Me } from '../lib/types.js';
import { InvitePersonDialog } from './InvitePersonDialog.js';

/**
 * Who outside SQUER can see what: one row per address, its artifacts on demand. Employees see only
 * artifacts they may see; admins all. From here a person is invited to several artifacts at once.
 */
export function Externals({ me }: { me: Me }) {
  const { t, language } = useI18n();
  const [items, setItems] = useState<ExternalPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [inviting, setInviting] = useState<{ email?: string; excluded: string[] } | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(() => {
    adminApi.externals().then(setItems, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  async function revoke(person: ExternalPerson, item: ExternalAccess) {
    if (!window.confirm(t('grantRevokeConfirm', { email: person.email }))) return;
    try {
      await adminApi.revoke(item.artifactId, item.grantId);
      load();
    } catch {
      setNotice({ text: t('error'), ok: false });
    }
  }

  const activeIds = (person: ExternalPerson) =>
    person.access.filter((item) => item.status === 'active').map((item) => item.artifactId);

  const needle = query.trim().toLowerCase();
  const shown = (items ?? []).filter((person) => needle === ''
    || person.email.includes(needle)
    || person.access.some((item) => item.artifactTitle.toLowerCase().includes(needle)));

  return (
    <main>
      <div className="page-head">
        <div><span className="eyebrow">{t('extEyebrow')}</span><h1>{t('extTitle')}</h1></div>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setInviting({ excluded: [] })}>{t('extInvite')}</button>
      </div>
      {notice && <p className={notice.ok ? 'notice' : 'warnbox'}>{notice.text}</p>}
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
                    <td>
                      <div className="actions">
                        <button className="btn small ghost">{open === person.email ? t('hideDetails') : t('showDetails')}</button>
                        <button className="btn small" onClick={(e) => { e.stopPropagation(); setInviting({ email: person.email, excluded: activeIds(person) }); }}>
                          {t('extShareMore')}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {open === person.email && person.access.map((item) => (
                    <tr key={item.grantId} className="sub clickable" onClick={() => navigate(`/admin/a/${item.artifactId}`)}>
                      <td>
                        {item.artifactTitle}{' '}
                        {item.archived && <span className="tag">{t('adminArchived')}</span>}
                        {item.deleted && <span className="tag revoked">{t('trashTag')}</span>}
                      </td>
                      <td className="num"><span className={`tag ${item.status}`}>{t(`grantStatus_${item.status}`)}</span></td>
                      <td className="small">
                        {t('grantExpires')}: {item.expiresAt ? formatDate(language, item.expiresAt) : t('grantUnlimited')}
                        {' · '}{t('adminColViews')}: {item.views}
                      </td>
                      <td className="small muted">
                        {t('extColGrantedBy')}: {item.grantedBy}
                        {item.canShare && item.status === 'active' && (
                          <> <button className="btn small danger" onClick={(e) => { e.stopPropagation(); void revoke(person, item); }}>{t('grantRevoke')}</button></>
                        )}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {inviting && (
        <InvitePersonDialog
          email={inviting.email}
          excluded={inviting.excluded}
          senderEmail={me.email}
          onCancel={() => setInviting(null)}
          onDone={(text, ok) => { setInviting(null); setNotice({ text, ok }); load(); }}
        />
      )}
    </main>
  );
}
