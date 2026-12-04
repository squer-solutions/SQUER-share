/** Shapes of the API responses (api/src/services). */

export type Language = 'de' | 'en';
export type Device = 'desktop' | 'mobile';
export type VariantKey = `${Language}-${Device}`;

export interface GuestArtifact {
  id: string;
  title: string;
  description: string;
  titleEn: string;
  descriptionEn: string;
  variants: VariantKey[];
  updatedAt: string;
  expiresAt: string | null;
  /** The own grant ends within seven days. */
  expiresSoon: boolean;
  /** Who shared it with this address. */
  sharedBy: string;
  /** Last own opening; null when never. */
  lastOpenedAt: string | null;
  /** Latest upload among the versions. */
  contentUpdatedAt: string;
  /** new: never opened; updated: a version was uploaded after the last own opening. */
  mark: 'new' | 'updated' | null;
}

export interface OpenedArtifact {
  id: string;
  title: string;
  titleEn: string;
  variant: VariantKey;
  variants: VariantKey[];
  contentType: string;
  contentUrl: string;
  ticketExpiresAt: string;
  /** Only for internal people (POST /api/manage/artifacts/{id}/open): their rights on the artifact. */
  access?: Access;
}

/** ok: nothing to report. note: worth a look. warning: the portal will probably not show the file as intended. */
export type FindingLevel = 'ok' | 'note' | 'warning';

/** One line of the inspection report; the text comes from i18n by the code (finding_<code>). */
export interface Finding {
  level: FindingLevel;
  code: string;
  detail?: string;
}

/** Report of the check at upload (api/src/domain/inspect.ts). It informs and blocks nothing. */
export interface Inspection {
  checkedAt: string;
  verdict: FindingLevel;
  findings: Finding[];
}

export interface ArtifactVariant {
  key: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  /** Missing on files uploaded before the check existed: not inspected. */
  inspection?: Inspection;
}

/** A version in the list: only the verdict of its inspection; null means not inspected. */
export type VariantSummary = Omit<ArtifactVariant, 'inspection'> & { verdict: FindingLevel | null };

export interface Artifact {
  id: string;
  title: string;
  description: string;
  titleEn: string;
  descriptionEn: string;
  variants: ArtifactVariant[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  archivedAt: string | null;
  ownerEmail: string;
  members: ArtifactMember[];
  deletedAt: string | null;
  deletedBy: string | null;
}

/** Ascending: read (view), share (view and share), edit (everything, always including share). */
export type MemberLevel = 'read' | 'share' | 'edit';

export const MEMBER_LEVELS: readonly MemberLevel[] = ['read', 'share', 'edit'];

export interface ArtifactMember {
  email: string;
  level: MemberLevel;
  addedAt: string;
  addedBy: string;
}

/** Rights of the signed-in person on one artifact (api/src/domain/access.ts). */
export interface Access {
  view: boolean;
  edit: boolean;
  delete: boolean;
  share: boolean;
  manageMembers: boolean;
  owner: boolean;
}

export type ListFilter = 'mine' | 'shared' | 'all';

export interface ArtifactSummary extends Omit<Artifact, 'variants'> {
  variants: VariantSummary[];
  /** The worst verdict among the inspected versions; null when none was inspected. */
  verdict: FindingLevel | null;
  activeGrants: number;
  views: number;
  access: Access;
}

export interface TrashItem extends Artifact {
  purgeAt: string;
}

export type GrantStatus = 'active' | 'expired' | 'revoked';

export interface GrantView {
  id: string;
  artifactId: string;
  email: string;
  expiresAt: string | null;
  createdAt: string;
  createdBy: string;
  revokedAt: string | null;
  revokedBy: string | null;
  status: GrantStatus;
  views: number;
  lastViewAt: string | null;
  lastInvitationAt: string | null;
}

export interface Grant {
  id: string;
  artifactId: string;
  email: string;
  expiresAt: string | null;
}

export interface ViewEvent {
  id: string;
  grantId: string;
  variant: VariantKey;
  email: string;
  at: string;
}

export interface ArtifactDetails {
  artifact: Artifact;
  access: Access;
  grants: GrantView[];
  views: ViewEvent[];
}

export interface ExternalAccess {
  artifactId: string;
  artifactTitle: string;
  archived: boolean;
  deleted: boolean;
  canShare: boolean;
  grantId: string;
  status: GrantStatus;
  expiresAt: string | null;
  grantedBy: string;
  grantedAt: string;
  views: number;
  lastViewAt: string | null;
  lastInvitationAt: string | null;
}

export interface ExternalPerson {
  email: string;
  activeCount: number;
  lastViewAt: string | null;
  access: ExternalAccess[];
}

export interface InternalActivity {
  artifactId: string;
  artifactTitle: string;
  archived: boolean;
  deleted: boolean;
  created: boolean;
  owner: boolean;
  memberLevel: MemberLevel | null;
  grantsGiven: number;
  activeGrantsGiven: number;
  invitationsSent: number;
}

export interface InternalPerson {
  email: string;
  artifactsCreated: number;
  activeGrantsGiven: number;
  invitationsSent: number;
  lastActivityAt: string | null;
  activities: InternalActivity[];
}

export interface Me {
  provider: string;
  email: string;
  roles: string[];
}

/** Same rule as the API: a role only counts with the SQUER-tenant sign-in. */
export function isAdmin(me: Me | null): boolean {
  return me?.provider === 'aad' && me.roles.includes('share_admin');
}

export function isInternal(me: Me | null): boolean {
  return me?.provider === 'aad' && (me.roles.includes('share_admin') || me.roles.includes('employee'));
}
