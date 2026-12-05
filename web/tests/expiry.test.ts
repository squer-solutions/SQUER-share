import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { initialExpiryChoice, settingChoice, settingChoices, settingFromChoice, withDays } from '../src/lib/expiry.js';
import { expiryFrom } from '../src/lib/invitation.js';

describe('default expiry of a workspace', () => {
  it('preselects the default of the workspace in the share dialog, otherwise 30 days', () => {
    expect(initialExpiryChoice(undefined)).toBe('30');
    expect(initialExpiryChoice(null)).toBe('30');
    expect(initialExpiryChoice(7)).toBe('7');
    expect(initialExpiryChoice(14)).toBe('14');
    expect(initialExpiryChoice('unlimited')).toBe('unlimited');
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(expiryFrom(initialExpiryChoice(14), '', now)).toBe('2026-12-15T10:00:00.000Z');
    expect(expiryFrom(initialExpiryChoice('unlimited'), '', now)).toBeNull();
  });

  it('maps the setting to its select and back', () => {
    for (const setting of [null, 7, 30, 90, 14, 730, 'unlimited'] as const) {
      expect(settingFromChoice(settingChoice(setting))).toBe(setting);
    }
    for (const choice of ['', 'standard', '0', '731', 'date', '1.5', '-3']) expect(settingFromChoice(choice)).toBeNull();
  });

  it('offers the usual periods and shows another current value in order', () => {
    expect(settingChoices(null)).toEqual(['standard', '7', '30', '90', 'unlimited']);
    expect(settingChoices(30)).toEqual(['standard', '7', '30', '90', 'unlimited']);
    expect(settingChoices(14)).toEqual(['standard', '7', '14', '30', '90', 'unlimited']);
    expect(settingChoices(365)).toEqual(['standard', '7', '30', '90', '365', 'unlimited']);
    expect(withDays(['unlimited', '7', '30', '90', 'date'], '3')).toEqual(['unlimited', '3', '7', '30', '90', 'date']);
    expect(withDays(['unlimited', '7', '30', '90', 'date'], '180')).toEqual(['unlimited', '7', '30', '90', '180', 'date']);
    expect(withDays(['unlimited', '7', '30', '90', 'date'], 'unlimited')).toEqual(['unlimited', '7', '30', '90', 'date']);
  });

  it('has its texts in both languages', () => {
    for (const key of ['wsDefaultExpiry', 'wsDefaultExpiryHint', 'wsDefaultExpiryStandard', 'inviteWorkspaceDefault'] as const) {
      expect(de[key]).not.toBe('');
      expect(en[key]).not.toBe('');
    }
  });
});
