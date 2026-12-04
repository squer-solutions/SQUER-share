import { useI18n } from '../i18n/index.js';
import { loginUrl } from '../lib/login.js';
import { usePath } from '../lib/router.js';

/**
 * Landing page without sign-in. After sign-in, externals and internal people return to the page
 * they came for, e.g. /a/<id>; only paths of this app are accepted as target (lib/login.ts).
 */
export function Login() {
  const { t } = useI18n();
  const path = usePath();
  return (
    <main className="narrow">
      <section className="login">
        <span className="eyebrow">{t('loginEyebrow')}</span>
        <h1>{t('loginTitle')}</h1>
        <p>{t('loginText')}</p>
        <div className="actions">
          <a className="btn primary big" href={loginUrl('externalid', path)}>{t('loginGuest')}</a>
        </div>
        <p className="small"><a href={loginUrl('aad', path)}>{t('loginInternal')}</a></p>
      </section>
    </main>
  );
}

export function NoAccess() {
  const { t } = useI18n();
  return (
    <main className="narrow">
      <section className="login">
        <p>{t('noAccess')}</p>
        <div className="actions"><a className="btn" href="/.auth/logout?post_logout_redirect_uri=/">{t('signOut')}</a></div>
      </section>
    </main>
  );
}
