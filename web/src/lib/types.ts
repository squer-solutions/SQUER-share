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

export interface ArtifactVariant {
  key: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
}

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
  createdAt: string;
  createdBy: string;
}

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
  workspace: { id: string; name: string; memberCount: number; memberEmails: string[] } | null;
  folders: { id: string; name: string }[];
}

export type ListFilter = 'mine' | 'shared' | 'all';

export interface ArtifactSummary extends Artifact {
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
