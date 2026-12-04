import { useEffect, useMemo, useState } from 'react';
import { I18nContext, initialLanguage, translate, type I18n, type Language } from './i18n/index.js';
import { fetchMe } from './lib/api.js';
import { navigate, parseRoute, usePath } from './lib/router.js';
import type { Me } from './lib/types.js';
import { AdminArtifact } from './pages/AdminArtifact.js';
import { AdminList } from './pages/AdminList.js';
import { GuestList } from './pages/GuestList.js';
import { Login, NoAccess } from './pages/Login.js';
import { Viewer } from './pages/Viewer.js';

function Header({ me, i18n }: { me: Me | null; i18n: I18n }) {
  return (
    <header>
      <strong>{i18n.t('appName')}</strong>
      <span className="spacer" />
      <button className="link" onClick={() => i18n.setLanguage(i18n.language === 'de' ? 'en' : 'de')}>{i18n.t('language')}</button>
      {me && <span className="muted small">{me.email}</span>}
      {me && <a href="/.auth/logout?post_logout_redirect_uri=/">{i18n.t('signOut')}</a>}
    </header>
  );
}

/**
 * The page shown depends on the provider and role. The same rules hold in the API and in the
 * routes of web/staticwebapp.config.json; this is only the presentation.
 */
function Page({ me }: { me: Me }) {
  const route = parseRoute(usePath());
  const isAdmin = me.provider === 'aad' && me.roles.includes('share_admin');
  const isGuest = me.provider === 'externalid' && me.roles.includes('guest');

  useEffect(() => {
    if (isAdmin && route.page === 'guestList') navigate('/admin');
  }, [isAdmin, route.page]);

  if (isAdmin) {
    if (route.page === 'adminArtifact') return <AdminArtifact id={route.id} senderEmail={me.email} />;
    return <AdminList />;
  }
  if (isGuest) {
    if (route.page === 'viewer') return <Viewer id={route.id} />;
    return <GuestList />;
  }
  return <NoAccess />;
}

export function App() {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const i18n = useMemo<I18n>(() => ({
    language,
    setLanguage: (next) => {
      setLanguageState(next);
      try { localStorage.setItem('language', next); } catch { /* storage may be blocked */ }
    },
    t: (key, values) => translate(language, key, values),
  }), [language]);

  useEffect(() => {
    fetchMe().then(setMe, () => setMe(null));
  }, []);

  useEffect(() => { document.documentElement.lang = language; }, [language]);

  return (
    <I18nContext.Provider value={i18n}>
      <Header me={me ?? null} i18n={i18n} />
      {me === undefined && <main><p className="muted">{i18n.t('loading')}</p></main>}
      {me === null && <Login />}
      {me && <Page me={me} />}
    </I18nContext.Provider>
  );
}
