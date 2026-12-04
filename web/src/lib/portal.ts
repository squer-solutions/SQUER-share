/** Absolute link into the portal, e.g. for invitations. */
export function portalUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

/** Leaves the app for a sign-in or sign-out address of the Static Web App (/.auth/…). */
export function leaveTo(url: string): void {
  window.location.assign(url);
}
