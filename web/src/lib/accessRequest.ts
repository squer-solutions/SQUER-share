/**
 * A prepared mail for the person's own mail program, to ask for access. It never has a recipient:
 * the page does not know and must not tell who owns an artifact or whether it exists, so the
 * person addresses it to whoever sent them the link.
 */
export function accessRequestMailto(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`;
}
