import { createContext, useContext } from 'react';
import { share as de, type ShareTexts } from './de/share.js';
import { share as en } from './en/share.js';

export type Language = 'de' | 'en';
export type TextKey = keyof ShareTexts;

const TEXTS: Record<Language, ShareTexts> = { de, en };

export function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem('language');
    if (stored === 'de' || stored === 'en') return stored;
  } catch {
    // storage may be blocked; fall back to the browser language
  }
  return navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/** True for a key that has a text; for keys built from data of the API, e.g. finding_<code>. */
export function isTextKey(key: string): key is TextKey {
  return Object.hasOwn(de, key);
}

export function translate(language: Language, key: TextKey, values: Record<string, string | number> = {}): string {
  return TEXTS[language][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match);
}

export function formatDate(language: Language, iso: string): string {
  return new Date(iso).toLocaleDateString(language === 'de' ? 'de-AT' : 'en-GB', { dateStyle: 'medium' });
}

export function formatDateTime(language: Language, iso: string): string {
  return new Date(iso).toLocaleString(language === 'de' ? 'de-AT' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export interface I18n {
  language: Language;
  setLanguage(language: Language): void;
  t(key: TextKey, values?: Record<string, string | number>): string;
}

export const I18nContext = createContext<I18n>({
  language: 'de',
  setLanguage: () => undefined,
  t: (key, values) => translate('de', key, values),
});

export function useI18n(): I18n {
  return useContext(I18nContext);
}
