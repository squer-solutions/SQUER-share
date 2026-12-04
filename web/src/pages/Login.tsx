import { useI18n } from '../i18n/index.js';

/** Landing page without sign-in. After sign-in, guests return to the page they came from. */
export function Login() {
  const { t } = useI18n();
  const target = encodeURIComponent(window.location.pathname);
  return (
    <main className="narrow">
      <section className="login">
        <span className="eyebrow">{t('loginEyebrow')}</span>
        <h1>{t('loginTitle')}</h1>
        <p>{t('loginText')}</p>
        <div className="actions">
          <a className="btn primary big" href={`/.auth/login/externalid?post_login_redirect_uri=${target}`}>{t('loginGuest')}</a>
        </div>
        <p className="small"><a href="/.auth/login/aad?post_login_redirect_uri=/admin">{t('loginInternal')}</a></p>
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
