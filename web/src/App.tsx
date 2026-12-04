import { useEffect, useMemo, useState } from 'react';
import { Logo } from './components/Logo.js';
import { I18nContext, initialLanguage, translate, type I18n, type Language } from './i18n/index.js';
import { fetchMe } from './lib/api.js';
import { navigate, parseRoute, usePath, type Route } from './lib/router.js';
import { deviceOf, languageOf } from './lib/variants.js';
import { isAdmin, isInternal, type Me } from './lib/types.js';
import { AdminArtifact } from './pages/AdminArtifact.js';
import { AdminList } from './pages/AdminList.js';
import { Externals } from './pages/Externals.js';
import { GuestList } from './pages/GuestList.js';
import { Internals } from './pages/Internals.js';
import { Login, NoAccess } from './pages/Login.js';
import { Viewer } from './pages/Viewer.js';

const ADMIN_NAV = [
  { path: '/admin', label: 'navArtifacts', pages: ['adminList', 'adminArtifact', 'trash'] },
  { path: '/admin/externe', label: 'navExternals', pages: ['externals'] },
  { path: '/admin/interne', label: 'navInternals', pages: ['internals'] },
] as const;

function roleLabel(me: Me): 'roleAdmin' | 'roleEmployee' | 'roleGuest' | undefined {
  if (isAdmin(me)) return 'roleAdmin';
  if (isInternal(me)) return 'roleEmployee';
  if (me.provider === 'externalid' && me.roles.includes('guest')) return 'roleGuest';
  return undefined;
}

function Header({ me, i18n, route }: { me: Me | null; i18n: I18n; route: Route }) {
  return (
    <header className={route.page === 'viewer' || route.page === 'adminPreview' ? 'topbar viewing' : 'topbar'}>
      <div className="topbar-in">
        <span className="brand"><Logo /><span className="brand-product">{i18n.t('product')}</span></span>
        {isInternal(me) && (
          <nav className="topnav">
            {ADMIN_NAV.map((item) => (
              <button key={item.path} className={(item.pages as readonly string[]).includes(route.page) ? 'on' : ''}
                onClick={() => navigate(item.path)}>{i18n.t(item.label)}</button>
            ))}
          </nav>
        )}
        <span className="spacer" />
        <button className="linkish" onClick={() => i18n.setLanguage(i18n.language === 'de' ? 'en' : 'de')}>{i18n.t('language')}</button>
        {me && (
          <span className="who">
            <span className="who-label">{i18n.t('signedInAs')}</span> <span className="who-email">{me.email}</span>
            {roleLabel(me) && <span className="who-role">{i18n.t(roleLabel(me) ?? 'roleGuest')}</span>}
          </span>
        )}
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
  const internal = isInternal(me);
  const guest = me.provider === 'externalid' && me.roles.includes('guest');

  useEffect(() => {
    if (internal && route.page === 'guestList') navigate('/admin');
  }, [internal, route.page]);

  // One link and one viewer for everybody (S-30); the API decides by grant or by right.
  if (route.page === 'viewer' && (internal || guest)) {
    return <Viewer key={route.id} id={route.id} internal={internal} initialLanguage={route.language} />;
  }
  if (internal) {
    if (route.page === 'adminPreview') {
      return <Viewer key={`${route.id}/${route.variant}`} id={route.id} internal
        initialLanguage={languageOf(route.variant)} initialDevice={deviceOf(route.variant)} />;
    }
    if (route.page === 'adminArtifact') return <AdminArtifact key={route.id} id={route.id} me={me} {...(route.view ? { view: route.view } : {})} />;
    if (route.page === 'externals') return <Externals me={me} />;
    if (route.page === 'internals') return <Internals />;
    // The trash is one of the places of the artifact area; its page is embedded there.
    if (route.page === 'trash') return <AdminList place={{ kind: 'trash' }} me={me} />;
    return <AdminList place={route.page === 'adminList' ? route.place : { kind: 'mine' }} me={me} />;
  }
  if (guest) return <GuestList />;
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
