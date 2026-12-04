/**
 * An artifact can have up to four files: German or English, for desktop or phone.
 * The viewer gets the best match for language and device, with fixed fallbacks.
 */

export type Language = 'de' | 'en';
export type Device = 'desktop' | 'mobile';
export type VariantKey = `${Language}-${Device}`;

export const LANGUAGES: readonly Language[] = ['de', 'en'];
export const DEVICES: readonly Device[] = ['desktop', 'mobile'];
export const VARIANT_KEYS: readonly VariantKey[] = ['de-desktop', 'de-mobile', 'en-desktop', 'en-mobile'];

export function parseVariant(value: string | null | undefined): VariantKey | undefined {
  return VARIANT_KEYS.find((key) => key === value);
}

export function variantKey(language: Language, device: Device): VariantKey {
  return `${language}-${device}`;
}

export function languageOf(key: VariantKey): Language {
  return key.startsWith('de') ? 'de' : 'en';
}

export function deviceOf(key: VariantKey): Device {
  return key.endsWith('mobile') ? 'mobile' : 'desktop';
}

/**
 * Best variant for the wish: exact match, then the same language on the other device (language
 * matters more than layout), then the other language on the same device, then anything.
 */
export function pickVariant(available: readonly VariantKey[], language: Language, device: Device): VariantKey | undefined {
  const otherLanguage: Language = language === 'de' ? 'en' : 'de';
  const otherDevice: Device = device === 'desktop' ? 'mobile' : 'desktop';
  const order: VariantKey[] = [
    variantKey(language, device),
    variantKey(language, otherDevice),
    variantKey(otherLanguage, device),
    variantKey(otherLanguage, otherDevice),
  ];
  return order.find((key) => available.includes(key));
}
