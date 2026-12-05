/** Data of SQUER Share. All timestamps are ISO 8601 strings in UTC. */
import type { VariantKey } from './variants.js';

/**
 * share_admin: SQUER account with the app role Share.Admin, sees and changes everything.
 * employee: every account of the SQUER tenant; sees only what it owns or what was shared with it.
 * guest: external, signed in through External ID; sees only what is granted to its address.
 */
export type Role = 'share_admin' | 'employee' | 'guest';

/** Identity provider names as configured in web/staticwebapp.config.json. */
export type Provider = 'aad' | 'externalid';

export interface Principal {
  id: string;
  provider: Provider;
  /** Lower-case e-mail address; for guests verified by the one-time code of Entra External ID. */
  email: string;
  roles: Role[];
}

/** ok: nothing to report. note: worth a look. warning: the portal will probably not show the file as intended. */
export type FindingLevel = 'ok' | 'note' | 'warning';

/** One line of the inspection report. The code is stable; the texts live in the web app (i18n). */
export interface Finding {
  level: FindingLevel;
  code: string;
  /** Short context such as host names or a URL; never the content of the file. */
  detail?: string;
}

/**
 * Report of the check at upload (domain/inspect.ts). It informs and blocks nothing; the protection
 * is the sandbox of the content host.
 */
export interface Inspection {
  checkedAt: string;
  /** The worst level among the findings. */
  verdict: FindingLevel;
  findings: Finding[];
}

/** One uploaded file of an artifact, for one language and one device. */
export interface ArtifactVariant {
  key: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  /** Missing on files uploaded before the check existed: not inspected. */
  inspection?: Inspection;
  /** Set when this file came back from the history (domain/fileHistory.ts); uploadedAt stays its upload. */
  restoredAt?: string;
  restoredBy?: string;
}

/**
 * Three levels, ascending. read: view details and preview. share: also share internally (at most
 * with the own level) and with externals. edit: everything, change texts and files, move to the
 * trash, and always share.
 */
export type MemberLevel = 'read' | 'share' | 'edit';

/** An internal person an artifact is shared with inside SQUER. */
export interface ArtifactMember {
  /** Lower-case address; access arises only for a SQUER-tenant sign-in with exactly this address. */
  email: string;
  level: MemberLevel;
  addedAt: string;
  addedBy: string;
}

export interface Artifact {
  id: string;
  /** German title and description; shown when no English text exists. */
  title: string;
  description: string;
  /** Optional English title and description; empty means the German text is used. */
  titleEn: string;
  descriptionEn: string;
  /** Guests never see an artifact without a variant. */
  variants: ArtifactVariant[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  /** Offline for externals, without deadline; reversible. */
  archivedAt: string | null;
  /** Owner; has every right. Records written before owners existed read createdBy (store migration). */
  ownerEmail: string;
  members: ArtifactMember[];
  /** In the trash: gone for externals at once, deleted for good 30 days later (domain/trash.ts). */
  deletedAt: string | null;
  deletedBy: string | null;
  /**
   * Where the artifact lies. Null: in the private space ("Meine Ablage") of ownerEmail. Otherwise in
   * this workspace; then rights come from the level in the workspace and ownerEmail only says who
   * brought it in (domain/access.ts). Records written before workspaces existed read null.
   */
  workspaceId: string | null;
  /** Folder inside the workspace; null is its top level. Always null outside a workspace. */
  folderId: string | null;
}

/**
 * A shared space for internal people only (S-40). Everything in it belongs to all members: the
 * level in the workspace is the level on every artifact in it. At least one member has "edit".
 */
export interface Workspace {
  id: string;
  name: string;
  members: ArtifactMember[];
  /** Preselected expiry of new external grants for artifacts in this workspace (S-76). */
  defaultExpiry: DefaultExpiry;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

/**
 * Default expiry of external grants: a number of days from the moment of sharing, "unlimited"
 * (no expiry), or null for "not set", which means the global standard (domain/expiry.ts).
 */
export type DefaultExpiry = number | 'unlimited' | null;

/** A folder of a workspace; parentId null is the top level. */
export interface Folder {
  id: string;
  workspaceId: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  createdBy: string;
}

export interface Grant {
  id: string;
  artifactId: string;
  email: string;
  /** Null means unlimited until revoked. */
  expiresAt: string | null;
  createdAt: string;
  createdBy: string;
  revokedAt: string | null;
  revokedBy: string | null;
}

export interface ViewEvent {
  id: string;
  artifactId: string;
  grantId: string;
  variant: VariantKey;
  email: string;
  at: string;
}

export interface Invitation {
  id: string;
  artifactId: string;
  grantId: string;
  email: string;
  sentAt: string;
  sentBy: string;
}

/**
 * Short-lived ticket that lets the content host deliver exactly one file to exactly one viewer,
 * once: it must be redeemed before expiresAt and is used up shortly after its first delivery
 * (domain/content.ts, ticketState).
 */
export interface ContentTicket {
  token: string;
  artifactId: string;
  /** view: a guest with a grant; preview: an admin before or while sharing. */
  purpose: 'view' | 'preview';
  variant: VariantKey;
  email: string;
  /** Until when the first delivery must happen. */
  expiresAt: string;
  /** Time of the first delivery; null while unused. */
  firstUsedAt: string | null;
  /**
   * Set on a preview ticket for an earlier file (domain/fileHistory.ts): the content host delivers
   * that file instead of the current one. Never set on a ticket for a guest.
   */
  earlierFileId?: string;
}

export interface StoredFile {
  contentType: string;
  body: Uint8Array;
}
