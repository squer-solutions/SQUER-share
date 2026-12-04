import { membersFromRecords } from '../domain/members.js';
import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ContentTicket, Grant, Invitation, StoredFile, ViewEvent } from '../domain/types.js';
import type { VariantKey } from '../domain/variants.js';

/** A copy with the members in the current format, as the Azure store reads them (domain/members.ts). */
function read(artifact: Artifact): Artifact {
  const copy = structuredClone(artifact);
  return { ...copy, members: membersFromRecords(copy.members) };
}

/** In-memory store for tests, local development (SHARE_STORE=memory) and the demo. Never used in Azure. */
export class MemoryStore implements ShareStore {
  private readonly artifacts = new Map<string, Artifact>();
  private readonly grants = new Map<string, Grant>();
  private views: ViewEvent[] = [];
  private invitations: Invitation[] = [];
  private readonly tickets = new Map<string, ContentTicket>();
  private readonly files = new Map<string, StoredFile>();

  async getArtifact(id: string) { const found = this.artifacts.get(id); return found && read(found); }
  async listArtifacts() { return [...this.artifacts.values()].map(read); }
  async putArtifact(artifact: Artifact) { this.artifacts.set(artifact.id, read(artifact)); }

  async getGrant(id: string) { return this.grants.get(id); }
  async listGrantsByArtifact(artifactId: string) {
    return [...this.grants.values()].filter((grant) => grant.artifactId === artifactId);
  }
  async listGrantsByEmail(email: string) {
    return [...this.grants.values()].filter((grant) => grant.email === email);
  }
  async listAllGrants() { return [...this.grants.values()]; }
  async putGrant(grant: Grant) { this.grants.set(grant.id, { ...grant }); }

  async addView(view: ViewEvent) { this.views.push({ ...view }); }
  async listViewsByArtifact(artifactId: string) { return this.views.filter((view) => view.artifactId === artifactId); }
  async listAllViews() { return [...this.views]; }

  async addInvitation(invitation: Invitation) { this.invitations.push({ ...invitation }); }
  async listInvitationsByArtifact(artifactId: string) {
    return this.invitations.filter((item) => item.artifactId === artifactId);
  }
  async listAllInvitations() { return [...this.invitations]; }

  async putTicket(ticket: ContentTicket) { this.tickets.set(ticket.token, { ...ticket }); }
  async getTicket(token: string) { const found = this.tickets.get(token); return found && { ...found }; }
  /** No await between reading and writing, so parallel calls cannot interleave. */
  async markTicketUsed(token: string, usedAt: string) {
    const ticket = this.tickets.get(token);
    if (!ticket) return undefined;
    ticket.firstUsedAt ??= usedAt;
    return ticket.firstUsedAt;
  }

  async deleteArtifact(id: string) { this.artifacts.delete(id); }
  async deleteGrantsByArtifact(artifactId: string) {
    for (const grant of [...this.grants.values()]) if (grant.artifactId === artifactId) this.grants.delete(grant.id);
  }
  async deleteViewsByArtifact(artifactId: string) { this.views = this.views.filter((view) => view.artifactId !== artifactId); }
  async deleteInvitationsByArtifact(artifactId: string) {
    this.invitations = this.invitations.filter((item) => item.artifactId !== artifactId);
  }
  async deleteTicketsByArtifact(artifactId: string) {
    for (const ticket of [...this.tickets.values()]) if (ticket.artifactId === artifactId) this.tickets.delete(ticket.token);
  }
  async deleteFiles(artifactId: string) {
    for (const key of [...this.files.keys()]) if (key.startsWith(`${artifactId}/`)) this.files.delete(key);
  }

  /** Number of stored files; tests check the final deletion with it. */
  fileCount(): number { return this.files.size; }

  async putFile(artifactId: string, variant: VariantKey, file: StoredFile) { this.files.set(`${artifactId}/${variant}`, file); }
  async getFile(artifactId: string, variant: VariantKey) { return this.files.get(`${artifactId}/${variant}`); }
}
