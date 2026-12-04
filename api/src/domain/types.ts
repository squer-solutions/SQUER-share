/** Data of SQUER Share. All timestamps are ISO 8601 strings in UTC. */

export type Role = 'share_admin' | 'guest';

/** Identity provider names as configured in web/staticwebapp.config.json. */
export type Provider = 'aad' | 'externalid';

export interface Principal {
  id: string;
  provider: Provider;
  /** Lower-case e-mail address; for guests verified by the one-time code of Entra External ID. */
  email: string;
  roles: Role[];
}

export interface Artifact {
  id: string;
  title: string;
  description: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** False until the first file is uploaded. Guests never see an artifact without a file. */
  hasFile: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  archivedAt: string | null;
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

/** Short-lived ticket that lets the content host deliver exactly one file to exactly one viewer. */
export interface ContentTicket {
  token: string;
  artifactId: string;
  /** view: a guest with a grant; preview: an admin before or while sharing. */
  purpose: 'view' | 'preview';
  email: string;
  expiresAt: string;
}

export interface StoredFile {
  contentType: string;
  body: Uint8Array;
}
