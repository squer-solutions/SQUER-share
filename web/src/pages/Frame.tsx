import { detectDevice } from '../lib/variants.js';
import type { Device } from '../lib/types.js';

/**
 * Shows delivered content inside the portal page. The content comes from another origin (the
 * Function App host); HTML and SVG are additionally sandboxed without allow-same-origin, here and by
 * the CSP of the content host. PDFs are not sandboxed because browsers refuse to render them in a
 * sandbox. A phone version on a large screen is shown in a phone-sized frame, so it looks as intended.
 *
 * The URL carries a ticket that works once. The caller mounts this component with a fresh URL and
 * never mounts it again with the same one; the URL appears nowhere but in this src.
 */
export function Frame({ url, contentType, title, device }: { url: string; contentType: string; title: string; device: Device }) {
  const active = contentType.startsWith('text/html') || contentType.startsWith('image/svg+xml');
  const phoneFrame = device === 'mobile' && detectDevice() === 'desktop';
  return (
    <div className={phoneFrame ? 'stage phone' : 'stage'}>
      <iframe
        className="viewer"
        title={title}
        src={url}
        referrerPolicy="no-referrer"
        sandbox={active ? 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads' : undefined}
      />
    </div>
  );
}
