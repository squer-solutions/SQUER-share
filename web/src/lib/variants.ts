import type { Device, Language, VariantKey } from './types.js';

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
