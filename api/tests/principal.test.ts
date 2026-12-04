import { describe, expect, it } from 'vitest';
import { parsePrincipal, principalOf } from '../src/platform/principal.js';

function header(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64');
}

describe('principal', () => {
  it('reads a guest from External ID', () => {
    const principal = parsePrincipal(header({
      identityProvider: 'externalid', userId: 'u1', userDetails: 'Kunde@Example.com', userRoles: ['anonymous', 'authenticated', 'guest'],
    }));
    expect(principal).toEqual({ id: 'u1', provider: 'externalid', email: 'kunde@example.com', roles: ['guest'] });
  });

  it('never lets a role cross providers', () => {
    const external = parsePrincipal(header({ identityProvider: 'externalid', userId: 'u', userDetails: 'a@b.com', userRoles: ['share_admin'] }));
    expect(external?.roles).toEqual([]);
    const externalEmployee = parsePrincipal(header({ identityProvider: 'externalid', userId: 'u', userDetails: 'a@b.com', userRoles: ['employee', 'guest'] }));
    expect(externalEmployee?.roles).toEqual(['guest']);
    const internal = parsePrincipal(header({ identityProvider: 'aad', userId: 'u', userDetails: 'a@squer.io', userRoles: ['guest'] }));
    expect(internal?.roles).toEqual([]);
    const staff = parsePrincipal(header({ identityProvider: 'aad', userId: 'u', userDetails: 'a@squer.io', userRoles: ['authenticated', 'employee', 'share_admin'] }));
    expect(staff?.roles).toEqual(['employee', 'share_admin']);
  });

  it('rejects garbage and unknown providers', () => {
    expect(parsePrincipal('not-base64-json')).toBeUndefined();
    expect(parsePrincipal(header({ identityProvider: 'github', userId: 'u', userDetails: 'a@b.com' }))).toBeUndefined();
  });

  it('ignores the local principal inside Azure', () => {
    const headers = { get: () => null };
    const env = { LOCAL_DEV: '1', LOCAL_DEV_PRINCIPAL: 'aad:dev@squer.io:share_admin' };
    expect(principalOf(headers, env)?.roles).toEqual(['share_admin']);
    expect(principalOf(headers, { ...env, LOCAL_DEV_PRINCIPAL: 'aad:dev@squer.io:share_admin+employee' })?.roles)
      .toEqual(['share_admin', 'employee']);
    expect(principalOf(headers, { ...env, WEBSITE_INSTANCE_ID: 'x' })).toBeUndefined();
  });
});
