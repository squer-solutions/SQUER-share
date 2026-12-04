import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { render } from './render-swa-config.mjs';

const template = readFileSync(new URL('../web/staticwebapp.config.template.json', import.meta.url), 'utf8');
const env = {
  INTERNAL_TENANT_ID: 'db875e60-f00f-4cf6-a89a-482b619b6d41',
  EXTERNALID_WELL_KNOWN: 'https://squershare.ciamlogin.com/00000000-0000-0000-0000-000000000000/v2.0/.well-known/openid-configuration',
  CONTENT_ORIGIN: 'https://func-share.azurewebsites.net',
};

test('renders a valid config without placeholders', () => {
  const config = JSON.parse(render(template, env));
  assert.equal(config.auth.rolesSource, '/api/roles');
  assert.match(config.globalHeaders['Content-Security-Policy'], /frame-src https:\/\/func-share\.azurewebsites\.net /);
});

test('refuses missing or malformed values', () => {
  assert.throws(() => render(template, { ...env, EXTERNALID_WELL_KNOWN: '' }));
  assert.throws(() => render(template, { ...env, CONTENT_ORIGIN: 'http://insecure.example' }));
  assert.throws(() => render(template, { ...env, INTERNAL_TENANT_ID: 'x' }));
});

test('blocks the content route and protects admin and guest routes', () => {
  const routes = JSON.parse(render(template, env)).routes;
  const find = (route) => routes.find((item) => item.route === route);
  assert.equal(find('/api/content/*').statusCode, 404);
  // Both internal roles reach the administration; what each may do decides the API (domain/access.ts).
  for (const route of ['/api/manage/*', '/admin', '/admin/*', '/mail-redirect.html']) {
    assert.deepEqual(find(route).allowedRoles, ['share_admin', 'employee'], route);
    assert.ok(!find(route).allowedRoles.includes('guest'), `${route} must stay closed to guests`);
  }
  assert.deepEqual(find('/api/me/*').allowedRoles, ['guest']);
  // The content block must come before any broader /api rule.
  assert.ok(routes.indexOf(find('/api/content/*')) < routes.indexOf(find('/api/manage/*')));
});

test('one link for everybody: /a/<id> is an open shell, the role decides the API route (S-30)', () => {
  const config = JSON.parse(render(template, env));
  // No route rule covers /a/...: the page loads for externals and internal people and carries no data.
  assert.ok(!config.routes.some((item) => item.route === '/a' || item.route.startsWith('/a/')));
  assert.equal(config.navigationFallback.rewrite, '/index.html');
  assert.ok(!config.navigationFallback.exclude.some((pattern) => pattern.startsWith('/a/')));
  // Opening stays bound to the sign-in: guests only below /api/me, internal people only below /api/manage.
  const roles = (route) => config.routes.find((item) => item.route === route).allowedRoles;
  assert.deepEqual(roles('/api/me/*'), ['guest']);
  assert.deepEqual(roles('/api/manage/*'), ['share_admin', 'employee']);
  // The viewer frames the content host and nothing else but the Microsoft sign-in.
  assert.match(config.globalHeaders['Content-Security-Policy'], /frame-src https:\/\/func-share\.azurewebsites\.net https:\/\/login\.microsoftonline\.com;/);
});
