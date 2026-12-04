import { useEffect, useMemo, useState } from 'react';
import { Logo } from './components/Logo.js';
import { I18nContext, initialLanguage, translate, type I18n, type Language } from './i18n/index.js';
import { fetchMe } from './lib/api.js';
import { navigate, parseRoute, usePath, type Route } from './lib/router.js';
import type { Me } from './lib/types.js';
import { AdminArtifact } from './pages/AdminArtifact.js';
import { AdminList } from './pages/AdminList.js';
import { Externals } from './pages/Externals.js';
import { GuestList } from './pages/GuestList.js';
import { Internals } from './pages/Internals.js';
import { Login, NoAccess } from './pages/Login.js';
import { Viewer } from './pages/Viewer.js';

const ADMIN_NAV = [
  { path: '/admin', label: 'navArtifacts', pages: ['adminList', 'adminArtifact'] },
  { path: '/admin/externe', label: 'navExternals', pages: ['externals'] },
  { path: '/admin/interne', label: 'navInternals', pages: ['internals'] },
] as const;

function isAdmin(me: Me | null): boolean {
  return me?.provider === 'aad' && me.roles.includes('share_admin');
}

function Header({ me, i18n, route }: { me: Me | null; i18n: I18n; route: Route }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <span className="brand"><Logo /><span className="brand-product">{i18n.t('product')}</span></span>
        {isAdmin(me) && (
          <nav className="topnav">
            {ADMIN_NAV.map((item) => (
              <button key={item.path} className={(item.pages as readonly string[]).includes(route.page) ? 'on' : ''}
                onClick={() => navigate(item.path)}>{i18n.t(item.label)}</button>
            ))}
          </nav>
        )}
        <span className="spacer" />
        <button className="linkish" onClick={() => i18n.setLanguage(i18n.language === 'de' ? 'en' : 'de')}>{i18n.t('language')}</button>
        {me && <span className="who">{me.email}</span>}
        {me && <a href="/.auth/logout?post_logout_redirect_uri=/">{i18n.t('signOut')}</a>}
      </div>
    </header>
  );
}

/**
 * The page shown depends on the provider and role. The same rules hold in the API and in the
 * routes of web/staticwebapp.config.json; this is only the presentation.
 */
function Page({ me, route }: { me: Me; route: Route }) {
  const admin = isAdmin(me);
  const guest = me.provider === 'externalid' && me.roles.includes('guest');

  useEffect(() => {
    if (admin && route.page === 'guestList') navigate('/admin');
  }, [admin, route.page]);

  if (admin) {
    if (route.page === 'adminArtifact') return <AdminArtifact id={route.id} senderEmail={me.email} />;
    if (route.page === 'externals') return <Externals />;
    if (route.page === 'internals') return <Internals />;
    return <AdminList />;
  }
  if (guest) {
    if (route.page === 'viewer') return <Viewer id={route.id} />;
    return <GuestList />;
  }
  return <NoAccess />;
}

export function App() {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const route = parseRoute(usePath());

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
      <Header me={me ?? null} i18n={i18n} route={route} />
      {me === undefined && <main><p className="muted">{i18n.t('loading')}</p></main>}
      {me === null && <Login />}
      {me && <Page me={me} route={route} />}
    </I18nContext.Provider>
  );
}
