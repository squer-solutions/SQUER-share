import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { bodyToHtml, draftInvitation, expiryFrom } from '../src/lib/invitation.js';
import { parseRoute } from '../src/lib/routes.js';
import { detectDevice, languagesOf, localized, variantFromFileName } from '../src/lib/variants.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('router', () => {
  it('parses known paths only', () => {
    expect(parseRoute('/')).toEqual({ page: 'guestList' });
    expect(parseRoute(`/a/${ID}`)).toEqual({ page: 'guestList', focus: ID });
    expect(parseRoute(`/a/${ID}/oeffnen/en`)).toEqual({ page: 'opening', id: ID, language: 'en' });
    expect(parseRoute(`/a/${ID}/oeffnen/fr`)).toEqual({ page: 'unknown' });
    expect(parseRoute(`/admin/a/${ID}/vorschau/de-mobile`)).toEqual({ page: 'adminPreview', id: ID, variant: 'de-mobile' });
    expect(parseRoute(`/admin/a/${ID}/vorschau/de-tablet`)).toEqual({ page: 'unknown' });
    expect(parseRoute('/admin')).toEqual({ page: 'adminList' });
    expect(parseRoute(`/admin/a/${ID}`)).toEqual({ page: 'adminArtifact', id: ID });
    expect(parseRoute('/admin/externe')).toEqual({ page: 'externals' });
    expect(parseRoute('/admin/interne')).toEqual({ page: 'internals' });
    expect(parseRoute('/a/../admin')).toEqual({ page: 'unknown' });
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
