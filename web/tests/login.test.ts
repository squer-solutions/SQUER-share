import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { translate } from '../src/i18n/index.js';
import { accessRequestMailto } from '../src/lib/accessRequest.js';
import { DEFAULT_INTERNAL_DOMAINS, internalDomains, loginUrl, logoutUrl, providerFor } from '../src/lib/login.js';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const DOMAINS = ['squer.io'];

describe('sign-in by address (S-60)', () => {
  it('sends addresses of the internal domain to the SQUER sign-in, in any case and with blanks around', () => {
    expect(providerFor('anna@squer.io', DOMAINS)).toBe('aad');
    expect(providerFor('  Anna.Muster@SQUER.io ', DOMAINS)).toBe('aad');
    expect(providerFor('anna@squer.io', ['squer.io', 'nook.example'])).toBe('aad');
    expect(providerFor('ben@nook.example', ['squer.io', 'nook.example'])).toBe('aad');
  });

  it('sends every other address to the one-time code', () => {
    expect(providerFor('kunde@example.com', DOMAINS)).toBe('externalid');
    expect(providerFor('Maria.Huber@Kunde.co.at', DOMAINS)).toBe('externalid');
  });

  it('does not treat subdomains and look-alikes as internal', () => {
    for (const address of [
      'anna@mail.squer.io', 'anna@squer.io.example.com', 'anna@notsquer.io', 'anna@squer.io.', 'anna@squer.com', 'squer.io@example.com',
    ]) {
      expect(providerFor(address, DOMAINS), address).not.toBe('aad');
    }
  });

  it('rejects input that is no address', () => {
    for (const input of [
      '', '   ', 'anna', 'anna@', '@squer.io', 'anna@squer', 'anna@@squer.io', 'anna@evil.example@squer.io', 'anna maier@squer.io',
      'anna@squer .io', 'anna@squer.io,ben@squer.io', '<anna@squer.io>', 'anna@squer.io?x=1', 'anna@squer.io/..', `${'a'.repeat(250)}@squer.io`,
    ]) {
      expect(providerFor(input, DOMAINS), input).toBeUndefined();
    }
  });

  it('reads the internal domains from the build value and falls back to the default', () => {
    expect(DEFAULT_INTERNAL_DOMAINS).toEqual(['squer.io']);
    expect(internalDomains(undefined)).toEqual(['squer.io']);
    expect(internalDomains('')).toEqual(['squer.io']);
    expect(internalDomains(' , ')).toEqual(['squer.io']);
    expect(internalDomains('SQUER.io, nook.example')).toEqual(['squer.io', 'nook.example']);
    expect(internalDomains('*, @squer.io, https://squer.io')).toEqual(['squer.io']);
  });

  it('keeps the address out of the sign-in link and the return target relative', () => {
    const target = (url: string) => new URL(url, 'https://share.example').searchParams.get('post_login_redirect_uri');
    for (const provider of ['aad', 'externalid'] as const) {
      const url = loginUrl(provider, `/a/${ID}`);
      expect(url.startsWith(`/.auth/login/${provider}?`)).toBe(true);
      expect([...new URL(url, 'https://share.example').searchParams.keys()]).toEqual(['post_login_redirect_uri']);
      expect(target(url)).toBe(`/a/${ID}`);
    }
    for (const path of ['https://evil.example/a', '//evil.example', '/\\evil.example', `/a/${ID}?next=https://evil.example`, '/unknown']) {
      expect(target(loginUrl('externalid', path)), path).toBe('/');
      expect(target(loginUrl('aad', path)), path).toBe('/admin');
    }
  });
});

describe('"no access" with a next step (S-61)', () => {
  it('signs out and returns to the same link, only for paths of this app', () => {
    const target = (url: string) => new URL(url, 'https://share.example').searchParams.get('post_logout_redirect_uri');
    expect(logoutUrl(`/a/${ID}`).startsWith('/.auth/logout?')).toBe(true);
    expect(target(logoutUrl(`/a/${ID}`))).toBe(`/a/${ID}`);
    expect(target(logoutUrl('/'))).toBe('/');
    for (const path of ['https://evil.example', '//evil.example', '/\\evil.example', `/a/${ID}?x=//evil.example`, '/nope']) {
      expect(target(logoutUrl(path)), path).toBe('/');
    }
  });

  it('prepares a mail without recipient, with subject and text', () => {
    const link = `https://share.squer.io/a/${ID}`;
    for (const language of ['de', 'en'] as const) {
      const body = translate(language, 'deniedMailBody', { link, email: 'kunde@example.com' });
      const mailto = accessRequestMailto(translate(language, 'deniedMailSubject'), body);
      expect(mailto.startsWith('mailto:?subject=')).toBe(true);
      const url = new URL(mailto);
      // No recipient in the address part, none in the headers.
      expect(url.pathname).toBe('');
      expect([...url.searchParams.keys()]).toEqual(['subject', 'body']);
      expect(url.searchParams.get('subject')).toBe(translate(language, 'deniedMailSubject'));
      expect(url.searchParams.get('body')).toContain(link);
      expect(url.searchParams.get('body')).toContain('kunde@example.com');
      expect(url.searchParams.get('body')).toContain('\r\n');
      expect(mailto).not.toMatch(/[?&](to|cc|bcc)=/i);
      expect(mailto).not.toContain(' ');
    }
  });

  it('keeps text with & and ? inside subject and body', () => {
    const url = new URL(accessRequestMailto('A & B?', 'x&to=evil@example.com\ny'));
    expect([...url.searchParams.keys()]).toEqual(['subject', 'body']);
    expect(url.searchParams.get('subject')).toBe('A & B?');
    expect(url.searchParams.get('body')).toBe('x&to=evil@example.com\r\ny');
  });

  it('names no owner and no reason in the texts of the page', () => {
    for (const texts of [de, en]) {
      expect(texts.deniedMailBody).toContain('{link}');
      expect(texts.deniedMailBody).toContain('{email}');
      expect(`${texts.deniedMailSubject}${texts.deniedMailBody}${texts.deniedRequestHint}`).not.toContain('@');
    }
  });
});
