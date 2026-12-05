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

/** A tenant with accounts as Graph returns them; GET filters by issuer and address like Graph does. */
function tenantFake(users: { id: string; identities: { signInType: string; issuer: string; issuerAssignedId: string }[] }[], deleteStatus = 204) {
  const calls: { method: string; url: string }[] = [];
  const left = [...users];
  const fake = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url: String(url) });
    if (method === 'DELETE') {
      const id = decodeURIComponent(String(url).split('/users/')[1] ?? '');
      const index = left.findIndex((user) => user.id === id);
      if (deleteStatus !== 204) return new Response('', { status: deleteStatus });
      if (index < 0) return new Response('', { status: 404 });
      left.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    const filter = decodeURIComponent(String(url).split('$filter=')[1] ?? '');
    const [, address = '', issuer = ''] = /issuerAssignedId eq '(.*)' and c\/issuer eq '(.*)'\)/.exec(filter) ?? [];
    const value = left.filter((user) => user.identities.some((identity) => identity.issuer === issuer
      && identity.issuerAssignedId.toLowerCase() === address.replace(/''/g, "'").toLowerCase()));
    return new Response(JSON.stringify({ value }), { status: 200 });
  };
  return { calls, left, fake: fake as typeof fetch };
}

const otp = (id: string, email: string) => ({ id, identities: [{ signInType: 'federated', issuer: 'mail', issuerAssignedId: email }] });
const withPassword = (id: string, email: string) => ({ id, identities: [{ signInType: 'emailAddress', issuer: config.tenantDomain, issuerAssignedId: email }] });

describe('GraphDirectory.removeGuest (S-82)', () => {
  it('deletes the account with a one-time code and an older one with a password, and nobody else', async () => {
    const { calls, left, fake } = tenantFake([otp('u1', 'kunde@example.com'), withPassword('u2', 'Kunde@example.com'), otp('u3', 'andere@example.com')]);
    const directory = new GraphDirectory(config, credential, fake);
    expect(await directory.removeGuest('kunde@example.com')).toBe('removed');
    expect(left.map((user) => user.id)).toEqual(['u3']);
    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'DELETE', 'DELETE']);
    expect(decodeURIComponent(calls[0]!.url)).toContain("c/issuer eq 'mail'");
    expect(decodeURIComponent(calls[1]!.url)).toContain("c/issuer eq 'squershare.onmicrosoft.com'");
    expect(calls[2]!.url).toBe('https://graph.microsoft.com/v1.0/users/u1');
    // The address is only ever in the filter of a Graph query, never in the path.
    expect(calls.filter((call) => call.method === 'DELETE').every((call) => !call.url.includes('example.com'))).toBe(true);
  });

  it('counts an address without an account as done, also the second time', async () => {
    const { calls, fake } = tenantFake([otp('u1', 'kunde@example.com')]);
    const directory = new GraphDirectory(config, credential, fake);
    expect(await directory.removeGuest('niemand@example.com')).toBe('absent');
    expect(await directory.removeGuest('kunde@example.com')).toBe('removed');
    expect(await directory.removeGuest('kunde@example.com')).toBe('absent');
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
  });

  it('counts an account that vanished in the meantime as deleted', async () => {
    const { fake } = tenantFake([otp('u1', 'kunde@example.com')], 404);
    expect(await new GraphDirectory(config, credential, fake).removeGuest('kunde@example.com')).toBe('removed');
  });

  it('never deletes an account of the tenant itself', async () => {
    const adminAccount = { id: 'adm', identities: [{ signInType: 'userPrincipalName', issuer: config.tenantDomain, issuerAssignedId: 'chef@extern.example' }] };
    const { calls, left, fake } = tenantFake([adminAccount]);
    const directory = new GraphDirectory(config, credential, fake);
    expect(await directory.removeGuest('chef@extern.example')).toBe('absent');
    await expect(directory.removeGuest('admin@SquerShare.onmicrosoft.com')).rejects.toMatchObject({ code: 'invalid' });
    expect(left).toHaveLength(1);
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('reports a directory that refuses or cannot be reached as unavailable', async () => {
    const { fake } = tenantFake([otp('u1', 'kunde@example.com')], 403);
    await expect(new GraphDirectory(config, credential, fake).removeGuest('kunde@example.com')).rejects.toMatchObject({ code: 'unavailable' });
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(new GraphDirectory(config, credential, down).removeGuest('kunde@example.com')).rejects.toMatchObject({ code: 'unavailable' });
  });
});
