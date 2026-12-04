/** Absolute link into the portal, e.g. for invitations. */
export function portalUrl(path: string): string {
  return `${window.location.origin}${path}`;
}
