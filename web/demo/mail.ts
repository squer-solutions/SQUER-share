// Demo only: replaces src/lib/mail.ts. Sends nothing; pretends the mail left the sender's mailbox.
export function mailConfigured(): boolean {
  return true;
}

export class WrongAccountError extends Error {
  constructor(readonly account: string) {
    super('signed in to Graph with another account');
  }
}

export async function sendFromOwnMailbox(
  _senderEmail: string, _message: { to: string; subject: string; html: string },
): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 600));
}
