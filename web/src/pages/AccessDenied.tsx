import { useI18n } from '../i18n/index.js';
import { accessRequestMailto } from '../lib/accessRequest.js';
import { logoutUrl } from '../lib/login.js';
import { portalUrl } from '../lib/portal.js';
import { navigate } from '../lib/router.js';
import { viewerPath } from '../lib/routes.js';

interface Props {
  id: string;
  /** Address of the signed-in person; empty when the caller does not know it. */
  email: string;
  /** Where "back" leads: the list of externals or the administration. */
  overview: string;
}

/**
 * "No access" with a next step (S-61), the same for externals and internal people. The page knows
 * nothing about the artifact: it gives no reason, names no owner, and the prepared mail has no
 * recipient. It only shows what the person already knows: their own address and the link.
 */
export function AccessDenied({ id, email, overview }: Props) {
  const { t } = useI18n();
  const path = viewerPath(id);
  const mail = accessRequestMailto(t('deniedMailSubject'), t('deniedMailBody', { link: portalUrl(path), email }));
  return (
    <main className="narrow">
      <section className="login">
        <h1>{t('viewerDeniedTitle')}</h1>
        <p>{t('viewerDeniedText')}</p>
        {email !== '' && <p className="signed-in">{t('youAreSignedInAs')} <strong>{email}</strong></p>}
        <div className="actions">
          <a className="btn primary" href={mail}>{t('deniedRequest')}</a>
          <a className="btn" href={logoutUrl(path)}>{t('deniedSwitch')}</a>
          <button className="btn ghost" onClick={() => navigate(overview)}>{t('viewerBack')}</button>
        </div>
        <p className="small muted">{t('deniedRequestHint')}</p>
      </section>
    </main>
  );
}
