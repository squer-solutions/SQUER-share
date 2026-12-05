// Demo only: the real app with the mock API, an in-memory router and a bar to switch the view.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App.js';
import '../src/styles/fonts.css';
import '../src/styles/tokens.css';
import '../src/styles/app.css';
import './demo.css';
import {
  DEMO_ADMIN, DEMO_EMPLOYEE, DEMO_GUEST, DEMO_GUEST_EMPTY, installMockApi, setGuestEmail, setRole, type DemoRole,
} from './mockApi.js';
import { LEAVE_EVENT } from './portal.js';
import { navigate } from './router.js';

installMockApi();

interface View {
  role: DemoRole;
  label: string;
  start: string;
  /** Address of the external person in this view. */
  guest?: string;
}

const ANONYMOUS: View = { role: 'anonymous', label: 'Nicht angemeldet (Anmeldeseite)', start: '/' };
const EMPLOYEE: View = { role: 'employee', label: `Mitarbeiterin: ${DEMO_EMPLOYEE.email}`, start: '/admin' };
/** A link nobody has access to: the API answers "not found", the viewer shows "no access". */
const NO_ACCESS_PATH = '/a/00000000-0000-4000-8000-000000000000';

const VIEWS: View[] = [
  ANONYMOUS,
  { role: 'guest', label: `Extern: ${DEMO_GUEST.email}`, start: '/', guest: DEMO_GUEST.email },
  { role: 'guest', label: `Extern ohne Freigabe: ${DEMO_GUEST_EMPTY}`, start: '/', guest: DEMO_GUEST_EMPTY },
  EMPLOYEE,
  { role: 'admin', label: `Admin: ${DEMO_ADMIN.email}`, start: '/admin' },
];

function Demo() {
  const [view, setView] = useState<View>(ANONYMOUS);
  // Counts every switch, so the app starts fresh like after a real sign-in.
  const [session, setSession] = useState(0);

  function show(next: View, target?: string) {
    setRole(next.role);
    if (next.guest) setGuestEmail(next.guest);
    navigate(target ?? next.start);
    setView(next);
    setSession((count) => count + 1);
  }

  // Sign-in and sign-out of the app switch the demo view instead of leaving the page.
  useEffect(() => {
    const leave = (href: string) => {
      const query = new URLSearchParams(href.split('?')[1] ?? '');
      // Like the real sign-in and sign-out: back to the page the link names.
      const target = query.get('post_login_redirect_uri') ?? query.get('post_logout_redirect_uri') ?? undefined;
      if (href.startsWith('/.auth/login/externalid')) {
        // The address typed on the sign-in page becomes the external person of the demo.
        const typed = document.querySelector<HTMLInputElement>('.login-form input[name="email"]')?.value.trim().toLowerCase() ?? '';
        const known = VIEWS.find((item) => item.guest === typed);
        show(known ?? { role: 'guest', label: `Extern: ${typed}`, start: '/', guest: typed || DEMO_GUEST.email }, target);
      } else if (href.startsWith('/.auth/login/aad')) {
        show(EMPLOYEE, target);
      } else {
        show(ANONYMOUS, target);
      }
    };
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      const href = link?.getAttribute('href') ?? '';
      if (!href.startsWith('/.auth/')) return;
      event.preventDefault();
      leave(href);
    };
    const onLeave = (event: Event) => { if (event instanceof CustomEvent && typeof event.detail === 'string') leave(event.detail); };
    document.addEventListener('click', onClick, true);
    window.addEventListener(LEAVE_EVENT, onLeave);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener(LEAVE_EVENT, onLeave);
    };
  }, []);

  return (
    <>
      <div className="demo-bar">
        <strong>Demo mit Beispieldaten</strong>
        <span>Ansicht:</span>
        {VIEWS.map((item) => (
          <button key={item.label} className={item.label === view.label ? 'on' : ''} onClick={() => show(item)}>{item.label}</button>
        ))}
        {!VIEWS.some((item) => item.label === view.label) && <button className="on">{view.label}</button>}
        <span>Probe:</span>
        <button onClick={() => { navigate(NO_ACCESS_PATH); setSession((count) => count + 1); }}>Link ohne Zugriff öffnen</button>
        <span className="demo-note">Nichts wird gesendet oder gespeichert; Neuladen setzt zurück.</span>
      </div>
      <App key={session} />
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><Demo /></StrictMode>);
