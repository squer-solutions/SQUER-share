import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.js';
import { internalDomains, loginUrl, logoutUrl, providerFor } from '../lib/login.js';
import { leaveTo } from '../lib/portal.js';
import { usePath } from '../lib/router.js';

const INTERNAL_DOMAINS = internalDomains(import.meta.env.VITE_INTERNAL_DOMAINS);

/**
 * Landing page without sign-in: one field for the address, the page picks the sign-in (S-60).
 * Internal domains go to the SQUER sign-in, every other address to the one-time code. The address
 * stays in this field; it is neither stored nor sent nor written into a URL. After sign-in, people
 * return to the page they came for, e.g. /a/<id>; only paths of this app are accepted (lib/login.ts).
 */
export function Login() {
  const { t } = useI18n();
  const path = usePath();
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const provider = providerFor(email, INTERNAL_DOMAINS);
    if (provider === undefined) {
      setInvalid(true);
      return;
    }
    leaveTo(loginUrl(provider, path));
  }

  return (
    <main className="narrow">
      <section className="login">
        <span className="eyebrow">{t('loginEyebrow')}</span>
        <h1>{t('loginTitle')}</h1>
        <p>{t('loginText')}</p>
        <form className="login-form" onSubmit={submit} noValidate>
          <label className="field">
            <span>{t('loginEmailLabel')}</span>
            <input type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
              value={email} aria-invalid={invalid} aria-describedby={invalid ? 'login-error' : undefined}
              onChange={(event) => { setEmail(event.target.value); setInvalid(false); }} />
          </label>
          {invalid && <p id="login-error" className="error small" role="alert">{t('loginEmailInvalid')}</p>}
          <button type="submit" className="btn primary big">{t('loginContinue')}</button>
        </form>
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
