import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ContentTicket, Grant, Invitation, StoredFile, ViewEvent } from '../domain/types.js';

/** In-memory store for tests and local development (SHARE_STORE=memory). Never used in Azure. */
export class MemoryStore implements ShareStore {
  private readonly artifacts = new Map<string, Artifact>();
  private readonly grants = new Map<string, Grant>();
  private readonly views: ViewEvent[] = [];
  private readonly invitations: Invitation[] = [];
  private readonly tickets = new Map<string, ContentTicket>();
  private readonly files = new Map<string, StoredFile>();

  async getArtifact(id: string) { return this.artifacts.get(id); }
  async listArtifacts() { return [...this.artifacts.values()]; }
  async putArtifact(artifact: Artifact) { this.artifacts.set(artifact.id, { ...artifact }); }

  async getGrant(id: string) { return this.grants.get(id); }
  async listGrantsByArtifact(artifactId: string) {
    return [...this.grants.values()].filter((grant) => grant.artifactId === artifactId);
  }
  async listGrantsByEmail(email: string) {
    return [...this.grants.values()].filter((grant) => grant.email === email);
  }
  async putGrant(grant: Grant) { this.grants.set(grant.id, { ...grant }); }

  async addView(view: ViewEvent) { this.views.push({ ...view }); }
  async listViewsByArtifact(artifactId: string) { return this.views.filter((view) => view.artifactId === artifactId); }

  async addInvitation(invitation: Invitation) { this.invitations.push({ ...invitation }); }
  async listInvitationsByArtifact(artifactId: string) {
    return this.invitations.filter((item) => item.artifactId === artifactId);
  }

  async putTicket(ticket: ContentTicket) { this.tickets.set(ticket.token, { ...ticket }); }
  async getTicket(token: string) { return this.tickets.get(token); }

  async putFile(artifactId: string, file: StoredFile) { this.files.set(artifactId, file); }
  async getFile(artifactId: string) { return this.files.get(artifactId); }
}
