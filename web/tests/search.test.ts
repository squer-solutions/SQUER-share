import { describe, expect, it } from 'vitest';
import { normalizeText } from '../../api/src/domain/search.js';
import { MAX_PAGE_SIZE as API_MAX_PAGE_SIZE } from '../../api/src/domain/paging.js';
import { foldText, MAX_PAGE_SIZE, PAGE_SIZE, placeLabel, reloadSize, textMatches } from '../src/lib/search.js';

describe('search in the browser', () => {
  it('folds text exactly like the API', () => {
    for (const text of ['Überblick ÄÖÜ', 'Café Straße', 'ŁÓDŹ', 'über', 'ｆｕｌｌ ﬁn', 'Pitch 2026']) {
      expect(foldText(text), text).toBe(normalizeText(text));
    }
  });

  it('narrows folder names by every word, ignoring case and diacritics', () => {
    expect(textMatches('', 'Angebote')).toBe(true);
    expect(textMatches('ANGE', 'Angebote')).toBe(true);
    expect(textMatches('muller 2026', 'Müller Angebote 2026')).toBe(true);
    expect(textMatches('muller 2027', 'Müller Angebote 2026')).toBe(false);
  });

  it('asks again for as many rows as are shown, within the bounds of the API', () => {
    expect(MAX_PAGE_SIZE).toBe(API_MAX_PAGE_SIZE);
    expect(reloadSize(0)).toBe(PAGE_SIZE);
    expect(reloadSize(120)).toBe(120);
    expect(reloadSize(5000)).toBe(MAX_PAGE_SIZE);
  });

  it('writes the place of a hit as a path', () => {
    expect(placeLabel({ workspaceId: 'w', workspaceName: 'Kunde A', folders: ['Angebote', '2026'] })).toBe('Kunde A › Angebote › 2026');
    expect(placeLabel({ workspaceId: 'w', workspaceName: 'Kunde A', folders: [] })).toBe('Kunde A');
  });
});
