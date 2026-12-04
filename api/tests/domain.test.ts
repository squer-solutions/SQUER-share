import { describe, expect, it } from 'vitest';
import {
  contentHeaders, contentTypeFor, expiredPage, isDirectNavigation, portalOnlyPage, safeFileName, ticketState,
} from '../src/domain/content.js';
import { activeGrantFor, grantStatus, isValidEmail, normalizeEmail } from '../src/domain/grants.js';
import { rolesFor } from '../src/domain/roles.js';
import { pickVariant } from '../src/domain/variants.js';
import type { Grant } from '../src/domain/types.js';

const config = { internalTenantId: 'tenant-squer', adminAppRole: 'Share.Admin' };
const now = new Date('2026-12-01T10:00:00Z');

function grant(overrides: Partial<Grant>): Grant {
  return {
    id: 'g', artifactId: 'a', email: 'kunde@example.com', expiresAt: null,
    createdAt: '2026-11-01T00:00:00Z', createdBy: 'anna@squer.io', revokedAt: null, revokedBy: null, ...overrides,
  };
}

describe('roles', () => {
  it('makes every SQUER account an employee and share_admin only with the app role', () => {
    const claims = [{ typ: 'tid', val: 'tenant-squer' }, { typ: 'roles', val: 'Share.Admin' }];
    expect(rolesFor('aad', claims, config)).toEqual(['share_admin', 'employee']);
    expect(rolesFor('aad', [{ typ: 'tid', val: 'tenant-squer' }], config)).toEqual(['employee']);
    expect(rolesFor('aad', [{ typ: 'tid', val: 'tenant-squer' }, { typ: 'roles', val: 'Other.Role' }], config)).toEqual(['employee']);
    expect(rolesFor('aad', [{ typ: 'tid', val: 'other' }, { typ: 'roles', val: 'Share.Admin' }], config)).toEqual([]);
  });

  it('makes every External ID sign-in a guest, never an admin', () => {
    expect(rolesFor('externalid', [{ typ: 'roles', val: 'Share.Admin' }], config)).toEqual(['guest']);
  });

  it('gives no role to unknown providers or a missing tenant setting', () => {
    expect(rolesFor('github', [], config)).toEqual([]);
    const claims = [{ typ: 'tid', val: '' }, { typ: 'roles', val: 'Share.Admin' }];
    expect(rolesFor('aad', claims, { ...config, internalTenantId: '' })).toEqual([]);
  });
});

describe('grants', () => {
  it('normalizes and validates addresses', () => {
    expect(normalizeEmail('  Kunde@Example.COM ')).toBe('kunde@example.com');
    expect(isValidEmail('kunde@example.com')).toBe(true);
    expect(isValidEmail('kunde@example')).toBe(false);
    expect(isValidEmail('a b@example.com')).toBe(false);
  });

  it('distinguishes active, expired and revoked', () => {
    expect(grantStatus(grant({}), now)).toBe('active');
    expect(grantStatus(grant({ expiresAt: '2026-12-31T00:00:00Z' }), now)).toBe('active');
    expect(grantStatus(grant({ expiresAt: '2026-11-30T00:00:00Z' }), now)).toBe('expired');
    expect(grantStatus(grant({ revokedAt: '2026-11-30T00:00:00Z' }), now)).toBe('revoked');
  });

  it('finds the active grant case-insensitively', () => {
    const grants = [grant({ id: 'old', revokedAt: '2026-11-02T00:00:00Z' }), grant({ id: 'new' })];
    expect(activeGrantFor(grants, 'KUNDE@example.com', now)?.id).toBe('new');
  });
});

describe('content', () => {
  it('derives the type from the file name and rejects everything else', () => {
    expect(contentTypeFor('pitch.HTML')).toBe('text/html; charset=utf-8');
    expect(contentTypeFor('deck.pdf')).toBe('application/pdf');
    expect(contentTypeFor('tool.exe')).toBeUndefined();
    expect(contentTypeFor('noextension')).toBeUndefined();
  });

  it('strips paths and odd characters from file names', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\x\\Pitch <Kunde>.html')).toBe('Pitch _Kunde_.html');
  });

  it('sandboxes HTML without same-origin and blocks outgoing connections', () => {
    const csp = contentHeaders('text/html; charset=utf-8', 'https://share.squer.io')['Content-Security-Policy'] ?? '';
    expect(csp).toMatch(/^sandbox /);
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain('frame-ancestors https://share.squer.io');
  });

  it('does not sandbox PDFs, which browsers refuse to render in a sandbox', () => {
    const csp = contentHeaders('application/pdf', 'https://share.squer.io')['Content-Security-Policy'] ?? '';
    expect(csp).not.toContain('sandbox');
    expect(csp).toContain('frame-ancestors');
  });
});

describe('variant choice', () => {
  it('prefers the exact match, then the language, then the device', () => {
    expect(pickVariant(['de-desktop', 'de-mobile', 'en-desktop', 'en-mobile'], 'en', 'mobile')).toBe('en-mobile');
    expect(pickVariant(['de-mobile', 'en-desktop'], 'en', 'mobile')).toBe('en-desktop');
    expect(pickVariant(['de-mobile', 'de-desktop'], 'en', 'mobile')).toBe('de-mobile');
    expect(pickVariant(['de-desktop'], 'en', 'mobile')).toBe('de-desktop');
    expect(pickVariant([], 'de', 'desktop')).toBeUndefined();
  });
});

describe('content tickets', () => {
  const issued = { expiresAt: '2026-12-01T10:01:00.000Z', firstUsedAt: null };
  const at = (iso: string) => new Date(iso);

  it('is fresh until the redeem window ends', () => {
    expect(ticketState(issued, at('2026-12-01T10:00:00.000Z'))).toBe('fresh');
    expect(ticketState(issued, at('2026-12-01T10:00:59.999Z'))).toBe('fresh');
    expect(ticketState(issued, at('2026-12-01T10:01:00.000Z'))).toBe('dead');
  });

  it('counts only the grace period once used, whatever the redeem window says', () => {
    const used = { ...issued, firstUsedAt: '2026-12-01T10:00:50.000Z' };
    expect(ticketState(used, at('2026-12-01T10:00:50.000Z'))).toBe('grace');
    expect(ticketState(used, at('2026-12-01T10:01:09.999Z'))).toBe('grace');
    expect(ticketState(used, at('2026-12-01T10:01:10.000Z'))).toBe('dead');
    const early = { ...issued, firstUsedAt: '2026-12-01T10:00:01.000Z' };
    expect(ticketState(early, at('2026-12-01T10:00:21.000Z'))).toBe('dead');
    expect(ticketState({ ...issued, firstUsedAt: 'broken' }, at('2026-12-01T10:00:00.000Z'))).toBe('dead');
  });

  it('treats only a top-level navigation as a direct call', () => {
    expect(isDirectNavigation('document')).toBe(true);
    expect(isDirectNavigation(' Document ')).toBe(true);
    for (const value of ['iframe', 'embed', 'object', 'empty', 'frame', 'image', '', null, undefined]) {
      expect(isDirectNavigation(value)).toBe(false);
    }
  });

  it('answers with uncached bilingual notices that link to the portal', () => {
    const expired = expiredPage('https://share.squer.io');
    const direct = portalOnlyPage('https://share.squer.io');
    for (const page of [expired, direct]) {
      expect(page.headers['Cache-Control']).toBe('no-store');
      expect(page.headers['Content-Security-Policy']).toContain('frame-ancestors https://share.squer.io');
      expect(page.body).toContain('href="https://share.squer.io/"');
      expect(page.body).not.toContain('<script');
    }
    expect(direct.body).toContain('über das Portal');
    expect(direct.body).toContain('from the portal');
    expect(direct.body).not.toBe(expired.body);
    expect(expiredPage('').headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });

  it('never lets delivered files be cached', () => {
    for (const type of ['text/html; charset=utf-8', 'application/pdf', 'image/png']) {
      expect(contentHeaders(type, 'https://share.squer.io')['Cache-Control']).toContain('no-store');
    }
  });
});
