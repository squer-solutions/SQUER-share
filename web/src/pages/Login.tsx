import { useI18n } from '../i18n/index.js';
import { loginUrl, logoutUrl } from '../lib/login.js';
import { usePath } from '../lib/router.js';

/**
 * Landing page without sign-in: two ways, chosen by the person (S-60). Externals go to the
 * one-time code, SQUER people to the SQUER sign-in. The page asks for no address itself, so the
 * address is typed exactly once, at the sign-in service. After sign-in, people return to the page
 * they came for, e.g. /a/<id>; only paths of this app are accepted (lib/login.ts).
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
        <div className="login-form">
          <a className="btn primary big" href={loginUrl('externalid', path)}>{t('loginGuestButton')}</a>
        </div>
        <p className="small muted">{t('loginNextStep')}</p>
        <p className="small">{t('loginStaffQuestion')} <a href={loginUrl('aad', path)}>{t('loginStaffLink')}</a></p>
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
        <div className="actions"><a className="btn" href={logoutUrl('/')}>{t('signOut')}</a></div>
      </section>
    </main>
  );
}
