import { formatDate, translate, type Language } from '../i18n/index.js';

export interface InvitationInput {
  language: Language;
  title: string;
  link: string;
  email: string;
  expiresAt: string | null;
  sender: string;
}

/** Proposal for subject and text; the sender edits both before sending. */
export function draftInvitation(input: InvitationInput): { subject: string; body: string } {
  const expiry = input.expiresAt
    ? translate(input.language, 'inviteExpiryLine', { date: formatDate(input.language, input.expiresAt) })
    : '';
  return {
    subject: translate(input.language, 'inviteSubjectTemplate', { title: input.title }),
    body: translate(input.language, 'inviteBodyTemplate', {
      title: input.title, link: input.link, email: input.email, expiry, sender: input.sender,
    }),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Plain text to HTML for Graph: escaped, line breaks kept, the portal link clickable. */
export function bodyToHtml(body: string, link: string): string {
  const escapedLink = escapeHtml(link);
  const html = escapeHtml(body).split('\n').join('<br>');
  return html.split(escapedLink).join(`<a href="${escapedLink}">${escapedLink}</a>`);
}

/** Expiry from the duration chosen in the form; null means unlimited. */
export function expiryFrom(choice: string, date: string, now: Date): string | null {
  if (choice === 'unlimited') return null;
  if (choice === 'date') return date ? new Date(`${date}T23:59:59`).toISOString() : null;
  const days = Number(choice);
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}
