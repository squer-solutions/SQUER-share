/**
 * Shows delivered content. The content comes from another origin (the Function App host); HTML and
 * SVG are additionally sandboxed without allow-same-origin, here and by the CSP of the content host.
 * PDFs are not sandboxed because browsers refuse to render them in a sandbox.
 */
export function Frame({ url, contentType, title }: { url: string; contentType: string; title: string }) {
  const active = contentType.startsWith('text/html') || contentType.startsWith('image/svg+xml');
  return (
    <iframe
      className="viewer"
      title={title}
      src={url}
      referrerPolicy="no-referrer"
      sandbox={active ? 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads' : undefined}
    />
  );
}
