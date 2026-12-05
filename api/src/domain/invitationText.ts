/**
 * Text of the invitation mail to an external person (S-83): the same subject and body the portal
 * proposes in its invitation dialog (web/src/lib/invitation.ts with the texts inviteSubjectTemplate,
 * inviteBodyTemplate and inviteExpiryLine in web/src/i18n). A test in web/tests compares both, so
 * they cannot drift apart. The API only builds the text; it never sends mail.
 */
export type MailLanguage = 'de' | 'en';

export interface InvitationTextInput {
  language: MailLanguage;
  title: string;
  /** Permanent link of the artifact in the portal, https://<portal>/a/<id>. */
  link: string;
  /** Address of the recipient; they sign in with it. */
  email: string;
  /** Null means unlimited: the text then has no line about the end. */
  expiresAt: string | null;
  /** Address of the inviting person, as signature. */
  sender: string;
}

const TEXTS: Record<MailLanguage, { subject: string; body: string; expiry: string; locale: string }> = {
  de: {
    subject: '{title} – von SQUER für Sie freigegeben',
    body: 'Guten Tag,\n\nich habe Ihnen „{title}“ freigegeben. Sie finden es hier:\n{link}\n\nMelden Sie sich mit dieser E-Mail-Adresse ({email}) an; Sie erhalten dabei einen Einmalcode per Mail. Ein Konto oder Passwort brauchen Sie nicht.{expiry}\n\nViele Grüße\n{sender}',
    expiry: '\nDer Zugriff ist bis {date} möglich.',
    locale: 'de-AT',
  },
  en: {
    subject: '{title} – shared with you by SQUER',
    body: 'Hello,\n\nI have shared “{title}” with you. You can find it here:\n{link}\n\nSign in with this e-mail address ({email}); you will receive a one-time code by e-mail. No account or password needed.{expiry}\n\nBest regards\n{sender}',
    expiry: '\nAccess is possible until {date}.',
    locale: 'en-GB',
  },
};

/** The browser of the portal formats the date in the person's own time zone; the API uses that of SQUER. */
const TIME_ZONE = 'Europe/Vienna';

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** German title, or the English one for an English mail when there is one (as in the portal). */
export function mailTitle(language: MailLanguage, title: string, titleEn: string): string {
  return language === 'en' && titleEn.trim() !== '' ? titleEn : title;
}

export function invitationText(input: InvitationTextInput): { subject: string; body: string } {
  const texts = TEXTS[input.language];
  const date = input.expiresAt === null
    ? ''
    : new Date(input.expiresAt).toLocaleDateString(texts.locale, { dateStyle: 'medium', timeZone: TIME_ZONE });
  return {
    subject: fill(texts.subject, { title: input.title }),
    body: fill(texts.body, {
      title: input.title, link: input.link, email: input.email, sender: input.sender,
      expiry: input.expiresAt === null ? '' : fill(texts.expiry, { date }),
    }),
  };
}
