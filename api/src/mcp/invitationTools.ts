import { z } from 'zod';
import * as invitations from '../services/invitations.js';
import type { Tool, ToolSpec } from './tools.js';

/**
 * Tools that invite an external person (S-83), in three steps: prepare_invitation (reads only),
 * invite_external (account and grant, after the person's yes) and record_invitation_sent. SQUER
 * Share sends no mail and has no mail permission: Claude sends the mail from the person's own
 * mailbox with a mail connector of the conversation, with exactly the text these tools return.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

const invitationShape = {
  artifactId: z.uuid().describe('ID of the artifact, from list_artifacts or create_artifact'),
  email: z.string().trim().min(3).max(254).describe('E-mail address of the one external recipient. SQUER addresses are refused: colleagues are added as members'),
  days: z.number().int().min(1).max(730).optional().describe('Access for this many days from now, e.g. 7, 30, 90'),
  expiresAt: z.iso.datetime({ offset: true }).optional().describe('Access until this moment, ISO 8601 with offset, e.g. 2027-01-31T23:59:59+01:00'),
  unlimited: z.boolean().optional().describe('true: access without expiry'),
  language: z.enum(['de', 'en']).default('de').describe('Language of the mail: de (default) or en'),
};

const invitationInput = z.object(invitationShape)
  .refine((value) => [value.days !== undefined, value.expiresAt !== undefined, value.unlimited === true].filter(Boolean).length <= 1,
    'give at most one of days, expiresAt or unlimited=true; none: the default of the workspace, otherwise 30 days');

function inputOf(input: z.output<typeof invitationInput>, now: Date): invitations.InvitationInput {
  const expiresAt = input.unlimited === true ? null
    : input.days !== undefined ? new Date(now.getTime() + input.days * DAY_MS).toISOString()
      : input.expiresAt;
  return { artifactId: input.artifactId, email: input.email, expiresAt, language: input.language };
}

const EXPIRY_NOTE = 'Expiry: days, expiresAt or unlimited=true; with none of them the default of the workspace the artifact lies in applies, otherwise 30 days (for an address that already has an active grant: its current end).';

type Define = <S extends z.ZodType>(definition: Tool<S>) => ToolSpec;

export function invitationTools(tool: Define): ToolSpec[] {
  return [
    tool({
      name: 'prepare_invitation',
      title: 'Prepare invitation',
      description: `Step 1 of inviting an external person to an artifact. Changes nothing: no grant, no account, no mail. Checks that the person may share the artifact, that the address is external and that the artifact can be opened (not in the trash, not deactivated, at least one version). Returns recipient, expiresAt (null: unlimited), subject and body of the mail exactly as the portal would send it, link (the permanent link in the body), previewLink (for the person to look at the artifact first) and existingGrant (not null: the address already has access; inviting again only resends the mail and changes the end if asked). ${EXPIRY_NOTE} ALWAYS call this first, show the person the recipient, the expiry, the FULL mail text and the preview link, and ask for a yes before anything else. If the conversation has no mail connector for the person's own mailbox, say so now, before anything is created.`,
      input: invitationInput,
      readOnly: true,
      run: (deps, principal, input) => invitations.prepareInvitation(deps, principal, inputOf(input, deps.clock.now())),
    }),
    tool({
      name: 'invite_external',
      title: 'Invite external person',
      description: `Step 2, only after the person said yes to what prepare_invitation showed; requires that confirmation. Gives the address access to the artifact: creates the account of the recipient if it is missing and the grant, exactly like the portal; if the account cannot be created, nothing is shared. Calling it again for the same address creates nothing new and only changes the end if another one is given. Use the same arguments as in prepare_invitation. Not destructive: the grant can be revoked (revoke_grant). Returns grantId, subject, body, link and mail "not_sent_yet": SQUER Share sends NO mail. Next, send the mail from the person's own mailbox with a mail connector of this conversation (e.g. Microsoft 365 / Outlook): subject and body EXACTLY as returned, to exactly this one recipient, no CC, no BCC, nothing added or changed. Then call record_invitation_sent. If sending fails, the grant stays: tell the person, and do not call record_invitation_sent. ${EXPIRY_NOTE}`,
      input: invitationInput,
      readOnly: false,
      run: (deps, principal, input) => invitations.inviteExternal(deps, principal, inputOf(input, deps.clock.now())),
    }),
    tool({
      name: 'record_invitation_sent',
      title: 'Record sent invitation',
      description: 'Step 3: notes that the invitation mail for a grant was sent from the person\'s own mailbox, with time and sender, as the portal does after its own send. Call it only after the mail was really sent (by the mail connector, or the person says they sent it themselves). Until then the portal shows the grant as "mail not sent". Give grantId (from invite_external or get_artifact) or the email of the recipient.',
      input: z.object({
        artifactId: invitationShape.artifactId,
        grantId: z.uuid().optional().describe('ID of the grant, from invite_external or get_artifact (grants[].id)'),
        email: z.string().trim().min(3).max(254).optional().describe('Address of the recipient, instead of grantId'),
      }).refine((value) => (value.grantId === undefined) !== (value.email === undefined), 'give exactly one of grantId or email'),
      readOnly: false,
      run: (deps, principal, input) => invitations.recordInvitationSent(deps, principal, input),
    }),
  ];
}
