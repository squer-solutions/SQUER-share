// Demo only: the real app with the mock API, an in-memory router and a bar to switch the view.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App.js';
import '../src/styles/fonts.css';
import '../src/styles/tokens.css';
import '../src/styles/app.css';
import './demo.css';
import { DEMO_ADMIN, DEMO_EMPLOYEE, DEMO_GUEST, getRole, installMockApi, setRole, type DemoRole } from './mockApi.js';
import { navigate } from './router.js';

installMockApi();

const VIEWS: { role: DemoRole; label: string; start: string }[] = [
  { role: 'anonymous', label: 'Nicht angemeldet (Landeseite)', start: '/' },
  { role: 'guest', label: `Extern: ${DEMO_GUEST.email}`, start: '/' },
  { role: 'employee', label: `Mitarbeiterin: ${DEMO_EMPLOYEE.email}`, start: '/admin' },
  { role: 'admin', label: `Admin: ${DEMO_ADMIN.email}`, start: '/admin' },
];

function Demo() {
  const [role, setRoleState] = useState<DemoRole>(getRole());

  function switchTo(next: DemoRole, target?: string) {
    setRole(next);
    navigate(target ?? VIEWS.find((view) => view.role === next)?.start ?? '/');
    setRoleState(next);
  }

  // Sign-in and sign-out links of the app switch the demo view instead of leaving the page.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      const href = link?.getAttribute('href') ?? '';
      if (!href.startsWith('/.auth/')) return;
      event.preventDefault();
      // Like the real sign-in: back to the page the link names (post_login_redirect_uri).
      const target = new URLSearchParams(href.split('?')[1] ?? '').get('post_login_redirect_uri') ?? undefined;
      if (href.startsWith('/.auth/login/externalid')) switchTo('guest', target);
      else if (href.startsWith('/.auth/login/aad')) switchTo('employee', target);
      else switchTo('anonymous');
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  return (
    <>
      <div className="demo-bar">
        <strong>Demo mit Beispieldaten</strong>
        <span>Ansicht:</span>
        {VIEWS.map((view) => (
          <button key={view.role} className={view.role === role ? 'on' : ''} onClick={() => switchTo(view.role)}>{view.label}</button>
        ))}
        <span className="demo-note">Nichts wird gesendet oder gespeichert; Neuladen setzt zurück.</span>
      </div>
      <App key={role} />
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><Demo /></StrictMode>);
