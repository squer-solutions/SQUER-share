import { odata, TableClient, type TableEntityResult } from '@azure/data-tables';
import { DefaultAzureCredential, type TokenCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import {
  activityKey, clampLimit, cleanDetail, isActivityKind, scopeOf,
  type ActivityEvent, type ActivityPage, type ActivityPageRequest, type ActivityScope,
} from '../domain/activity.js';
import type { EarlierFile } from '../domain/fileHistory.js';
import { parseDefaultExpiry, storedDefaultExpiry } from '../domain/expiry.js';
import { inspectionFromRecord } from '../domain/inspection.js';
import { membersFromRecords } from '../domain/members.js';
import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ArtifactMember, ArtifactVariant, ContentTicket, Folder, Grant, Invitation, StoredFile, ViewEvent, Workspace } from '../domain/types.js';
import type { PendingUpload } from '../domain/uploads.js';
import { parseVariant, type VariantKey } from '../domain/variants.js';

/**
 * Azure Table Storage for records and Blob Storage for files, both with the managed identity
 * (no account keys). Small volumes: grants and artifacts each live in one partition.
 * Table Storage cannot store null, so optional values are written as empty strings; the variants
 * of an artifact are one JSON column (at most four entries, each with its inspection report, whose
 * size domain/inspection.ts bounds far below the 32 000 characters a column holds). Workspaces and
 * folders live in the table of the artifacts, each in its own partition, so they need no table of
 * their own (S-40). The activity log (S-71) lives there too, one partition per artifact and per
 * workspace; its row keys sort newest first (domain/activity.ts), so a page is one range query.
 */

type Entity = Record<string, unknown>;

const TABLES = {
  artifacts: 'artifacts',
  grants: 'grants',
  views: 'views',
  invitations: 'invitations',
  tickets: 'tickets',
} as const;

const PARTITION = { artifacts: 'artifact', workspaces: 'workspace', folders: 'folder', grants: 'grant', tickets: 'ticket' } as const;
/** Earlier files (S-73) live in the table of the artifacts, one entity per file, like workspaces and folders. */
const EARLIER_PARTITION = 'earlierFile';
const earlierBlob = (artifactId: string, id: string) => `${artifactId}/earlier/${id}`;
export const FILES_CONTAINER = 'artifacts';
/** Reservations of uploads (S-84) live in the table of the tickets, their files under uploads/ in the files container. */
const UPLOAD_PARTITION = 'upload';
const uploadBlob = (id: string) => `uploads/${id}`;

function toUpload(entity: TableEntityResult<Entity>): PendingUpload | undefined {
  const variant = parseVariant(text(entity, 'variant'));
  if (!variant) return undefined;
  return {
    id: entity.rowKey ?? '',
    tokenHash: text(entity, 'tokenHash'),
    email: text(entity, 'email'),
    artifactId: text(entity, 'artifactId'),
    variant,
    fileName: text(entity, 'fileName'),
    contentType: text(entity, 'contentType'),
    sizeBytes: typeof entity.sizeBytes === 'number' ? entity.sizeBytes : 0,
    sha256: text(entity, 'sha256'),
    createdAt: text(entity, 'createdAt'),
    expiresAt: text(entity, 'expiresAt'),
    receivedAt: optional(entity, 'receivedAt'),
  };
}

function text(entity: Entity, key: string): string {
  const value = entity[key];
  return typeof value === 'string' ? value : '';
}

function optional(entity: Entity, key: string): string | null {
  const value = text(entity, key);
  return value === '' ? null : value;
}

function toVariant(value: unknown): ArtifactVariant | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const item = value as Record<string, unknown>;
  const key = parseVariant(typeof item.key === 'string' ? item.key : '');
  if (!key) return undefined;
  const variant: ArtifactVariant = {
    key,
    fileName: text(item, 'fileName'),
    contentType: text(item, 'contentType'),
    sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : 0,
    uploadedAt: text(item, 'uploadedAt'),
    uploadedBy: text(item, 'uploadedBy'),
  };
  // Records written before the check at upload existed carry no report: not inspected.
  const inspection = inspectionFromRecord(item.inspection);
  const restoredAt = text(item, 'restoredAt');
  const restored = restoredAt === '' ? variant : { ...variant, restoredAt, restoredBy: text(item, 'restoredBy') };
  return inspection ? { ...restored, inspection } : restored;
}

function storedInspection(json: string) {
  if (json === '') return undefined;
  try {
    const parsed: unknown = JSON.parse(json);
    return inspectionFromRecord(parsed);
  } catch {
    return undefined;
  }
}

function toEarlierFile(entity: TableEntityResult<Entity>): EarlierFile | undefined {
  const key = parseVariant(text(entity, 'variant'));
  if (!key) return undefined;
  const entry: EarlierFile = {
    id: entity.rowKey ?? '',
    artifactId: text(entity, 'artifactId'),
    key,
    fileName: text(entity, 'fileName'),
    contentType: text(entity, 'contentType'),
    sizeBytes: typeof entity.sizeBytes === 'number' ? entity.sizeBytes : 0,
    uploadedAt: text(entity, 'uploadedAt'),
    uploadedBy: text(entity, 'uploadedBy'),
    replacedAt: text(entity, 'replacedAt'),
    replacedBy: text(entity, 'replacedBy'),
  };
  const inspection = storedInspection(text(entity, 'inspectionJson'));
  return inspection ? { ...entry, inspection } : entry;
}

function toVariants(json: string): ArtifactVariant[] {
  if (json === '') return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(toVariant).filter((item): item is ArtifactVariant => item !== undefined);
  } catch {
    return [];
  }
}

function toMembers(json: string): ArtifactMember[] {
  if (json === '') return [];
  try {
    return membersFromRecords(JSON.parse(json));
  } catch {
    return [];
  }
}

/**
 * Records written before owners existed have no ownerEmail; their creator is the owner. Records
 * written before workspaces existed have no workspaceId: they lie in the owner's private space.
 */
function toArtifact(entity: TableEntityResult<Entity>): Artifact {
  const workspaceId = optional(entity, 'workspaceId');
  return {
    id: entity.rowKey ?? '',
    title: text(entity, 'title'),
    description: text(entity, 'description'),
    titleEn: text(entity, 'titleEn'),
    descriptionEn: text(entity, 'descriptionEn'),
    variants: toVariants(text(entity, 'variantsJson')),
    createdAt: text(entity, 'createdAt'),
    createdBy: text(entity, 'createdBy'),
    updatedAt: text(entity, 'updatedAt'),
    updatedBy: text(entity, 'updatedBy'),
    archivedAt: optional(entity, 'archivedAt'),
    ownerEmail: text(entity, 'ownerEmail') || text(entity, 'createdBy'),
    members: toMembers(text(entity, 'membersJson')),
    deletedAt: optional(entity, 'deletedAt'),
    deletedBy: optional(entity, 'deletedBy'),
    workspaceId,
    folderId: workspaceId === null ? null : optional(entity, 'folderId'),
  };
}

function toWorkspace(entity: TableEntityResult<Entity>): Workspace {
  return {
    id: entity.rowKey ?? '',
    name: text(entity, 'name'),
    members: toMembers(text(entity, 'membersJson')),
    defaultExpiry: parseDefaultExpiry(text(entity, 'defaultExpiry')),
    createdAt: text(entity, 'createdAt'),
    createdBy: text(entity, 'createdBy'),
    updatedAt: text(entity, 'updatedAt'),
    updatedBy: text(entity, 'updatedBy'),
  };
}

function toFolder(entity: TableEntityResult<Entity>): Folder {
  return {
    id: entity.rowKey ?? '',
    workspaceId: text(entity, 'workspaceId'),
    parentId: optional(entity, 'parentId'),
    name: text(entity, 'name'),
    createdAt: text(entity, 'createdAt'),
    createdBy: text(entity, 'createdBy'),
  };
}

function toGrant(entity: TableEntityResult<Entity>): Grant {
  return {
    id: entity.rowKey ?? '',
    artifactId: text(entity, 'artifactId'),
    email: text(entity, 'email'),
    expiresAt: optional(entity, 'expiresAt'),
    createdAt: text(entity, 'createdAt'),
    createdBy: text(entity, 'createdBy'),
    revokedAt: optional(entity, 'revokedAt'),
    revokedBy: optional(entity, 'revokedBy'),
  };
}

function toView(entity: TableEntityResult<Entity>): ViewEvent {
  return {
    id: entity.rowKey ?? '',
    artifactId: entity.partitionKey ?? '',
    grantId: text(entity, 'grantId'),
    variant: parseVariant(text(entity, 'variant')) ?? 'de-desktop',
    email: text(entity, 'email'),
    at: text(entity, 'at'),
  };
}

function toInvitation(entity: TableEntityResult<Entity>): Invitation {
  return {
    id: entity.rowKey ?? '',
    artifactId: entity.partitionKey ?? '',
    grantId: text(entity, 'grantId'),
    email: text(entity, 'email'),
    sentAt: text(entity, 'sentAt'),
    sentBy: text(entity, 'sentBy'),
  };
}

/** Partition of one activity log in the table of the artifacts; never collides with the fixed partitions. */
function activityPartition(scope: ActivityScope): string {
  return `activity-${scope.type}-${scope.id}`;
}

function toDetail(json: string): ActivityEvent['detail'] {
  try {
    return cleanDetail(JSON.parse(json));
  } catch {
    return {};
  }
}

/** Rows with a kind this version does not know (written by a newer one) are left out. */
function toActivity(entity: TableEntityResult<Entity>): ActivityEvent | undefined {
  const kind = text(entity, 'kind');
  if (!isActivityKind(kind)) return undefined;
  return {
    id: text(entity, 'eventId'),
    at: text(entity, 'at'),
    actor: text(entity, 'actor'),
    kind,
    artifactId: optional(entity, 'artifactId'),
    workspaceId: optional(entity, 'workspaceId'),
    detail: toDetail(text(entity, 'detailJson')),
  };
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 404;
}

function isPreconditionFailed(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 412;
}

async function collect<T>(iterator: AsyncIterable<TableEntityResult<Entity>>, map: (e: TableEntityResult<Entity>) => T) {
  const result: T[] = [];
  for await (const entity of iterator) result.push(map(entity));
  return result;
}

export class AzureStore implements ShareStore {
  private readonly tables: Record<keyof typeof TABLES, TableClient>;
  private readonly container: ContainerClient;

  constructor(accountName: string, credential: TokenCredential = new DefaultAzureCredential()) {
    const tableUrl = `https://${accountName}.table.core.windows.net`;
    const table = (name: string) => new TableClient(tableUrl, name, credential);
    this.tables = {
      artifacts: table(TABLES.artifacts),
      grants: table(TABLES.grants),
      views: table(TABLES.views),
      invitations: table(TABLES.invitations),
      tickets: table(TABLES.tickets),
    };
    const blobs = new BlobServiceClient(`https://${accountName}.blob.core.windows.net`, credential);
    this.container = blobs.getContainerClient(FILES_CONTAINER);
  }

  private async get(table: TableClient, partition: string, row: string) {
    try {
      return await table.getEntity<Entity>(partition, row);
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }

  async getArtifact(id: string) {
    const entity = await this.get(this.tables.artifacts, PARTITION.artifacts, id);
    return entity ? toArtifact(entity) : undefined;
  }

  async listArtifacts() {
    return collect(this.tables.artifacts.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.artifacts}` },
    }), toArtifact);
  }

  async putArtifact(artifact: Artifact) {
    const { id, archivedAt, variants, members, deletedAt, deletedBy, workspaceId, folderId, ...rest } = artifact;
    await this.tables.artifacts.upsertEntity({
      partitionKey: PARTITION.artifacts,
      rowKey: id,
      ...rest,
      variantsJson: JSON.stringify(variants),
      membersJson: JSON.stringify(members),
      archivedAt: archivedAt ?? '',
      deletedAt: deletedAt ?? '',
      deletedBy: deletedBy ?? '',
      workspaceId: workspaceId ?? '',
      folderId: folderId ?? '',
    }, 'Replace');
  }

  private remove(partition: string, id: string) {
    return this.removeFrom(this.tables.artifacts, partition, id);
  }

  /** Deletes one entity; one that is already gone counts as done. */
  private async removeFrom(table: TableClient, partition: string, id: string) {
    try {
      await table.deleteEntity(partition, id);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  async getWorkspace(id: string) {
    const entity = await this.get(this.tables.artifacts, PARTITION.workspaces, id);
    return entity ? toWorkspace(entity) : undefined;
  }

  async listWorkspaces() {
    return collect(this.tables.artifacts.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.workspaces}` },
    }), toWorkspace);
  }

  async putWorkspace(workspace: Workspace) {
    const { id, members, defaultExpiry, ...rest } = workspace;
    await this.tables.artifacts.upsertEntity({
      partitionKey: PARTITION.workspaces, rowKey: id, ...rest, membersJson: JSON.stringify(members),
      defaultExpiry: storedDefaultExpiry(defaultExpiry),
    }, 'Replace');
  }

  async deleteWorkspace(id: string) { await this.remove(PARTITION.workspaces, id); }

  async getFolder(id: string) {
    const entity = await this.get(this.tables.artifacts, PARTITION.folders, id);
    return entity ? toFolder(entity) : undefined;
  }

  async listFolders(workspaceId: string) {
    return collect(this.tables.artifacts.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.folders} and workspaceId eq ${workspaceId}` },
    }), toFolder);
  }

  async putFolder(folder: Folder) {
    const { id, parentId, ...rest } = folder;
    await this.tables.artifacts.upsertEntity({
      partitionKey: PARTITION.folders, rowKey: id, ...rest, parentId: parentId ?? '',
    }, 'Replace');
  }

  async deleteFolder(id: string) { await this.remove(PARTITION.folders, id); }

  async getGrant(id: string) {
    const entity = await this.get(this.tables.grants, PARTITION.grants, id);
    return entity ? toGrant(entity) : undefined;
  }

  async listGrantsByArtifact(artifactId: string) {
    return collect(this.tables.grants.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.grants} and artifactId eq ${artifactId}` },
    }), toGrant);
  }

  async listGrantsByEmail(email: string) {
    return collect(this.tables.grants.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.grants} and email eq ${email}` },
    }), toGrant);
  }

  async listAllGrants() {
    return collect(this.tables.grants.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${PARTITION.grants}` },
    }), toGrant);
  }

  async putGrant(grant: Grant) {
    await this.tables.grants.upsertEntity({
      partitionKey: PARTITION.grants,
      rowKey: grant.id,
      artifactId: grant.artifactId,
      email: grant.email,
      expiresAt: grant.expiresAt ?? '',
      createdAt: grant.createdAt,
      createdBy: grant.createdBy,
      revokedAt: grant.revokedAt ?? '',
      revokedBy: grant.revokedBy ?? '',
    }, 'Replace');
  }

  async deleteGrant(id: string) { await this.removeFrom(this.tables.grants, PARTITION.grants, id); }

  async addView(view: ViewEvent) {
    await this.tables.views.createEntity({
      partitionKey: view.artifactId, rowKey: view.id, grantId: view.grantId, variant: view.variant, email: view.email, at: view.at,
    });
  }

  async listAllViews() {
    return collect(this.tables.views.listEntities<Entity>(), toView);
  }

  async listViewsByArtifact(artifactId: string) {
    return collect(this.tables.views.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${artifactId}` },
    }), toView);
  }

  async addInvitation(invitation: Invitation) {
    await this.tables.invitations.createEntity({
      partitionKey: invitation.artifactId,
      rowKey: invitation.id,
      grantId: invitation.grantId,
      email: invitation.email,
      sentAt: invitation.sentAt,
      sentBy: invitation.sentBy,
    });
  }

  async listInvitationsByArtifact(artifactId: string) {
    return collect(this.tables.invitations.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${artifactId}` },
    }), toInvitation);
  }

  async listAllInvitations() {
    return collect(this.tables.invitations.listEntities<Entity>(), toInvitation);
  }

  async deleteInvitationsByGrant(artifactId: string, grantId: string) {
    await this.deleteAll(this.tables.invitations, odata`PartitionKey eq ${artifactId} and grantId eq ${grantId}`);
  }

  async addActivity(event: ActivityEvent) {
    const scope = scopeOf(event);
    if (!scope) return;
    await this.tables.artifacts.createEntity({
      partitionKey: activityPartition(scope),
      rowKey: activityKey(event),
      eventId: event.id,
      at: event.at,
      actor: event.actor,
      kind: event.kind,
      artifactId: event.artifactId ?? '',
      workspaceId: event.workspaceId ?? '',
      detailJson: JSON.stringify(cleanDetail(event.detail)),
    });
  }

  /** Reads limit + 1 rows after the continuation: the extra one only tells whether more exist. */
  async listActivity(scope: ActivityScope, page: ActivityPageRequest): Promise<ActivityPage> {
    const partition = activityPartition(scope);
    const limit = clampLimit(page.limit);
    const filter = page.after === undefined
      ? odata`PartitionKey eq ${partition}`
      : odata`PartitionKey eq ${partition} and RowKey gt ${page.after}`;
    const rows: { key: string; event: ActivityEvent }[] = [];
    const chunks = this.tables.artifacts.listEntities<Entity>({ queryOptions: { filter } }).byPage({ maxPageSize: limit + 1 });
    for await (const chunk of chunks) {
      for (const entity of chunk) {
        const event = toActivity(entity);
        if (event) rows.push({ key: entity.rowKey ?? '', event });
      }
      if (rows.length > limit) break;
    }
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return { items: items.map((row) => row.event), next: rows.length > limit && last ? last.key : null };
  }

  async deleteActivity(scope: ActivityScope) {
    await this.deleteAll(this.tables.artifacts, odata`PartitionKey eq ${activityPartition(scope)}`);
  }

  async putTicket(ticket: ContentTicket) {
    await this.tables.tickets.createEntity({
      partitionKey: PARTITION.tickets,
      rowKey: ticket.token,
      artifactId: ticket.artifactId,
      purpose: ticket.purpose,
      variant: ticket.variant,
      email: ticket.email,
      expiresAt: ticket.expiresAt,
      firstUsedAt: ticket.firstUsedAt ?? '',
      earlierFileId: ticket.earlierFileId ?? '',
    });
  }

  async getTicket(token: string): Promise<ContentTicket | undefined> {
    const entity = await this.get(this.tables.tickets, PARTITION.tickets, token);
    if (!entity) return undefined;
    const purpose = text(entity, 'purpose');
    const variant = parseVariant(text(entity, 'variant'));
    if ((purpose !== 'view' && purpose !== 'preview') || !variant) return undefined;
    const ticket: ContentTicket = {
      token,
      artifactId: text(entity, 'artifactId'),
      purpose,
      variant,
      email: text(entity, 'email'),
      expiresAt: text(entity, 'expiresAt'),
      firstUsedAt: optional(entity, 'firstUsedAt'),
    };
    const earlierFileId = text(entity, 'earlierFileId');
    return earlierFileId === '' ? ticket : { ...ticket, earlierFileId };
  }

  /**
   * Conditional merge with the ETag that was read: of parallel calls only one passes, the others get
   * 412 and read the value the winner wrote. Two rounds suffice, because firstUsedAt is written once.
   */
  async markTicketUsed(token: string, usedAt: string): Promise<string | undefined> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const entity = await this.get(this.tables.tickets, PARTITION.tickets, token);
      if (!entity) return undefined;
      const stored = text(entity, 'firstUsedAt');
      if (stored !== '') return stored;
      try {
        await this.tables.tickets.updateEntity(
          { partitionKey: PARTITION.tickets, rowKey: token, firstUsedAt: usedAt }, 'Merge', { etag: entity.etag },
        );
        return usedAt;
      } catch (error) {
        if (isNotFound(error)) return undefined;
        if (!isPreconditionFailed(error)) throw error;
      }
    }
    throw new Error('ticket could not be marked as used');
  }

  async putUpload(upload: PendingUpload) {
    const { id, receivedAt, ...rest } = upload;
    await this.tables.tickets.createEntity({ partitionKey: UPLOAD_PARTITION, rowKey: id, ...rest, receivedAt: receivedAt ?? '' });
  }

  async getUpload(id: string) {
    const entity = await this.get(this.tables.tickets, UPLOAD_PARTITION, id);
    return entity ? toUpload(entity) : undefined;
  }

  async listUploadsByEmail(email: string) {
    const found = await collect(this.tables.tickets.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${UPLOAD_PARTITION} and email eq ${email}` },
    }), toUpload);
    return found.filter((upload): upload is PendingUpload => upload !== undefined);
  }

  /**
   * The file first, then receivedAt by a conditional merge as in markTicketUsed. Parallel calls may
   * each write the file; the services accept a file only with the announced SHA-256, so they are equal.
   */
  async markUploadReceived(id: string, receivedAt: string, file: StoredFile): Promise<string | undefined> {
    const first = await this.get(this.tables.tickets, UPLOAD_PARTITION, id);
    if (!first) return undefined;
    const stored = text(first, 'receivedAt');
    if (stored !== '') return stored;
    await this.container.getBlockBlobClient(uploadBlob(id)).uploadData(file.body, {
      blobHTTPHeaders: { blobContentType: file.contentType },
    });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const entity = attempt === 0 ? first : await this.get(this.tables.tickets, UPLOAD_PARTITION, id);
      if (!entity) return undefined;
      const current = text(entity, 'receivedAt');
      if (current !== '') return current;
      try {
        await this.tables.tickets.updateEntity(
          { partitionKey: UPLOAD_PARTITION, rowKey: id, receivedAt }, 'Merge', { etag: entity.etag },
        );
        return receivedAt;
      } catch (error) {
        if (isNotFound(error)) return undefined;
        if (!isPreconditionFailed(error)) throw error;
      }
    }
    throw new Error('upload could not be marked as received');
  }

  async getUploadFile(id: string) { return this.download(uploadBlob(id)); }

  /** The record, then the blob and every blob version of it, as in deleteEarlierFile. */
  async deleteUpload(id: string) {
    await this.removeFrom(this.tables.tickets, UPLOAD_PARTITION, id);
    const name = uploadBlob(id);
    await this.container.getBlobClient(name).deleteIfExists();
    for await (const blob of this.container.listBlobsFlat({ prefix: name, includeVersions: true })) {
      if (blob.name !== name || !blob.versionId) continue;
      await this.container.getBlobClient(name).withVersion(blob.versionId).deleteIfExists();
    }
  }

  /** Deletes every entity of a query; deleting one that is already gone counts as done. */
  private async deleteAll(table: TableClient, filter: string) {
    for await (const entity of table.listEntities<Entity>({ queryOptions: { filter } })) {
      try {
        await table.deleteEntity(entity.partitionKey ?? '', entity.rowKey ?? '');
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
  }

  async deleteArtifact(id: string) { await this.remove(PARTITION.artifacts, id); }

  async deleteGrantsByArtifact(artifactId: string) {
    await this.deleteAll(this.tables.grants, odata`PartitionKey eq ${PARTITION.grants} and artifactId eq ${artifactId}`);
  }

  async deleteViewsByArtifact(artifactId: string) {
    await this.deleteAll(this.tables.views, odata`PartitionKey eq ${artifactId}`);
  }

  async deleteInvitationsByArtifact(artifactId: string) {
    await this.deleteAll(this.tables.invitations, odata`PartitionKey eq ${artifactId}`);
  }

  async deleteTicketsByArtifact(artifactId: string) {
    await this.deleteAll(this.tables.tickets, odata`PartitionKey eq ${PARTITION.tickets} and artifactId eq ${artifactId}`);
  }

  /**
   * Deletes the current blobs first (versioning turns each into a previous version), then every
   * version. Needs Storage Blob Data Owner (deleteBlobVersion), which id-share has (infra/main.bicep).
   * Soft delete of the account keeps deleted blobs another 30 days before they are gone.
   */
  async deleteFiles(artifactId: string) {
    const prefix = `${artifactId}/`;
    for await (const blob of this.container.listBlobsFlat({ prefix })) {
      await this.container.getBlobClient(blob.name).deleteIfExists();
    }
    for await (const blob of this.container.listBlobsFlat({ prefix, includeVersions: true })) {
      if (!blob.versionId) continue;
      await this.container.getBlobClient(blob.name).withVersion(blob.versionId).deleteIfExists();
    }
  }

  async listEarlierFiles(artifactId: string) {
    const found = await collect(this.tables.artifacts.listEntities<Entity>({
      queryOptions: { filter: odata`PartitionKey eq ${EARLIER_PARTITION} and artifactId eq ${artifactId}` },
    }), toEarlierFile);
    return found.filter((entry): entry is EarlierFile => entry !== undefined);
  }

  async getEarlierFile(artifactId: string, id: string) {
    const entity = await this.get(this.tables.artifacts, EARLIER_PARTITION, id);
    const entry = entity ? toEarlierFile(entity) : undefined;
    return entry?.artifactId === artifactId ? entry : undefined;
  }

  async getEarlierFileContent(artifactId: string, id: string) { return this.download(earlierBlob(artifactId, id)); }

  /** The file first: a record without its file could not be restored, a file without record goes with the artifact. */
  async putEarlierFile(entry: EarlierFile, file: StoredFile) {
    await this.container.getBlockBlobClient(earlierBlob(entry.artifactId, entry.id)).uploadData(file.body, {
      blobHTTPHeaders: { blobContentType: file.contentType },
    });
    const { id, key, inspection, ...rest } = entry;
    await this.tables.artifacts.upsertEntity({
      partitionKey: EARLIER_PARTITION, rowKey: id, ...rest, variant: key, inspectionJson: inspection ? JSON.stringify(inspection) : '',
    }, 'Replace');
  }

  /** The record, then the blob and every blob version of it, as in deleteFiles. */
  async deleteEarlierFile(artifactId: string, id: string) {
    if (await this.getEarlierFile(artifactId, id)) await this.remove(EARLIER_PARTITION, id);
    const name = earlierBlob(artifactId, id);
    await this.container.getBlobClient(name).deleteIfExists();
    for await (const blob of this.container.listBlobsFlat({ prefix: name, includeVersions: true })) {
      if (blob.name !== name || !blob.versionId) continue;
      await this.container.getBlobClient(name).withVersion(blob.versionId).deleteIfExists();
    }
  }

  async deleteEarlierFilesByArtifact(artifactId: string) {
    await this.deleteAll(this.tables.artifacts, odata`PartitionKey eq ${EARLIER_PARTITION} and artifactId eq ${artifactId}`);
  }

  async putFile(artifactId: string, variant: VariantKey, file: StoredFile) {
    // Blob versioning (infra/main.bicep) stays a safety net below the history of earlier files (S-73).
    await this.container.getBlockBlobClient(`${artifactId}/${variant}`).uploadData(file.body, {
      blobHTTPHeaders: { blobContentType: file.contentType },
    });
  }

  async getFile(artifactId: string, variant: VariantKey): Promise<StoredFile | undefined> {
    return this.download(`${artifactId}/${variant}`);
  }

  private async download(name: string): Promise<StoredFile | undefined> {
    const blob = this.container.getBlockBlobClient(name);
    try {
      const buffer = await blob.downloadToBuffer();
      const properties = await blob.getProperties();
      return { contentType: properties.contentType ?? 'application/octet-stream', body: new Uint8Array(buffer) };
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }
}
