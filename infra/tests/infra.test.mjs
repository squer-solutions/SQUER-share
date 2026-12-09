// Static checks of the Bicep files: rules from AGENTS.md that a compile alone does not catch.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const main = readFileSync(new URL('../main.bicep', import.meta.url), 'utf8');
const params = readFileSync(new URL('../main.bicepparam', import.meta.url), 'utf8');
const cd = readFileSync(new URL('../cd-identity.bicep', import.meta.url), 'utf8');

test('only /api/content and /api/mcp bypass the Static Web App', () => {
  const excluded = /excludedPaths:\s*\[([^\]]*)\]/.exec(main);
  assert.ok(excluded, 'excludedPaths missing');
  assert.equal(excluded[1].trim(), "'/api/content', '/api/content/*', '/api/mcp', '/api/mcp/*'");
  assert.match(main, /requireAuthentication: true/);
  assert.match(main, /unauthenticatedClientAction: 'Return401'/);
});

test('only the content and MCP functions live under the excluded paths', () => {
  const dir = new URL('../../api/src/functions/', import.meta.url);
  const routes = readdirSync(dir).flatMap((file) =>
    [...readFileSync(new URL(file, dir), 'utf8').matchAll(/route: '([^']+)'/g)].map((match) => [file, match[1]]));
  assert.ok(routes.length > 5, 'routes not found');
  for (const [file, route] of routes) {
    if (route.startsWith('content')) assert.equal(file, 'content.ts', route);
    // The upload link of the connector (S-84) lies below /api/mcp in its own file.
    if (route.startsWith('mcp/uploads/')) assert.equal(file, 'uploads.ts', route);
    else if (route.startsWith('mcp')) assert.equal(file, 'mcp.ts', route);
    // Azure Functions reserves the prefix "admin"; such functions fail to start in Azure.
    assert.doesNotMatch(route, /^admin(\/|$)/, `${file}: route ${route} uses the reserved prefix admin`);
  }
  for (const file of ['mcp.ts', 'uploads.ts']) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /principalOf|x-ms-client-principal'\)/, `${file} must not trust the principal header`);
  }
});

test('storage has no keys and no public blobs', () => {
  assert.match(main, /allowSharedKeyAccess: false/);
  assert.match(main, /allowBlobPublicAccess: false/);
  assert.doesNotMatch(main, /listKeys\(/);
  assert.match(main, /isVersioningEnabled: true/);
});

test('no lifecycle rule deletes anything', () => {
  assert.doesNotMatch(main, /managementPolicies/);
});

test('secrets are only Key Vault references', () => {
  for (const line of main.split('\n').filter((item) => /SECRET:/.test(item))) {
    assert.match(line, /@Microsoft\.KeyVault\(SecretUri=/, line);
  }
  assert.doesNotMatch(params.replace(/\/\/.*$/gm, ''), /secret/i);
});

test('the CD identity is bound to the production environment of this repository', () => {
  assert.match(cd, /subject: 'repo:\$\{repository\}:environment:production'/);
  assert.match(cd, /repository string = 'squer-solutions@52717572\/SQUER-share@1483825080'/);
  assert.doesNotMatch(cd, /scope: resourceGroup\(\)/);
});
