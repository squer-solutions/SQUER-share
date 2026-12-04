import { odata, TableClient, type TableEntityResult } from '@azure/data-tables';
import { DefaultAzureCredential, type TokenCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import type { ShareStore } from '../domain/ports.js';
import type { Artifact, ContentTicket, Grant, Invitation, StoredFile, ViewEvent } from '../domain/types.js';

/**
 * Azure Table Storage for records and Blob Storage for files, both with the managed identity
 * (no account keys). Small volumes: grants and artifacts each live in one partition.
 * Table Storage cannot store null, so optional values are written as empty strings.
 */

type Entity = Record<string, unknown>;

const TABLES = {
  artifacts: 'artifacts',
  grants: 'grants',
  views: 'views',
  invitations: 'invitations',
  tickets: 'tickets',
} as const;

const PARTITION = { artifacts: 'artifact', grants: 'grant', tickets: 'ticket' } as const;
export const FILES_CONTAINER = 'artifacts';

function text(entity: Entity, key: string): string {
  const value = entity[key];
  return typeof value === 'string' ? value : '';
}

function optional(entity: Entity, key: string): string | null {
  const value = text(entity, key);
  return value === '' ? null : value;
}

function toArtifact(entity: TableEntityResult<Entity>): Artifact {
  return {
    id: entity.rowKey ?? '',
    title: text(entity, 'title'),
    description: text(entity, 'description'),
    fileName: text(entity, 'fileName'),
    contentType: text(entity, 'contentType'),
    sizeBytes: typeof entity.sizeBytes === 'number' ? entity.sizeBytes : 0,
    hasFile: entity.hasFile === true,
    createdAt: text(entity, 'createdAt'),
    createdBy: text(entity, 'createdBy'),
    updatedAt: text(entity, 'updatedAt'),
    updatedBy: text(entity, 'updatedBy'),
    archivedAt: optional(entity, 'archivedAt'),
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

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 404;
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
    const { id, archivedAt, ...rest } = artifact;
    await this.tables.artifacts.upsertEntity(
      { partitionKey: PARTITION.artifacts, rowKey: id, ...rest, archivedAt: archivedAt ?? '' }, 'Replace');
  }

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

  async addView(view: ViewEvent) {
    await this.tables.views.createEntity({
      partitionKey: view.artifactId, rowKey: view.id, grantId: view.grantId, email: view.email, at: view.at,
    });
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

  async putTicket(ticket: ContentTicket) {
    await this.tables.tickets.createEntity({
      partitionKey: PARTITION.tickets,
      rowKey: ticket.token,
      artifactId: ticket.artifactId,
      purpose: ticket.purpose,
      email: ticket.email,
      expiresAt: ticket.expiresAt,
    });
  }

  async getTicket(token: string): Promise<ContentTicket | undefined> {
    const entity = await this.get(this.tables.tickets, PARTITION.tickets, token);
    if (!entity) return undefined;
    const purpose = text(entity, 'purpose');
    if (purpose !== 'view' && purpose !== 'preview') return undefined;
    return {
      token,
      artifactId: text(entity, 'artifactId'),
      purpose,
      email: text(entity, 'email'),
      expiresAt: text(entity, 'expiresAt'),
    };
  }

  async putFile(artifactId: string, file: StoredFile) {
    // Blob versioning (infra/main.bicep) keeps every earlier upload retrievable.
    await this.container.getBlockBlobClient(`${artifactId}/current`).uploadData(file.body, {
      blobHTTPHeaders: { blobContentType: file.contentType },
    });
  }

  async getFile(artifactId: string): Promise<StoredFile | undefined> {
    const blob = this.container.getBlockBlobClient(`${artifactId}/current`);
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
