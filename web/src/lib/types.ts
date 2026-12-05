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
  /** Set when this file came back from the earlier files (S-73). */
  restoredAt?: string;
  restoredBy?: string;
}

/** A file that was the current one of a version before (api/src/domain/fileHistory.ts). */
export interface EarlierFile {
  id: string;
  artifactId: string;
  key: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  inspection?: Inspection;
  replacedAt: string;
  replacedBy: string;
}

/** One-time ticket for an earlier file, for the frame only. */
export interface EarlierFilePreview {
  contentUrl: string;
  contentType: string;
  variant: VariantKey;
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
  /** Null: in the private space of ownerEmail. Otherwise in this workspace, optionally in a folder. */
  workspaceId: string | null;
  folderId: string | null;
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
  /** The level the rights come from; owner and admins have "edit". */
  level: MemberLevel | null;
}

/** A shared space for internal people; the level of a member there is the level on everything in it. */
export interface Workspace {
  id: string;
  name: string;
  members: ArtifactMember[];
  /** Preselected expiry of new external grants for artifacts in this workspace. */
  defaultExpiry: DefaultExpiry;
  createdAt: string;
  createdBy: string;
}

/** Default expiry of external grants: days from the moment of sharing, "unlimited", or null for the standard (30 days). */
export type DefaultExpiry = number | 'unlimited' | null;

export interface Folder {
  id: string;
  workspaceId: string;
  parentId: string | null;
  name: string;
}

export interface FolderView extends Folder {
  /** Artifacts outside the trash directly in this folder. */
  artifacts: number;
}

export interface WorkspaceView extends Workspace {
  /** Own level; admins have "edit". */
  level: MemberLevel;
  folders: FolderView[];
  artifacts: number;
}

/** GET /api/manage/workspaces: everything the sidebar needs. */
export interface Sidebar {
  workspaces: WorkspaceView[];
  counts: { mine: number; shared: number; all: number; trash: number };
}

/** Where an artifact lies; workspace null is a private space. */
export interface ArtifactPlace {
  workspace: { id: string; name: string; memberCount: number; memberEmails: string[]; defaultExpiry: DefaultExpiry } | null;
  folders: { id: string; name: string }[];
}

export type ListFilter = 'mine' | 'shared' | 'all';

export interface ArtifactSummary extends Omit<Artifact, 'variants'> {
  variants: VariantSummary[];
  /** The worst verdict among the inspected versions; null when none was inspected. */
  verdict: FindingLevel | null;
  activeGrants: number;
  /** Every grant ever given; zero means never shared with externals. */
  grants: number;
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
  place: ArtifactPlace;
  grants: GrantView[];
  views: ViewEvent[];
}

/** Status of a person in the user list (api/src/domain/people.ts). */
export type PersonStatus = 'active' | 'expiring' | 'expired' | 'revoked';

interface ArtifactRef {
  artifactId: string;
  artifactTitle: string;
  artifactTitleEn: string;
  archived: boolean;
  deleted: boolean;
  ownerEmail: string;
  /** The signed-in person may share this artifact: change and revoke grants, add members. */
  canShare: boolean;
  /** Null: in a private space. */
  place: RefPlace | null;
}

/** Where an artifact lies: the workspace and the folders from the top level down. */
export interface RefPlace {
  workspaceId: string;
  workspaceName: string;
  folders: string[];
}

export interface ExternalAccess extends ArtifactRef {
  grantId: string;
  status: GrantStatus;
  expiresAt: string | null;
  expiresSoon: boolean;
  grantedBy: string;
  grantedAt: string;
  views: number;
  lastViewAt: string | null;
  lastInvitationAt: string | null;
}

export interface InternalAccess extends ArtifactRef {
  role: 'owner' | MemberLevel;
  addedBy: string | null;
  addedAt: string | null;
  /** The signed-in person may change the level of this member and remove them. Never for access through a workspace. */
  canManage: boolean;
  /** Set when the access comes from the membership in the artifact's workspace; the role is the level there. */
  viaWorkspace: { id: string; name: string } | null;
}

export type UserKind = 'external' | 'internal';

/** One row of the page "Benutzer" (api/src/services/overview.ts). */
export interface UserPerson {
  kind: UserKind;
  email: string;
  artifactCount: number;
  sharedBy: string[];
  lastViewAt: string | null;
  status: PersonStatus;
  expiresSoonAt: string | null;
  /** An internal entry whose address is no SQUER address (S-84): no access, to be removed. */
  notInternal: boolean;
  grants: ExternalAccess[];
  memberships: InternalAccess[];
}

/** Answer of an action on all artifacts of one person (api/src/services/people.ts). */
export interface BulkResult {
  changed: number;
  skipped: number;
}

/** Answer of "Person löschen" (api/src/services/personDelete.ts). */
export interface PersonDeleted {
  removedGrants: number;
  artifacts: number;
  /** "failed": the grants are gone, but the account could not be deleted; the call can be repeated. */
  account: 'removed' | 'absent' | 'failed';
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

/** One entry of the activity log (api/src/domain/activity.ts). kind is open: a newer API may know more. */
export interface ActivityEvent {
  id: string;
  at: string;
  actor: string;
  kind: string;
  artifactId: string | null;
  workspaceId: string | null;
  detail: { email?: string; from?: string; to?: string; variant?: string; fileName?: string; name?: string; fields?: string[] };
}

/** GET /api/manage/artifacts/{id}/activity and …/workspaces/{id}/activity: newest first. */
export interface ActivityPage {
  items: ActivityEvent[];
  /** Pass as "after" for older entries; null when there are none. */
  next: string | null;
}

/** Where a listed artifact lies: the workspace and the folder names from the top level down (api/src/services/admin.ts). */
export interface ListedPlace {
  workspaceId: string;
  workspaceName: string;
  folders: string[];
}

/** A row of the artifact list or of a search result; place is null in a private space. */
export interface ArtifactHit extends ArtifactSummary {
  place: ListedPlace | null;
}

/** One page of a list the API searches, sorts and cuts (S-80). */
export interface Page<T> {
  items: T[];
  /** Null after the last page. */
  nextCursor: string | null;
  /** Rows that match in the whole list, not only on this page. */
  total: number;
}

export type ArtifactSort = 'updated' | 'title';

export interface UsersPage extends Page<UserPerson> {
  /** People that match search text and status, by kind. */
  counts: Record<'all' | 'external' | 'internal', number>;
}
