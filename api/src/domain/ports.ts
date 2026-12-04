import type { Artifact, ContentTicket, Grant, Invitation, StoredFile, ViewEvent } from './types.js';

/** Everything the services need from storage. Implemented by store/azureStore.ts and store/memoryStore.ts. */
export interface ShareStore {
  getArtifact(id: string): Promise<Artifact | undefined>;
  listArtifacts(): Promise<Artifact[]>;
  putArtifact(artifact: Artifact): Promise<void>;

  getGrant(id: string): Promise<Grant | undefined>;
  listGrantsByArtifact(artifactId: string): Promise<Grant[]>;
  listGrantsByEmail(email: string): Promise<Grant[]>;
  putGrant(grant: Grant): Promise<void>;

  addView(view: ViewEvent): Promise<void>;
  listViewsByArtifact(artifactId: string): Promise<ViewEvent[]>;

  addInvitation(invitation: Invitation): Promise<void>;
  listInvitationsByArtifact(artifactId: string): Promise<Invitation[]>;

  putTicket(ticket: ContentTicket): Promise<void>;
  getTicket(token: string): Promise<ContentTicket | undefined>;

  putFile(artifactId: string, file: StoredFile): Promise<void>;
  getFile(artifactId: string): Promise<StoredFile | undefined>;
}

export interface Clock {
  now(): Date;
}

export interface Ids {
  id(): string;
  /** At least 256 bits of randomness, URL-safe. */
  token(): string;
}
