import { describe, expect, it } from 'vitest';
import { ACTIVITY_KINDS } from '../../api/src/domain/activity.js';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { isTextKey, translate, type Language, type TextKey } from '../src/i18n/index.js';
import { activityLine, SHOWN_KINDS } from '../src/lib/activity.js';
import type { ActivityEvent } from '../src/lib/types.js';

const t = (language: Language) => (key: TextKey, values?: Record<string, string | number>) => translate(language, key, values);

function event(kind: string, detail: ActivityEvent['detail'] = {}): ActivityEvent {
  return { id: 'e', at: '2026-12-01T10:00:00.000Z', actor: 'eva@squer.io', kind, artifactId: 'a', workspaceId: null, detail };
}

const line = (kind: string, detail: ActivityEvent['detail'] = {}, language: Language = 'de') =>
  activityLine(t(language), language, event(kind, detail)).text;

describe('activity log in the display', () => {
  it('has an icon and a German and an English text for every kind of the API', () => {
    expect([...SHOWN_KINDS].sort()).toEqual([...ACTIVITY_KINDS].sort());
    for (const kind of ACTIVITY_KINDS) expect(isTextKey(`activity_${kind}`), kind).toBe(true);
    const kindKeys = (texts: object) => Object.keys(texts).filter((key) => key.startsWith('activity_')).sort();
    expect(kindKeys(de)).toEqual(ACTIVITY_KINDS.map((kind) => `activity_${kind}`).sort());
    expect(kindKeys(en)).toEqual(kindKeys(de));
  });

  it('leaves no placeholder open, whatever the detail holds', () => {
    for (const language of ['de', 'en'] as const) {
      for (const kind of ACTIVITY_KINDS) {
        expect(line(kind, {}, language), kind).not.toMatch(/\{\w+\}/);
        expect(line(kind, { email: 'x@example.com', from: 'read', to: 'edit', variant: 'de-desktop', fileName: 'a.html', name: 'Ordner', fields: ['title'] }, language))
          .not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('writes levels, ends, places and versions as people read them', () => {
    expect(line('member_added', { email: 'ben@squer.io', to: 'share' })).toBe('Intern geteilt mit ben@squer.io (Lesen + Teilen)');
    expect(line('member_level_changed', { email: 'ben@squer.io', from: 'read', to: 'edit' })).toBe('Stufe von ben@squer.io geändert: Lesen → Bearbeiten');
    expect(line('grant_created', { email: 'kunde@example.com', to: '' })).toBe('Freigegeben für kunde@example.com (unbefristet)');
    expect(line('grant_created', { email: 'kunde@example.com', to: '2027-01-31T12:00:00.000Z' })).toBe('Freigegeben für kunde@example.com (bis 31.01.2027)');
    expect(line('grant_expiry_changed', { email: 'kunde@example.com', from: '', to: '2027-01-31T12:00:00.000Z' }))
      .toBe('Ablauf für kunde@example.com geändert: unbefristet → 31.01.2027');
    expect(line('artifact_moved', { from: '', to: 'Kunde › Pitch' })).toBe('Verschoben: private Ablage → Kunde › Pitch');
    expect(line('folder_moved', { name: 'Alt', from: '', to: 'Pitch' })).toBe('Ordner „Alt“ verschoben: oberste Ebene → Pitch');
    expect(line('version_replaced', { variant: 'en-mobile', fileName: 'pitch.html' })).toBe('Fassung English · Handy ersetzt (pitch.html)');
    expect(line('artifact_texts_changed', { fields: ['title', 'descriptionEn'] })).toBe('Texte geändert: Titel, Beschreibung (EN)');
    expect(line('grant_revoked', { email: 'kunde@example.com' }, 'en')).toBe('Access of kunde@example.com revoked');
    expect(line('version_restored', { variant: 'de-desktop', fileName: 'v1.html' })).toBe('Frühere Datei der Fassung Deutsch · Desktop wiederhergestellt (v1.html)');
    expect(line('workspace_default_expiry_changed', { from: '', to: '90' })).toBe('Standard-Ablauf für externe Freigaben geändert: nicht festgelegt → 90 Tage');
    expect(line('workspace_default_expiry_changed', { from: '7', to: 'unlimited' }, 'en')).toBe('Default expiry for external grants changed: 7 days → unlimited');
    expect(line('grant_removed', { email: 'kunde@example.com' })).toBe('Person gelöscht: Freigabe für kunde@example.com entfernt');
  });

  it('shows a kind it does not know instead of failing', () => {
    expect(activityLine(t('de'), 'de', event('later_kind'))).toEqual({ icon: 'dots', text: 'Änderung (later_kind)' });
    expect(activityLine(t('de'), 'de', event('toString')).icon).toBe('dots');
    expect(line('member_added', { email: 'ben@squer.io', to: 'later_level' })).toContain('later_level');
  });
});
