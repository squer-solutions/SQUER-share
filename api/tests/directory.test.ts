import { describe, expect, it } from 'vitest';
import type { AccessToken, TokenCredential } from '@azure/identity';
import { ShareError } from '../src/domain/errors.js';
import * as adminService from '../src/services/admin.js';
import { GraphDirectory } from '../src/store/graphDirectory.js';
import { admin, setup } from './helpers.js';

describe('guest accounts on invitation (S-2: no self sign-up)', () => {
  it('creates the external account once, before the grant', async () => {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    await adminService.grantAccess(deps, admin, artifact.id, { email: 'Kunde@Example.com', expiresAt: null });
    await adminService.grantAccess(deps, admin, artifact.id, { email: 'kunde@example.com', expiresAt: null });
    expect([...deps.directory.emails]).toEqual(['kunde@example.com']);
  });

  it('shares nothing when the account cannot be created', async () => {
    const deps = setup();
    const artifact = await adminService.createArtifact(deps, admin, { title: 'Pitch', description: '' });
    deps.directory.failWith = new ShareError('unavailable', 'down');
    await expect(adminService.grantAccess(deps, admin, artifact.id, { email: 'neu@example.com', expiresAt: null }))
      .rejects.toMatchObject({ code: 'unavailable' });
    expect(await deps.store.listGrantsByArtifact(artifact.id)).toEqual([]);
  });
});

const credential: TokenCredential = {
  getToken: async (): Promise<AccessToken> => ({ token: 't', expiresOnTimestamp: Date.now() + 60_000 }),
};
const config = { tenantId: 'ext', tenantDomain: 'squershare.onmicrosoft.com', clientId: 'app', managedIdentityClientId: 'mi' };

function graphFake(existing: string[]) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const fake = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ method, url: String(url), body });
    if (method === 'GET') {
      const filter = decodeURIComponent(String(url).split('$filter=')[1] ?? '');
      const hit = existing.some((email) => filter.includes(`'${email.replace(/'/g, "''")}'`));
      return new Response(JSON.stringify({ value: hit ? [{ id: 'u1' }] : [] }), { status: 200 });
    }
    return new Response('{}', { status: 201 });
  };
  return { calls, fake: fake as typeof fetch };
}

describe('GraphDirectory', () => {
  it('finds an existing account by its e-mail identity and creates nothing', async () => {
    const { calls, fake } = graphFake(['kunde@example.com']);
    const directory = new GraphDirectory(config, credential, fake);
    expect(await directory.ensureGuest('kunde@example.com')).toBe('existing');
    expect(calls.map((call) => call.method)).toEqual(['GET']);
    expect(decodeURIComponent(calls[0]!.url)).toContain("c/issuer eq 'mail'");
  });

  it('creates an account that signs in with a one-time code, without any password', async () => {
    const { calls, fake } = graphFake([]);
    const directory = new GraphDirectory(config, credential, fake);
    expect(await directory.ensureGuest("o'neil@example.com")).toBe('created');
    expect(decodeURIComponent(calls[0]!.url)).toContain("'o''neil@example.com'");
    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'POST']);
    expect(decodeURIComponent(calls[1]!.url)).toContain("c/issuer eq 'squershare.onmicrosoft.com'");
    const created = calls[2]!.body as Record<string, unknown>;
    expect(created.mail).toBe("o'neil@example.com");
    expect(created.identities).toEqual([{ signInType: 'federated', issuer: 'mail', issuerAssignedId: "o'neil@example.com" }]);
    expect(created).not.toHaveProperty('passwordProfile');
  });

  it('reports an unreachable directory as unavailable', async () => {
    const fake = (async () => new Response('', { status: 403 })) as typeof fetch;
    await expect(new GraphDirectory(config, credential, fake).ensureGuest('x@example.com'))
      .rejects.toMatchObject({ code: 'unavailable' });
  });
});
