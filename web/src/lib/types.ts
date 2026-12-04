/** Shapes of the API responses (api/src/services). */

export interface GuestArtifact {
  id: string;
  title: string;
  description: string;
  contentType: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface OpenedArtifact {
  id: string;
  title: string;
  contentType: string;
  contentUrl: string;
  ticketExpiresAt: string;
}

export interface Artifact {
  id: string;
  title: string;
  description: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  hasFile: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  archivedAt: string | null;
}

export interface ArtifactSummary extends Artifact {
  activeGrants: number;
  views: number;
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

export interface ViewEvent {
  id: string;
  grantId: string;
  email: string;
  at: string;
}

export interface ArtifactDetails {
  artifact: Artifact;
  grants: GrantView[];
  views: ViewEvent[];
}

export interface Me {
  provider: string;
  email: string;
  roles: string[];
}
