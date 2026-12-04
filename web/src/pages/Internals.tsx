import { Fragment, useEffect, useState } from 'react';
import { formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { InternalPerson } from '../lib/types.js';

/**
 * Who at SQUER published and shared what, inside and outside: one row per person, their artifacts
 * on demand. Employees see only artifacts they may see; admins all.
 */
export function Internals() {
  const { t, language } = useI18n();
  const [items, setItems] = useState<InternalPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    adminApi.internals().then(setItems, () => setFailed(true));
  }, []);

  return (
    <main>
      <div className="page-head"><div><span className="eyebrow">{t('intEyebrow')}</span><h1>{t('intTitle')}</h1></div></div>
      <section className="panel">
        {failed && <p className="error">{t('error')}</p>}
        {!failed && !items && <p className="muted">{t('loading')}</p>}
        {items?.length === 0 && <p className="muted">{t('intEmpty')}</p>}
        {items && items.length > 0 && (
          <div className="tablewrap"><table>
            <thead>
              <tr>
                <th>{t('intColEmail')}</th><th className="num">{t('intColCreated')}</th><th className="num">{t('intColActiveGrants')}</th>
                <th className="num">{t('intColInvitations')}</th><th>{t('intColLastActivity')}</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((person) => (
                <Fragment key={person.email}>
                  <tr className="clickable" onClick={() => setOpen(open === person.email ? null : person.email)}>
                    <td><strong>{person.email}</strong></td>
                    <td className="num">{person.artifactsCreated}</td>
                    <td className="num">{person.activeGrantsGiven}</td>
                    <td className="num">{person.invitationsSent}</td>
                    <td>{person.lastActivityAt ? formatDateTime(language, person.lastActivityAt) : t('never')}</td>
                    <td><button className="btn small ghost">{open === person.email ? t('hideDetails') : t('showDetails')}</button></td>
                  </tr>
                  {open === person.email && person.activities.map((item) => (
                    <tr key={item.artifactId} className="sub clickable" onClick={() => navigate(`/admin/a/${item.artifactId}`)}>
                      <td>
                        {item.artifactTitle}{' '}
                        {item.owner && <span className="tag brand">{t('membersOwner')}</span>}{' '}
                        {!item.owner && item.created && <span className="tag brand">{t('intCreatedTag')}</span>}{' '}
                        {item.memberAccess && <span className="tag">{t('intMemberTag', { access: t(`memberAccess_${item.memberAccess}`) })}</span>}{' '}
                        {item.grantsGiven > 0 && <span className="tag">{t('intSharedTag')}</span>}{' '}
                        {item.archived && <span className="tag">{t('adminArchived')}</span>}
                        {item.deleted && <span className="tag revoked">{t('trashTag')}</span>}
                      </td>
                      <td />
                      <td className="num">{item.activeGrantsGiven}</td>
                      <td className="num">{item.invitationsSent}</td>
                      <td /><td />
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
