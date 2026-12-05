import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { translate } from '../src/i18n/index.js';
import { accessRequestMailto } from '../src/lib/accessRequest.js';
import { loginUrl, logoutUrl } from '../src/lib/login.js';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('sign-in links (S-60)', () => {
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
