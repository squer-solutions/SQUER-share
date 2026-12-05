import { describe, expect, it } from 'vitest';
import { FINDING_CODES } from '../../api/src/domain/findings.js';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { isTextKey, translate, type TextKey } from '../src/i18n/index.js';
import { bodyToHtml, draftInvitation, draftMemberMail, draftMultiInvitation, expiryFrom } from '../src/lib/invitation.js';
import { loginUrl, returnPath } from '../src/lib/login.js';
import { findingText, verdictLabel, worstVerdict } from '../src/pages/InspectionReport.js';
import { parseRoute, previewPath, viewerPath } from '../src/lib/routes.js';
import type { FindingLevel, Inspection } from '../src/lib/types.js';
import { detectDevice, languagesOf, localized, variantFromFileName } from '../src/lib/variants.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('router', () => {
  it('parses known paths only', () => {
    expect(parseRoute('/')).toEqual({ page: 'guestList' });
    expect(parseRoute(`/a/${ID}`)).toEqual({ page: 'viewer', id: ID });
    expect(parseRoute(`/a/${ID}/`)).toEqual({ page: 'viewer', id: ID });
    expect(parseRoute(`/a/${ID}/oeffnen/en`)).toEqual({ page: 'viewer', id: ID, language: 'en' });
    expect(parseRoute(`/a/${ID}/vorschau/de-mobile`)).toEqual({ page: 'unknown' });
    expect(parseRoute('/a/not-an-id')).toEqual({ page: 'unknown' });
    expect(parseRoute(`/a/${ID}/oeffnen/fr`)).toEqual({ page: 'unknown' });
    expect(parseRoute(`/admin/a/${ID}/vorschau/de-mobile`)).toEqual({ page: 'adminPreview', id: ID, variant: 'de-mobile' });
    expect(parseRoute(`/admin/a/${ID}/vorschau/de-tablet`)).toEqual({ page: 'unknown' });
    expect(parseRoute('/admin')).toEqual({ page: 'adminList', place: { kind: 'mine' } });
    expect(parseRoute(`/admin/a/${ID}`)).toEqual({ page: 'adminArtifact', id: ID });
    expect(parseRoute('/admin/benutzer')).toEqual({ page: 'users', kind: 'all' });
    expect(parseRoute('/admin/benutzer/')).toEqual({ page: 'users', kind: 'all' });
    expect(parseRoute('/admin/benutzer/extern')).toEqual({ page: 'users', kind: 'external' });
    expect(parseRoute('/admin/benutzer/intern')).toEqual({ page: 'users', kind: 'internal' });
    expect(parseRoute('/admin/benutzer/alle')).toEqual({ page: 'unknown' });
    expect(parseRoute('/admin/papierkorb')).toEqual({ page: 'trash' });
    expect(parseRoute('/a/../admin')).toEqual({ page: 'unknown' });
  });

  it('builds the one link for everybody and the preview of one version', () => {
    expect(viewerPath(ID)).toBe(`/a/${ID}`);
    expect(parseRoute(viewerPath(ID, 'de'))).toEqual({ page: 'viewer', id: ID, language: 'de' });
    expect(parseRoute(previewPath(ID, 'en-mobile'))).toEqual({ page: 'adminPreview', id: ID, variant: 'en-mobile' });
  });
});

describe('sign-in target', () => {
  const target = (url: string) => new URL(url, 'https://portal.test').searchParams.get('post_login_redirect_uri');

  it('returns to the artifact link after sign-in, for externals and internal people', () => {
    expect(loginUrl('externalid', `/a/${ID}`)).toBe(`/.auth/login/externalid?post_login_redirect_uri=${encodeURIComponent(`/a/${ID}`)}`);
    expect(target(loginUrl('aad', `/a/${ID}`))).toBe(`/a/${ID}`);
    expect(target(loginUrl('aad', `/a/${ID}/oeffnen/en`))).toBe(`/a/${ID}/oeffnen/en`);
    expect(target(loginUrl('aad', `/admin/a/${ID}`))).toBe(`/admin/a/${ID}`);
  });

  it('falls back to the start page of the sign-in', () => {
    expect(target(loginUrl('externalid', '/'))).toBe('/');
    expect(target(loginUrl('aad', '/'))).toBe('/admin');
    expect(target(loginUrl('aad', '/irgendwas'))).toBe('/admin');
  });

  it('accepts only paths of this app, never another host (no open redirect)', () => {
    const hostile = [
      'https://evil.example/', '//evil.example', '//evil.example/a/' + ID, '/\\evil.example', '\\evil.example',
      `/a/${ID}?next=https://evil.example`, `/a/${ID}#https://evil.example`, `/a/${ID}/../../evil`, `/a/${ID}@evil.example`,
      'javascript:alert(1)', `evil.example/a/${ID}`, ` /a/${ID}`, `/a/${ID}\n`, `/a/${ID}%2F..`, '',
    ];
    for (const path of hostile) {
      expect(returnPath(path), path).toBeUndefined();
      expect(target(loginUrl('externalid', path)), path).toBe('/');
      expect(target(loginUrl('aad', path)), path).toBe('/admin');
    }
    expect(returnPath(`/a/${ID}`)).toBe(`/a/${ID}`);
  });
});

describe('invitation to several artifacts', () => {
  const OTHER = '1f8fad5b-d9cb-469f-a165-70867728950e';
  const items = [
    { title: 'Pitch', link: `https://share.squer.io/a/${ID}` },
    { title: 'Angebot', link: `https://share.squer.io/a/${OTHER}` },
  ];
  const input = { items, email: 'kunde@example.com', expiresAt: null, sender: 'anna@squer.io' };

  it('lists every artifact with its link in one mail', () => {
    const german = draftMultiInvitation({ ...input, language: 'de' });
    expect(german.subject).toContain('2');
    for (const item of items) {
      expect(german.body).toContain(item.title);
      expect(german.body).toContain(item.link);
    }
    expect(draftMultiInvitation({ ...input, language: 'en', items: [items[0]!] }).subject).toContain('Pitch');
  });

  it('links every portal URL in the HTML body', () => {
    const html = bodyToHtml(draftMultiInvitation({ ...input, language: 'en' }).body, items.map((item) => item.link));
    for (const item of items) expect(html).toContain(`<a href="${item.link}">`);
  });

  it('drafts the note for an internal member with a link into the administration', () => {
    const note = draftMemberMail({ language: 'de', title: 'Pitch', link: `https://share.squer.io/admin/a/${ID}`, rights: 'Lesen', sender: 'anna@squer.io' });
    expect(note.body).toContain(`/admin/a/${ID}`);
    expect(note.body).toContain('Lesen');
  });
});

describe('invitation', () => {
  it('drafts German and English text with link and expiry', () => {
    const input = {
      title: 'Pitch', link: `https://share.squer.io/a/${ID}`, email: 'kunde@example.com',
      expiresAt: '2027-01-31T22:59:59.000Z', sender: 'anna@squer.io',
    };
    const german = draftInvitation({ ...input, language: 'de' });
    expect(german.subject).toContain('Pitch');
    expect(german.body).toContain(input.link);
    expect(german.body).toContain('bis');
    const english = draftInvitation({ ...input, language: 'en', expiresAt: null });
    expect(english.body).not.toContain('until');
  });

  it('escapes HTML and links only the portal URL', () => {
    const html = bodyToHtml('<b>Hi</b>\nhttps://share.squer.io/a/x', 'https://share.squer.io/a/x');
    expect(html).toContain('&lt;b&gt;Hi&lt;/b&gt;<br>');
    expect(html).toContain('<a href="https://share.squer.io/a/x">');
  });

  it('computes expiry from the chosen duration', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    expect(expiryFrom('unlimited', '', now)).toBeNull();
    expect(expiryFrom('30', '', now)).toBe('2026-12-31T10:00:00.000Z');
  });
});

describe('texts', () => {
  it('has the same keys in German and English', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  });
});

describe('variants in the display', () => {
  it('uses the English text only when it exists', () => {
    expect(localized('en', 'Titel', 'Title')).toBe('Title');
    expect(localized('en', 'Titel', ' ')).toBe('Titel');
    expect(localized('de', 'Titel', 'Title')).toBe('Titel');
  });

  it('treats narrow screens as phones', () => {
    expect(detectDevice(390)).toBe('mobile');
    expect(detectDevice(1280)).toBe('desktop');
  });
});

describe('Claude export', () => {
  it('reads the version from the file name', () => {
    expect(variantFromFileName('pitch.de-desktop.html')).toBe('de-desktop');
    expect(variantFromFileName('Pitch_EN-Mobile.HTML')).toBe('en-mobile');
    expect(variantFromFileName('angebot.en-desktop.pdf')).toBe('en-desktop');
    expect(variantFromFileName('pitch.html')).toBeUndefined();
    expect(variantFromFileName('pitch.fr-desktop.html')).toBeUndefined();
  });

  it('offers the languages that exist', () => {
    expect(languagesOf(['en-mobile', 'de-desktop'])).toEqual(['de', 'en']);
    expect(languagesOf(['en-mobile'])).toEqual(['en']);
  });
});

describe('inspection report', () => {
  const t = (key: TextKey, values?: Record<string, string | number>) => translate('de', key, values);

  it('has a German and an English text for every code of the API', () => {
    for (const code of FINDING_CODES) {
      expect(isTextKey(`finding_${code}`), code).toBe(true);
      expect(findingText(t, { level: 'note', code })).not.toContain(code);
    }
    expect(Object.keys(de).filter((key) => key.startsWith('finding_')).sort())
      .toEqual(['finding_unknown', ...FINDING_CODES.map((code) => `finding_${code}`)].sort());
  });

  it('shows a code it does not know instead of failing', () => {
    expect(findingText(t, { level: 'warning', code: 'later_code' })).toBe('Befund „later_code“');
    expect(isTextKey('toString')).toBe(false);
  });

  it('labels a report by its counts', () => {
    const report = (levels: FindingLevel[]): Inspection => ({
      checkedAt: '2026-12-05T10:00:00.000Z',
      verdict: worstVerdict(levels) ?? 'ok',
      findings: levels.map((level, index) => ({ level, code: `c${index}` })),
    });
    expect(verdictLabel(t, report(['ok']))).toBe('Keine Auffälligkeiten');
    expect(verdictLabel(t, report(['note']))).toBe('1 Hinweis');
    expect(verdictLabel(t, report(['note', 'warning', 'note']))).toBe('1 Warnung, 2 Hinweise');
    expect(verdictLabel(t, report(['warning', 'warning']))).toBe('2 Warnungen');
  });

  it('takes the worst verdict and ignores files that were not inspected', () => {
    expect(worstVerdict([])).toBeUndefined();
    expect(worstVerdict([undefined])).toBeUndefined();
    expect(worstVerdict(['ok', undefined, 'note'])).toBe('note');
    expect(worstVerdict(['warning', 'ok'])).toBe('warning');
  });
});
