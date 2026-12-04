import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import type { Device } from '../lib/types.js';
import { detectDevice } from '../lib/variants.js';
import { Frame } from './Frame.js';

export interface Opened {
  contentUrl: string;
  contentType: string;
  title: string;
  device: Device;
}

/**
 * The window an artifact opens in. Replaces itself with the content, so the artifact fills the
 * whole window exactly as it was made; only a phone version on a large screen stays inside a
 * phone-sized frame, because stretched to full width it would not look as intended.
 */
export function Opening({ load }: { load: () => Promise<Opened> }) {
  const { t } = useI18n();
  const [framed, setFramed] = useState<Opened | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    load().then((opened) => {
      if (opened.device === 'mobile' && detectDevice() === 'desktop') setFramed(opened);
      else window.location.replace(opened.contentUrl);
    }, () => setFailed(true));
  }, [load]);

  if (failed) return <main><div className="panel"><p className="error">{t('notAvailable')}</p></div></main>;
  if (!framed) return <main><p className="muted">{t('opening')}</p></main>;
  return (
    <main className="wide">
      <Frame url={framed.contentUrl} contentType={framed.contentType} title={framed.title} device="mobile" />
    </main>
  );
}
