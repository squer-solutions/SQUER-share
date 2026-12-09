import { pageOf, scopeOf, type ActivityEvent, type ActivityPageRequest, type ActivityScope } from '../domain/activity.js';
import type { EarlierFile } from '../domain/fileHistory.js';
import { membersFromRecords } from '../domain/members.js';
import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ContentTicket, Folder, Grant, Invitation, StoredFile, ViewEvent, Workspace } from '../domain/types.js';
import type { PendingUpload } from '../domain/uploads.js';
import type { VariantKey } from '../domain/variants.js';

/**
 * A copy as the Azure store reads it: members in the current format (domain/members.ts) and, for
 * records written before workspaces existed, no workspace and no folder.
 */
function read(artifact: Artifact): Artifact {
  const copy = structuredClone(artifact);
  const workspaceId = copy.workspaceId ?? null;
  return { ...copy, members: membersFromRecords(copy.members), workspaceId, folderId: workspaceId === null ? null : copy.folderId ?? null };
}

/** In-memory store for tests, local development (SHARE_STORE=memory) and the demo. Never used in Azure. */
export class MemoryStore implements ShareStore {
  private readonly artifacts = new Map<string, Artifact>();
  private readonly workspaces = new Map<string, Workspace>();
  private readonly folders = new Map<string, Folder>();
  private readonly grants = new Map<string, Grant>();
  private views: ViewEvent[] = [];
  private invitations: Invitation[] = [];
  private readonly tickets = new Map<string, ContentTicket>();
  private activity: ActivityEvent[] = [];
  private readonly files = new Map<string, StoredFile>();

  async getArtifact(id: string) { const found = this.artifacts.get(id); return found && read(found); }
  async listArtifacts() { return [...this.artifacts.values()].map(read); }
  async putArtifact(artifact: Artifact) { this.artifacts.set(artifact.id, read(artifact)); }

  async getWorkspace(id: string) { const found = this.workspaces.get(id); return found && structuredClone(found); }
  async listWorkspaces() { return [...this.workspaces.values()].map((item) => structuredClone(item)); }
  async putWorkspace(workspace: Workspace) { this.workspaces.set(workspace.id, structuredClone(workspace)); }
  async deleteWorkspace(id: string) { this.workspaces.delete(id); }

  async getFolder(id: string) { const found = this.folders.get(id); return found && { ...found }; }
  async listFolders(workspaceId: string) {
    return [...this.folders.values()].filter((folder) => folder.workspaceId === workspaceId).map((folder) => ({ ...folder }));
  }
  async putFolder(folder: Folder) { this.folders.set(folder.id, { ...folder }); }
  async deleteFolder(id: string) { this.folders.delete(id); }

  async getGrant(id: string) { return this.grants.get(id); }
  async listGrantsByArtifact(artifactId: string) {
    return [...this.grants.values()].filter((grant) => grant.artifactId === artifactId);
  }
  async listGrantsByEmail(email: string) {
    return [...this.grants.values()].filter((grant) => grant.email === email);
  }
  async listAllGrants() { return [...this.grants.values()]; }
  async putGrant(grant: Grant) { this.grants.set(grant.id, { ...grant }); }
  async deleteGrant(id: string) { this.grants.delete(id); }

  async addView(view: ViewEvent) { this.views.push({ ...view }); }
  async listViewsByArtifact(artifactId: string) { return this.views.filter((view) => view.artifactId === artifactId); }
  async listAllViews() { return [...this.views]; }

  async addInvitation(invitation: Invitation) { this.invitations.push({ ...invitation }); }
  async listInvitationsByArtifact(artifactId: string) {
    return this.invitations.filter((item) => item.artifactId === artifactId);
  }
  async listAllInvitations() { return [...this.invitations]; }
  async deleteInvitationsByGrant(artifactId: string, grantId: string) {
    this.invitations = this.invitations.filter((item) => item.artifactId !== artifactId || item.grantId !== grantId);
  }

  private inScope(event: ActivityEvent, scope: ActivityScope): boolean {
    const own = scopeOf(event);
    return own?.type === scope.type && own.id === scope.id;
  }
  async addActivity(event: ActivityEvent) { if (scopeOf(event)) this.activity.push(structuredClone(event)); }
  async listActivity(scope: ActivityScope, page: ActivityPageRequest) {
    return structuredClone(pageOf(this.activity.filter((event) => this.inScope(event, scope)), page));
  }
  async deleteActivity(scope: ActivityScope) { this.activity = this.activity.filter((event) => !this.inScope(event, scope)); }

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

  private readonly earlierFiles = new Map<string, EarlierFile>();

  async listEarlierFiles(artifactId: string) {
    return [...this.earlierFiles.values()].filter((entry) => entry.artifactId === artifactId).map((entry) => structuredClone(entry));
  }
  async getEarlierFile(artifactId: string, id: string) {
    const found = this.earlierFiles.get(id);
    return found?.artifactId === artifactId ? structuredClone(found) : undefined;
  }
  async getEarlierFileContent(artifactId: string, id: string) { return this.files.get(`${artifactId}/earlier/${id}`); }
  async putEarlierFile(entry: EarlierFile, file: StoredFile) {
    this.files.set(`${entry.artifactId}/earlier/${entry.id}`, file);
    this.earlierFiles.set(entry.id, structuredClone(entry));
  }
  async deleteEarlierFile(artifactId: string, id: string) {
    if (this.earlierFiles.get(id)?.artifactId === artifactId) this.earlierFiles.delete(id);
    this.files.delete(`${artifactId}/earlier/${id}`);
  }
  async deleteEarlierFilesByArtifact(artifactId: string) {
    for (const entry of [...this.earlierFiles.values()]) if (entry.artifactId === artifactId) this.earlierFiles.delete(entry.id);
  }

  private readonly uploads = new Map<string, PendingUpload>();

  async putUpload(upload: PendingUpload) { this.uploads.set(upload.id, { ...upload }); }
  async getUpload(id: string) { const found = this.uploads.get(id); return found && { ...found }; }
  async listUploadsByEmail(email: string) {
    return [...this.uploads.values()].filter((upload) => upload.email === email).map((upload) => ({ ...upload }));
  }
  /** The file first, then receivedAt; no await in between, so parallel calls cannot interleave. */
  async markUploadReceived(id: string, receivedAt: string, file: StoredFile) {
    const upload = this.uploads.get(id);
    if (!upload) return undefined;
    if (upload.receivedAt === null) this.files.set(`uploads/${id}`, file);
    upload.receivedAt ??= receivedAt;
    return upload.receivedAt;
  }
  async getUploadFile(id: string) { return this.files.get(`uploads/${id}`); }
  async deleteUpload(id: string) { this.uploads.delete(id); this.files.delete(`uploads/${id}`); }

  /** Number of stored files; tests check the final deletion with it. */
  fileCount(): number { return this.files.size; }

  async putFile(artifactId: string, variant: VariantKey, file: StoredFile) { this.files.set(`${artifactId}/${variant}`, file); }
  async getFile(artifactId: string, variant: VariantKey) { return this.files.get(`${artifactId}/${variant}`); }
}
