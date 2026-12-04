// Static checks of the Bicep files: rules from AGENTS.md that a compile alone does not catch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const main = readFileSync(new URL('../main.bicep', import.meta.url), 'utf8');
const params = readFileSync(new URL('../main.bicepparam', import.meta.url), 'utf8');
const cd = readFileSync(new URL('../cd-identity.bicep', import.meta.url), 'utf8');

test('only /api/content bypasses the Static Web App', () => {
  const excluded = /excludedPaths:\s*\[([^\]]*)\]/.exec(main);
  assert.ok(excluded, 'excludedPaths missing');
  assert.equal(excluded[1].trim(), "'/api/content'");
  assert.match(main, /requireAuthentication: true/);
  assert.match(main, /unauthenticatedClientAction: 'Return401'/);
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
  assert.match(cd, /repository string = 'squer-solutions\/squer-share'/);
  assert.doesNotMatch(cd, /scope: resourceGroup\(\)/);
});
