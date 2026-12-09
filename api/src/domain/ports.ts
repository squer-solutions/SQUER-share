import type { ActivityEvent, ActivityPage, ActivityPageRequest, ActivityScope } from './activity.js';
import type { EarlierFile } from './fileHistory.js';
import type { PendingUpload } from './uploads.js';
import type { VariantKey } from './variants.js';
import type { Artifact, ContentTicket, Folder, Grant, Invitation, StoredFile, ViewEvent, Workspace } from './types.js';

/** Everything the services need from storage. Implemented by store/azureStore.ts and store/memoryStore.ts. */
export interface ShareStore {
  getArtifact(id: string): Promise<Artifact | undefined>;
  listArtifacts(): Promise<Artifact[]>;
  putArtifact(artifact: Artifact): Promise<void>;

  getWorkspace(id: string): Promise<Workspace | undefined>;
  listWorkspaces(): Promise<Workspace[]>;
  putWorkspace(workspace: Workspace): Promise<void>;
  /** Removes the record only; services/workspaces.ts makes sure it is empty before. */
  deleteWorkspace(id: string): Promise<void>;

  getFolder(id: string): Promise<Folder | undefined>;
  listFolders(workspaceId: string): Promise<Folder[]>;
  putFolder(folder: Folder): Promise<void>;
  deleteFolder(id: string): Promise<void>;

  getGrant(id: string): Promise<Grant | undefined>;
  listGrantsByArtifact(artifactId: string): Promise<Grant[]>;
  listGrantsByEmail(email: string): Promise<Grant[]>;
  putGrant(grant: Grant): Promise<void>;
  listAllGrants(): Promise<Grant[]>;
  /** Removes one grant for good; only when an admin deletes the external person (S-82). Idempotent. */
  deleteGrant(id: string): Promise<void>;

  addView(view: ViewEvent): Promise<void>;
  listViewsByArtifact(artifactId: string): Promise<ViewEvent[]>;
  listAllViews(): Promise<ViewEvent[]>;

  addInvitation(invitation: Invitation): Promise<void>;
  listInvitationsByArtifact(artifactId: string): Promise<Invitation[]>;
  listAllInvitations(): Promise<Invitation[]>;
  /** Removes the invitation records of one grant for good (S-82). Idempotent. */
  deleteInvitationsByGrant(artifactId: string, grantId: string): Promise<void>;

  /** Activity log (S-70), append-only: events are added and read, never changed. */
  addActivity(event: ActivityEvent): Promise<void>;
  /** One page of one log, newest first (domain/activity.ts, activityKey). */
  listActivity(scope: ActivityScope, page: ActivityPageRequest): Promise<ActivityPage>;
  /** Every event of one log; only when its artifact is deleted for good or its workspace is deleted. */
  deleteActivity(scope: ActivityScope): Promise<void>;

  putTicket(ticket: ContentTicket): Promise<void>;
  getTicket(token: string): Promise<ContentTicket | undefined>;
  /**
   * Marks an unused ticket as used at usedAt and returns the time of the first use that is stored
   * afterwards. Atomic: of several parallel calls exactly one sets the value, all others get that
   * same value back. Never overwrites an earlier first use. Undefined for an unknown ticket.
   */
  markTicketUsed(token: string, usedAt: string): Promise<string | undefined>;

  /**
   * Final deletion, only for artifacts whose time in the trash has passed (services/trash.ts).
   * Each removes every record of one artifact in its table and is idempotent.
   */
  deleteArtifact(id: string): Promise<void>;
  deleteGrantsByArtifact(artifactId: string): Promise<void>;
  deleteViewsByArtifact(artifactId: string): Promise<void>;
  deleteInvitationsByArtifact(artifactId: string): Promise<void>;
  deleteTicketsByArtifact(artifactId: string): Promise<void>;
  /** Every file of the artifact, with all earlier blob versions. */
  deleteFiles(artifactId: string): Promise<void>;

  /**
   * Earlier files of the variants (S-73, domain/fileHistory.ts). putEarlierFile stores the copy of the
   * file and then its record; deleteEarlierFile removes one record and its file for good and is
   * idempotent. deleteEarlierFilesByArtifact removes the records at the final deletion; the files go
   * with deleteFiles.
   */
  listEarlierFiles(artifactId: string): Promise<EarlierFile[]>;
  getEarlierFile(artifactId: string, id: string): Promise<EarlierFile | undefined>;
  getEarlierFileContent(artifactId: string, id: string): Promise<StoredFile | undefined>;
  putEarlierFile(entry: EarlierFile, file: StoredFile): Promise<void>;
  deleteEarlierFile(artifactId: string, id: string): Promise<void>;
  deleteEarlierFilesByArtifact(artifactId: string): Promise<void>;

  /**
   * Uploads through a signed link (S-84, domain/uploads.ts). putUpload creates the reservation;
   * markUploadReceived stores the file and then sets receivedAt, atomically like markTicketUsed: of
   * parallel calls exactly one sets it, the others get that value back. deleteUpload removes record
   * and file and is idempotent.
   */
  putUpload(upload: PendingUpload): Promise<void>;
  getUpload(id: string): Promise<PendingUpload | undefined>;
  listUploadsByEmail(email: string): Promise<PendingUpload[]>;
  markUploadReceived(id: string, receivedAt: string, file: StoredFile): Promise<string | undefined>;
  getUploadFile(id: string): Promise<StoredFile | undefined>;
  deleteUpload(id: string): Promise<void>;

  /** Overwrites the file of one variant; the services keep the earlier one as an earlier file before (S-73). */
  putFile(artifactId: string, variant: VariantKey, file: StoredFile): Promise<void>;
  getFile(artifactId: string, variant: VariantKey): Promise<StoredFile | undefined>;
}

/**
 * Accounts of the externals in the External ID tenant. Externals cannot sign up themselves (S-2);
 * an account is created when an internal person invites the address for the first time.
 */
export interface GuestDirectory {
  /** Makes sure an account with this e-mail address exists; idempotent. */
  ensureGuest(email: string): Promise<'existing' | 'created'>;
  /**
   * Deletes the account of an external person in the External ID tenant (S-82). An address without
   * an account counts as done ('absent'), so the call is idempotent. Never touches the SQUER tenant.
   */
  removeGuest(email: string): Promise<'removed' | 'absent'>;
}

export interface Clock {
  now(): Date;
}

export interface Ids {
  id(): string;
  /** At least 256 bits of randomness, URL-safe. */
  token(): string;
}
