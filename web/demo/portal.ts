// Demo only: the demo runs from a file, so links show the intended portal address.
export function portalUrl(path: string): string {
  return `https://share.squer.io${path}`;
}

export const LEAVE_EVENT = 'demo-leave';

/** Sign-in and sign-out never leave the demo page; demo/main.tsx switches the view instead. */
export function leaveTo(url: string): void {
  window.dispatchEvent(new CustomEvent<string>(LEAVE_EVENT, { detail: url }));
}
