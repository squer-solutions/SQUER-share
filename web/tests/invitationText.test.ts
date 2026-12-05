import { describe, expect, it } from 'vitest';
import { invitationText, mailTitle } from '../../api/src/domain/invitationText.js';
import { draftInvitation } from '../src/lib/invitation.js';
import { localized } from '../src/lib/variants.js';

/**
 * The connector hands Claude the invitation text to send from the person's own mailbox (S-83). It
 * must be the text the portal proposes in its own dialog, so both are compared here.
 */
describe('invitation text of the connector and of the portal', () => {
  const base = { title: 'Angebot „Müller“ 2027', link: 'https://share.squer.io/a/3f2504e0-4f89-41d3-9a0c-0305e82c3301', email: 'kunde@example.com', sender: 'eva@squer.io' };

  it('is the same in German and English, with an end and without', () => {
    for (const language of ['de', 'en'] as const) {
      // Midday, so the date is the same in every time zone the test may run in.
      for (const expiresAt of ['2027-01-31T12:00:00.000Z', '2026-12-08T11:30:00.000Z', null]) {
        const input = { ...base, language, expiresAt };
        expect(invitationText(input), `${language} ${expiresAt}`).toEqual(draftInvitation(input));
      }
    }
  });

  it('chooses the title of the mail like the portal', () => {
    for (const language of ['de', 'en'] as const) {
      for (const english of ['Offer', '', '  ']) {
        expect(mailTitle(language, 'Angebot', english)).toBe(localized(language, 'Angebot', english));
      }
    }
  });
});
