import { useEffect, useMemo, useState } from 'react';
import { Logo } from './components/Logo.js';
import { I18nContext, initialLanguage, translate, useI18n as useI18nOf, type I18n, type Language } from './i18n/index.js';
import { adminApi, fetchMe, guestApi } from './lib/api.js';
import { navigate, parseRoute, usePath, type Route } from './lib/router.js';
import { detectDevice, deviceOf, localized } from './lib/variants.js';
import { isAdmin, isInternal, type Me } from './lib/types.js';
import { AdminArtifact } from './pages/AdminArtifact.js';
import { AdminList } from './pages/AdminList.js';
import { Externals } from './pages/Externals.js';
import { GuestList } from './pages/GuestList.js';
import { Internals } from './pages/Internals.js';
import { Login, NoAccess } from './pages/Login.js';
import { Opening, type Opened } from './pages/Opening.js';
import { Trash } from './pages/Trash.js';

const ADMIN_NAV = [
  { path: '/admin', label: 'navArtifacts', pages: ['adminList', 'adminArtifact'] },
  { path: '/admin/externe', label: 'navExternals', pages: ['externals'] },
  { path: '/admin/interne', label: 'navInternals', pages: ['internals'] },
  { path: '/admin/papierkorb', label: 'navTrash', pages: ['trash'] },
] as const;

function roleLabel(me: Me): 'roleAdmin' | 'roleEmployee' | 'roleGuest' | undefined {
  if (isAdmin(me)) return 'roleAdmin';
  if (isInternal(me)) return 'roleEmployee';
  if (me.provider === 'externalid' && me.roles.includes('guest')) return 'roleGuest';
  return undefined;
}

function Header({ me, i18n, route }: { me: Me | null; i18n: I18n; route: Route }) {
  return (
    <header className="topbar">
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

/** What the opening window loads: a guest ticket for the chosen language, or an admin preview. */
function loader(route: Route, uiLanguage: Language): (() => Promise<Opened>) | undefined {
  if (route.page === 'opening') {
    return async () => {
      const opened = await guestApi.open(route.id, route.language, detectDevice());
      return { contentUrl: opened.contentUrl, contentType: opened.contentType, device: deviceOf(opened.variant),
        title: localized(uiLanguage, opened.title, opened.titleEn) };
    };
  }
  if (route.page === 'adminPreview') {
    return async () => {
      const details = await adminApi.details(route.id);
      const file = details.artifact.variants.find((item) => item.key === route.variant);
      const { contentUrl } = await adminApi.preview(route.id, route.variant);
      return { contentUrl, contentType: file?.contentType ?? '', device: deviceOf(route.variant), title: details.artifact.title };
    };
  }
  return undefined;
}

/**
 * The page shown depends on the provider and role. The same rules hold in the API and in the
 * routes of web/staticwebapp.config.json; this is only the presentation.
 */
function Page({ me, route }: { me: Me; route: Route }) {
  const { language } = useI18nOf();
  const internal = isInternal(me);
  // parseRoute returns a new object on every render; the loader must stay the same per route.
  const routeKey = JSON.stringify(route);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useMemo(() => loader(route, language), [routeKey, language]);
  const guest = me.provider === 'externalid' && me.roles.includes('guest');

  useEffect(() => {
    if (internal && route.page === 'guestList') navigate('/admin');
  }, [internal, route.page]);

  if (internal) {
    if (route.page === 'adminPreview' && load) return <Opening load={load} />;
    if (route.page === 'adminArtifact') return <AdminArtifact id={route.id} me={me} />;
    if (route.page === 'externals') return <Externals me={me} />;
    if (route.page === 'internals') return <Internals />;
    if (route.page === 'trash') return <Trash />;
    return <AdminList admin={isAdmin(me)} />;
  }
  if (guest) {
    if (route.page === 'opening' && load) return <Opening load={load} />;
    return <GuestList focus={route.page === 'guestList' ? route.focus : undefined} />;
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
