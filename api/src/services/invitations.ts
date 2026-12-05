import { ShareError } from '../domain/errors.js';
import { defaultExpiresAt } from '../domain/expiry.js';
import { grantStatus, isValidEmail, isValidExpiry, normalizeEmail } from '../domain/grants.js';
import { invitationText, mailTitle, type MailLanguage } from '../domain/invitationText.js';
import type { Artifact, Grant, Invitation, Principal, Workspace } from '../domain/types.js';
import { DEFAULT_INTERNAL_DOMAINS, isInternalAddress } from '../domain/workspaces.js';
import { grantAccess, recordInvitation, requireAccess, type AdminDeps } from './admin.js';

/**
 * Inviting an external person through the connector (S-83), in three steps: prepare (changes
 * nothing), invite (account and grant, like the portal) and record that the mail was sent. The API
 * builds the text of the mail and never sends it: the person sends it from their own mailbox, with
 * their own mail connector in Claude. The rights are those of the portal (right "share").
 */
export type InvitationDeps = AdminDeps & {
  portalOrigin: string;
  internalDomains?: readonly string[];
};

export interface InvitationInput {
  artifactId: string;
  email: string;
  /** ISO time, null for unlimited; undefined: the end of an existing grant, else the default (S-76). */
  expiresAt?: string | null | undefined;
  language: MailLanguage;
}

export interface PreparedInvitation {
  artifactId: string;
  artifactTitle: string;
  recipient: string;
  /** End of the access; null means unlimited. */
  expiresAt: string | null;
  language: MailLanguage;
  subject: string;
  /** The complete mail as plain text, exactly as the portal proposes it. */
  body: string;
  /** Permanent link the recipient uses; it is part of the body. */
  link: string;
  /** For the inviting person, to look at the artifact before the mail goes out (sign-in with the SQUER account). */
  previewLink: string;
  /** An active grant for this address exists already: inviting only changes its end, if at all. */
  existingGrant: { id: string; expiresAt: string | null } | null;
}

interface Checked {
  artifact: Artifact;
  workspace: Workspace | undefined;
  email: string;
  existing: Grant | undefined;
  expiresAt: string | null;
}

/** The checks of both steps: right "share", an external address, an artifact a recipient can open. */
async function checked(deps: InvitationDeps, principal: Principal, input: InvitationInput): Promise<Checked> {
  const { artifact, workspace } = await requireAccess(deps.store, principal, input.artifactId, 'share');
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) throw new ShareError('invalid', 'invalid e-mail address');
  if (isInternalAddress(email, deps.internalDomains ?? DEFAULT_INTERNAL_DOMAINS)) {
    throw new ShareError('invalid', 'this is a SQUER address: colleagues are added as members, not invited as externals');
  }
  if (artifact.deletedAt !== null) throw new ShareError('invalid', 'the artifact is in the trash; restore it first');
  if (artifact.archivedAt !== null) throw new ShareError('invalid', 'the artifact is deactivated: recipients could not open it; activate it first');
  if (artifact.variants.length === 0) throw new ShareError('invalid', 'the artifact has no version yet; upload a file first');
  const now = deps.clock.now();
  const existing = (await deps.store.listGrantsByArtifact(artifact.id))
    .find((grant) => grant.email === email && grantStatus(grant, now) === 'active');
  const wanted = input.expiresAt !== undefined
    ? input.expiresAt
    : existing ? existing.expiresAt : defaultExpiresAt(workspace?.defaultExpiry, now);
  if (!isValidExpiry(wanted, now)) throw new ShareError('invalid', 'expiry must be in the future');
  return { artifact, workspace, email, existing, expiresAt: wanted === null ? null : new Date(wanted).toISOString() };
}

function prepared(deps: InvitationDeps, principal: Principal, input: InvitationInput, data: Checked): PreparedInvitation {
  const { artifact, email, existing, expiresAt } = data;
  const link = `${deps.portalOrigin}/a/${artifact.id}`;
  const title = mailTitle(input.language, artifact.title, artifact.titleEn);
  const shown = artifact.variants.find((item) => item.key === `${input.language}-desktop`) ?? artifact.variants[0];
  return {
    artifactId: artifact.id,
    artifactTitle: title,
    recipient: email,
    expiresAt,
    language: input.language,
    ...invitationText({ language: input.language, title, link, email, expiresAt, sender: principal.email }),
    link,
    previewLink: `${deps.portalOrigin}/admin/a/${artifact.id}/vorschau/${shown?.key ?? 'de-desktop'}`,
    existingGrant: existing ? { id: existing.id, expiresAt: existing.expiresAt } : null,
  };
}

/** Step 1: what would be sent to whom, and until when. Creates no grant and no account. */
export async function prepareInvitation(deps: InvitationDeps, principal: Principal, input: InvitationInput): Promise<PreparedInvitation> {
  return prepared(deps, principal, input, await checked(deps, principal, input));
}

export interface InvitedExternal extends PreparedInvitation {
  grantId: string;
  /** The grant exists; the mail is the person's to send. Recorded afterwards with recordInvitationSent. */
  mail: 'not_sent_yet';
}

/**
 * Step 2: the account (if missing) and the grant, through grantAccess like the portal, with the
 * same checks as step 1 once more. If the account cannot be created, nothing is shared. For an
 * address that already has an active grant only its end changes, if another one was asked for.
 */
export async function inviteExternal(deps: InvitationDeps, principal: Principal, input: InvitationInput): Promise<InvitedExternal> {
  const data = await checked(deps, principal, input);
  const grant = await grantAccess(deps, principal, data.artifact.id, { email: data.email, expiresAt: data.expiresAt });
  return { ...prepared(deps, principal, input, { ...data, expiresAt: grant.expiresAt }), grantId: grant.id, mail: 'not_sent_yet' };
}

/**
 * Step 3: notes that the person sent the invitation from their own mailbox, like the portal does
 * after its own send. The grant is named by its id or by the address of its recipient.
 */
export async function recordInvitationSent(
  deps: AdminDeps, principal: Principal, input: { artifactId: string; grantId?: string | undefined; email?: string | undefined },
): Promise<Invitation> {
  if (input.grantId !== undefined) return recordInvitation(deps, principal, input.artifactId, input.grantId);
  await requireAccess(deps.store, principal, input.artifactId, 'share');
  const email = normalizeEmail(input.email ?? '');
  const now = deps.clock.now();
  const grant = (await deps.store.listGrantsByArtifact(input.artifactId))
    .find((item) => item.email === email && grantStatus(item, now) === 'active');
  if (!grant) throw new ShareError('not_found', 'no active grant for this address');
  return recordInvitation(deps, principal, input.artifactId, grant.id);
}
