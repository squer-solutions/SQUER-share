import type { Device, Language, VariantKey } from './types.js';

/** File types the upload fields offer; the API decides by the file name (api/src/domain/content.ts). */
export const ACCEPT = '.html,.htm,.pdf,.png,.jpg,.jpeg,.svg,.webp';

export const VARIANT_KEYS: readonly VariantKey[] = ['de-desktop', 'de-mobile', 'en-desktop', 'en-mobile'];
export const LANGUAGES: readonly Language[] = ['de', 'en'];
export const DEVICES: readonly Device[] = ['desktop', 'mobile'];

export function variantKey(language: Language, device: Device): VariantKey {
  return `${language}-${device}`;
}

export function languageOf(key: VariantKey): Language {
  return key.startsWith('de') ? 'de' : 'en';
}

export function deviceOf(key: VariantKey): Device {
  return key.endsWith('mobile') ? 'mobile' : 'desktop';
}

/** Phone when the viewport is narrow; the same breakpoint as the layout (styles/app.css). */
export function detectDevice(width = window.innerWidth): Device {
  return width <= 640 ? 'mobile' : 'desktop';
}

/** Text in the viewer's language; the German text is the fallback. */
export function localized(language: Language, german: string, english: string): string {
  return language === 'en' && english.trim() !== '' ? english : german;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function parseVariantKey(value: string | null | undefined): VariantKey | undefined {
  return VARIANT_KEYS.find((key) => key === value);
}

/**
 * Version from the file name that the Claude skill "squer-share-export" writes, e.g.
 * pitch.en-mobile.html or pitch_de-desktop.pdf. Other names give undefined; then the person
 * chooses the version by hand.
 */
export function variantFromFileName(fileName: string): VariantKey | undefined {
  const match = /[._-](de|en)[._-](desktop|mobile)\.[a-z0-9]+$/i.exec(fileName);
  if (!match?.[1] || !match[2]) return undefined;
  return parseVariantKey(`${match[1].toLowerCase()}-${match[2].toLowerCase()}`);
}

/** The languages an artifact exists in, in the order of LANGUAGES. */
export function languagesOf(keys: readonly VariantKey[]): Language[] {
  return LANGUAGES.filter((language) => keys.some((key) => languageOf(key) === language));
}
