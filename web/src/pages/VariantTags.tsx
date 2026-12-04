import { useI18n } from '../i18n/index.js';
import type { VariantKey } from '../lib/types.js';
import { DEVICES, deviceOf, LANGUAGES, languageOf } from '../lib/variants.js';

/** Which languages and views exist, e.g. "DE EN · Desktop Handy". */
export function VariantTags({ variants }: { variants: readonly VariantKey[] }) {
  const { t } = useI18n();
  const languages = LANGUAGES.filter((language) => variants.some((key) => languageOf(key) === language));
  const devices = DEVICES.filter((device) => variants.some((key) => deviceOf(key) === device));
  return (
    <span className="tags">
      {languages.map((language) => <span key={language} className="tag brand">{language.toUpperCase()}</span>)}
      {devices.map((device) => <span key={device} className="tag">{t(`device_${device}`)}</span>)}
    </span>
  );
}
