import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from '@azure/msal-browser';

/**
 * Sends an invitation from the mailbox of the signed-in employee through Microsoft Graph with the
 * delegated permission Mail.Send. The token lives only in this browser tab; the API never sends mail
 * and never holds a mail permission. The mail lands in the sender's "Sent Items".
 */

const SCOPES = ['Mail.Send'];

let client: PublicClientApplication | undefined;

export function mailConfigured(): boolean {
  return Boolean(import.meta.env.VITE_MAIL_CLIENT_ID && import.meta.env.VITE_INTERNAL_TENANT_ID);
}

async function msal(): Promise<PublicClientApplication> {
  if (client) return client;
  client = new PublicClientApplication({
    auth: {
      clientId: import.meta.env.VITE_MAIL_CLIENT_ID ?? '',
      authority: `https://login.microsoftonline.com/${import.meta.env.VITE_INTERNAL_TENANT_ID ?? ''}`,
      redirectUri: `${window.location.origin}/mail-redirect.html`,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await client.initialize();
  return client;
}

async function token(loginHint: string): Promise<{ accessToken: string; account: AccountInfo }> {
  const app = await msal();
  const account = app.getAllAccounts().find((item) => item.username.toLowerCase() === loginHint);
  if (account) {
    try {
      const result = await app.acquireTokenSilent({ scopes: SCOPES, account });
      return { accessToken: result.accessToken, account: result.account };
    } catch (error) {
      if (!(error instanceof InteractionRequiredAuthError)) throw error;
    }
  }
  const result = await app.acquireTokenPopup({ scopes: SCOPES, loginHint });
  return { accessToken: result.accessToken, account: result.account };
}

export class WrongAccountError extends Error {
  constructor(readonly account: string) {
    super('signed in to Graph with another account');
  }
}

export async function sendFromOwnMailbox(
  senderEmail: string, message: { to: string; subject: string; html: string },
): Promise<void> {
  const { accessToken, account } = await token(senderEmail);
  if (account.username.toLowerCase() !== senderEmail) throw new WrongAccountError(account.username);
  const response = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: message.subject,
        body: { contentType: 'HTML', content: message.html },
        toRecipients: [{ emailAddress: { address: message.to } }],
      },
      saveToSentItems: true,
    }),
  });
  if (!response.ok) throw new Error(`Graph sendMail failed with ${response.status}`);
}
