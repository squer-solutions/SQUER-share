/**
 * Artifacts open in a window of their own, full size, never embedded in the portal (S-20). The new
 * window loads a portal page that asks the API for a ticket and then replaces itself with the
 * content. It opens synchronously in the click, so no popup blocker interferes.
 */
export function openInNewWindow(path: string): void {
  window.open(path, '_blank', 'noopener');
}
