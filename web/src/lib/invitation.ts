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

export interface MultiInvitationInput {
  language: Language;
  items: { title: string; link: string }[];
  email: string;
  expiresAt: string | null;
  sender: string;
}

/** One mail for several artifacts: a line with title and link for each. A single one reads like draftInvitation. */
export function draftMultiInvitation(input: MultiInvitationInput): { subject: string; body: string } {
  const [first] = input.items;
  if (input.items.length === 1 && first) return draftInvitation({ ...input, title: first.title, link: first.link });
  const expiry = input.expiresAt
    ? translate(input.language, 'inviteExpiryLine', { date: formatDate(input.language, input.expiresAt) })
    : '';
  const items = input.items.map((item) => `– ${item.title}:\n  ${item.link}`).join('\n');
  return {
    subject: translate(input.language, 'inviteManySubjectTemplate', { count: input.items.length }),
    body: translate(input.language, 'inviteManyBodyTemplate', { items, email: input.email, expiry, sender: input.sender }),
  };
}

/** Note to a colleague that an artifact was shared internally; the link leads into the administration. */
export function draftMemberMail(input: { language: Language; title: string; link: string; rights: string; sender: string }) {
  return {
    subject: translate(input.language, 'memberMailSubjectTemplate', { title: input.title }),
    body: translate(input.language, 'memberMailBodyTemplate', {
      title: input.title, link: input.link, rights: input.rights, sender: input.sender,
    }),
  };
}

/** The same note for several artifacts at once: a line with title and link for each. A single one reads like draftMemberMail. */
export function draftMemberMailMany(input: { language: Language; items: { title: string; link: string }[]; rights: string; sender: string }) {
  const [first] = input.items;
  if (input.items.length === 1 && first) return draftMemberMail({ ...input, title: first.title, link: first.link });
  const items = input.items.map((item) => `– ${item.title}:\n  ${item.link}`).join('\n');
  return {
    subject: translate(input.language, 'memberMailManySubjectTemplate', { count: input.items.length }),
    body: translate(input.language, 'memberMailManyBodyTemplate', { items, rights: input.rights, sender: input.sender }),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Plain text to HTML for Graph: escaped, line breaks kept, the portal links clickable. */
export function bodyToHtml(body: string, links: string | readonly string[]): string {
  let html = escapeHtml(body).split('\n').join('<br>');
  for (const link of new Set(typeof links === 'string' ? [links] : links)) {
    const escapedLink = escapeHtml(link);
    html = html.split(escapedLink).join(`<a href="${escapedLink}">${escapedLink}</a>`);
  }
  return html;
}

/** Expiry from the duration chosen in the form; null means unlimited. */
export function expiryFrom(choice: string, date: string, now: Date): string | null {
  if (choice === 'unlimited') return null;
  if (choice === 'date') return date ? new Date(`${date}T23:59:59`).toISOString() : null;
  const days = Number(choice);
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}
