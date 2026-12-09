import { z } from 'zod';
import { activityQuery, createArtifact, updateArtifact, variant } from '../contracts/schemas.js';
import { ACTIVITY_PAGE_DEFAULT, ACTIVITY_PAGE_MAX } from '../domain/activity.js';
import { ShareError } from '../domain/errors.js';
import { DEFAULT_PAGE_SIZE, MAX_CURSOR_LENGTH, MAX_PAGE_SIZE } from '../domain/paging.js';
import { MAX_SEARCH_LENGTH } from '../domain/search.js';
import type { Principal } from '../domain/types.js';
import { uploadReport } from './findingTexts.js';
import { artifactActivity, workspaceActivity } from '../services/activity.js';
import * as admin from '../services/admin.js';
import * as fileHistory from '../services/fileHistory.js';
import * as trash from '../services/trash.js';
import * as workspaces from '../services/workspaces.js';
import { invitationTools } from './invitationTools.js';
import { uploadTools } from './uploadTools.js';
import { workspaceTools } from './workspaceTools.js';

/** Smaller than the portal's 25 MB: the file travels base64-encoded inside one JSON-RPC message. */
export const MCP_MAX_FILE_BYTES = 8 * 1024 * 1024;

export type ToolDeps = admin.AdminDeps & {
  portalOrigin: string;
  /** Mail domains of SQUER accounts: new workspace members (S-78), never invited as externals (S-83); without it only squer.io. */
  internalDomains?: readonly string[];
};

export interface Tool<S extends z.ZodType> {
  name: string;
  title: string;
  description: string;
  input: S;
  readOnly: boolean;
  /** Cannot be undone (revoking a grant); Claude asks the person before calling it. */
  destructive?: boolean;
  run(deps: ToolDeps, principal: Principal, input: z.output<S>): Promise<unknown>;
}

/** A tool as the protocol sees it: JSON schema for Claude, raw arguments validated on every call. */
export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  destructive: boolean;
  call(deps: ToolDeps, principal: Principal, args: unknown): Promise<unknown>;
}

export function inputSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  return rest;
}

function tool<S extends z.ZodType>(definition: Tool<S>): ToolSpec {
  return {
    name: definition.name,
    title: definition.title,
    description: definition.description,
    inputSchema: inputSchemaOf(definition.input),
    readOnly: definition.readOnly,
    destructive: definition.destructive ?? false,
    call: async (deps, principal, args) => {
      const parsed = definition.input.safeParse(args ?? {});
      if (!parsed.success) throw new ShareError('invalid', z.prettifyError(parsed.error));
      return definition.run(deps, principal, parsed.data);
    },
  };
}

const artifactId = z.uuid().describe('ID of the artifact, from list_artifacts or create_artifact');
const variantKey = variant.describe('Version: language (de, en) and view (desktop, mobile)');

const DAY_MS = 24 * 60 * 60 * 1000;
const grantId = z.uuid().describe('ID of the grant, from get_artifact (grants[].id)');

const expiryInput = z.object({
  artifactId,
  grantId,
  days: z.number().int().min(1).max(730).optional().describe('Access for this many days from now, e.g. 7, 30, 90'),
  expiresAt: z.iso.datetime({ offset: true }).optional().describe('Access until this moment, ISO 8601 with offset, e.g. 2027-01-31T23:59:59+01:00'),
  unlimited: z.boolean().optional().describe('true: access without expiry'),
}).refine((value) => [value.days !== undefined, value.expiresAt !== undefined, value.unlimited === true].filter(Boolean).length === 1,
  'give exactly one of days, expiresAt or unlimited=true');

function expiryOf(input: z.output<typeof expiryInput>, now: Date): string | null {
  if (input.unlimited === true) return null;
  if (input.days !== undefined) return new Date(now.getTime() + input.days * DAY_MS).toISOString();
  return input.expiresAt ?? null;
}

const uploadInput = z.object({
  artifactId,
  variant: variantKey,
  fileName: z.string().trim().min(1).max(120).describe('File name with extension, e.g. pitch.de-desktop.html; decides the type'),
  text: z.string().optional().describe('File content as text, for HTML and SVG'),
  base64: z.string().optional().describe('File content base64-encoded, for PDF and images'),
}).refine((value) => (value.text === undefined) !== (value.base64 === undefined), 'give exactly one of text or base64');

function fileBytes(input: z.output<typeof uploadInput>): Uint8Array {
  const bytes = input.text !== undefined
    ? new TextEncoder().encode(input.text)
    : new Uint8Array(Buffer.from(input.base64 ?? '', 'base64'));
  if (bytes.byteLength > MCP_MAX_FILE_BYTES) {
    throw new ShareError('too_large', 'file larger than 8 MB; upload it in the administration area instead');
  }
  return bytes;
}

/**
 * Tools for internal people in Claude. They act with the person's own account and the same
 * services as the administration area, so the same rights apply (domain/access.ts): employees
 * see and change only what they own, what was shared with them or what lies in their workspaces,
 * admins everything. Existing
 * grants can be changed and revoked here (S-23); new grants come with an invitation in three steps
 * (invitationTools.ts, S-83), whose mail the person sends from their own mailbox. "Delete" moves to the trash,
 * restorable for 30 days (S-21).
 */
export const TOOLS: readonly ToolSpec[] = [
  tool({
    name: 'list_artifacts',
    title: 'List artifacts',
    description: 'Lists the artifacts in SQUER Share the person may see with versions, place (workspaceId, folderId), rights, active grants and number of views. Without workspaceId the filter decides; with workspaceId it lists one level of that workspace (its top level, or the folder folderId). Artifacts in the trash are not listed. Optional: query searches by text, limit and cursor page through long lists (follow nextCursor until it is null).',
    input: z.object({
      includeDeactivated: z.boolean().default(false).describe('true: also artifacts that are deactivated (offline for recipients)'),
      filter: z.enum(['all', 'mine', 'shared']).default('all').describe('all: everything visible, also in workspaces; mine: the person\'s private space; shared: shared with the person one by one'),
      workspaceId: z.uuid().optional().describe('ID of a workspace, from list_workspaces'),
      folderId: z.uuid().optional().describe('ID of a folder of that workspace, from list_workspaces'),
      query: z.string().trim().max(MAX_SEARCH_LENGTH).optional().describe('Search text: every word must occur in the German or English title or description or in a file name; case and accents do not matter. With workspaceId it searches the whole workspace (with folderId that folder and everything below it); with filter all it searches everything visible, also inside workspaces. Each hit carries "place" (workspace and folder names; null: a private space)'),
      limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional().describe('Artifacts per page, at most 200. With query, limit or cursor the answer is { items, nextCursor, total } instead of a plain list'),
      cursor: z.string().min(1).max(MAX_CURSOR_LENGTH).optional().describe('nextCursor of the previous answer, with the same other parameters, to get the following page'),
    }),
    readOnly: true,
    run: async (deps, principal, input) => {
      const where = input.workspaceId ? { workspaceId: input.workspaceId, folderId: input.folderId ?? null } : input.filter;
      const paged = input.query !== undefined || input.limit !== undefined || input.cursor !== undefined;
      const page = await admin.listArtifactsPage(deps, principal, where, {
        q: input.query, cursor: input.cursor, includeArchived: input.includeDeactivated,
        // A search or a cursor without limit pages too, so Claude never gets a huge answer by accident.
        limit: paged ? input.limit ?? DEFAULT_PAGE_SIZE : undefined,
      });
      return paged ? page : page.items;
    },
  }),
  tool({
    name: 'list_workspaces',
    title: 'List workspaces',
    description: 'Lists the workspaces the person belongs to (admins: all) with their members, the person\'s own level (read: view; share: view and share; edit: everything) and their folders (id, parentId, name). defaultExpiry is the default access period of new external grants in the workspace: days, "unlimited", or null for the standard of 30 days. Everything in a workspace belongs to all its members.',
    input: z.object({}),
    readOnly: true,
    run: async (deps, principal) => (await workspaces.sidebar(deps, principal)).workspaces,
  }),
  tool({
    name: 'get_artifact',
    title: 'Show artifact',
    description: 'Shows one artifact: texts, versions, internal members with their level (read: view; share: view and share; edit: everything including share), the person\'s own rights, who outside it is shared with (status, expiry, views) and invitations.',
    input: z.object({ artifactId }),
    readOnly: true,
    run: (deps, principal, input) => admin.artifactDetails(deps, principal, input.artifactId),
  }),
  tool({
    name: 'create_artifact',
    title: 'Create artifact',
    description: 'Creates a new artifact with German title and description, optionally English ones. Without workspaceId it goes into the person\'s private space; with workspaceId (and optionally folderId, both from list_workspaces) into that workspace, which needs the level edit there. Upload its versions with upload_version afterwards.',
    input: createArtifact,
    readOnly: false,
    run: (deps, principal, input) => admin.createArtifact(deps, principal, input),
  }),
  tool({
    name: 'update_artifact',
    title: 'Change artifact',
    description: 'Changes title or description (German, English). deactivated=true takes it offline for every recipient at once without deleting it; deactivated=false puts it online again. To delete, use delete_artifact.',
    input: updateArtifact.omit({ archived: true }).extend({ artifactId, deactivated: z.boolean().optional() }),
    readOnly: false,
    run: (deps, principal, input) => {
      const { artifactId: id, deactivated, ...changes } = input;
      return admin.updateArtifact(deps, principal, id, deactivated === undefined ? changes : { ...changes, archived: deactivated });
    },
  }),
  tool({
    name: 'upload_version',
    title: 'Upload version',
    description: 'Uploads or replaces one version (de-desktop, de-mobile, en-desktop, en-mobile) of an artifact. Recipients see the new file at their next open. Allowed: HTML, PDF, PNG, JPG, SVG, WebP; at most 8 MB here. The whole file travels inside this call, so use it only for small files (up to about 50 KB); for larger ones use request_upload. The answer carries "report", the inspection of the file (verdict ok, note or warning, with findings): always tell the person its verdict and every finding. The report informs only; the file is stored in any case.',
    input: uploadInput,
    readOnly: false,
    run: async (deps, principal, input) => {
      const artifact = await admin.uploadFile(deps, principal, input.artifactId, input.variant, input.fileName, fileBytes(input));
      const inspection = artifact.variants.find((item) => item.key === input.variant)?.inspection;
      return { ...artifact, report: inspection ? uploadReport(inspection) : undefined };
    },
  }),
  tool({
    name: 'remove_version',
    title: 'Remove version',
    description: 'Takes one version out of the artifact. Its file is kept as an earlier file of that version (list_versions) and can be put back with restore_version, until the artifact is deleted for good.',
    input: z.object({ artifactId, variant: variantKey }),
    readOnly: false,
    run: (deps, principal, input) => admin.removeVariant(deps, principal, input.artifactId, input.variant),
  }),
  tool({
    name: 'list_versions',
    title: 'List earlier files',
    description: 'Lists the earlier files of an artifact: files that were replaced or removed, at most the last 10 per version (de-desktop, de-mobile, en-desktop, en-mobile), newest first. Each has an id, file name, size, who uploaded it when, when it was replaced and by whom, and the verdict of its inspection if it was inspected. Recipients never see these; they always get the current file. Needs the right to edit.',
    input: z.object({ artifactId, variant: variantKey.optional() }),
    readOnly: true,
    run: (deps, principal, input) => fileHistory.listEarlierFiles(deps, principal, input.artifactId, input.variant),
  }),
  tool({
    name: 'restore_version',
    title: 'Restore earlier file',
    description: 'Makes an earlier file (id from list_versions) the current file of its version again. Every recipient sees it at their next open. The file that was current until now moves to the earlier files, so this can be undone by restoring that one. Confirm with the person first: name the version, the file and its upload date.',
    input: z.object({ artifactId, earlierFileId: z.uuid().describe('ID of the earlier file, from list_versions') }),
    readOnly: false,
    run: (deps, principal, input) => fileHistory.restoreEarlierFile(deps, principal, input.artifactId, input.earlierFileId),
  }),
  tool({
    name: 'change_grant_expiry',
    title: 'Change access period',
    description: 'Changes how long one recipient can see an artifact: a number of days from now, a date, or unlimited. Takes effect at once. Revoked grants cannot be changed.',
    input: expiryInput,
    readOnly: false,
    run: (deps, principal, input) => admin.changeExpiry(deps, principal, input.artifactId, input.grantId, expiryOf(input, deps.clock.now())),
  }),
  tool({
    name: 'revoke_grant',
    title: 'Revoke access',
    description: 'Revokes one recipient\'s access to an artifact at once, also for a page they have open (next load). Final: to give access again, invite again. Confirm with the person first.',
    input: z.object({ artifactId, grantId }),
    readOnly: false,
    destructive: true,
    run: (deps, principal, input) => admin.revokeGrant(deps, principal, input.artifactId, input.grantId),
  }),
  tool({
    name: 'delete_artifact',
    title: 'Delete artifact',
    description: 'Moves an artifact to the trash: recipients lose access at once. It can be restored for 30 days (restore_artifact), then it is deleted for good with all files, grants and views. Confirm with the person first.',
    input: z.object({ artifactId }),
    readOnly: false,
    destructive: true,
    run: (deps, principal, input) => trash.moveToTrash(deps, principal, input.artifactId),
  }),
  tool({
    name: 'restore_artifact',
    title: 'Restore artifact',
    description: 'Takes an artifact out of the trash; existing grants apply again.',
    input: z.object({ artifactId }),
    readOnly: false,
    run: (deps, principal, input) => trash.restoreFromTrash(deps, principal, input.artifactId),
  }),
  tool({
    name: 'list_trash',
    title: 'List trash',
    description: 'Lists the artifacts in the trash the person may restore, with the date of final deletion (purgeAt).',
    input: z.object({}),
    readOnly: true,
    run: (deps, principal) => trash.listTrash(deps, principal),
  }),
  tool({
    name: 'preview_link',
    title: 'Preview link',
    description: 'Returns a link to the preview of one version in the portal, as recipients see it, for the person to check in the browser. The person signs in with their SQUER account.',
    input: z.object({ artifactId, variant: variantKey }),
    readOnly: true,
    run: async (deps, principal, input) => ({
      url: await admin.previewPageUrl(deps, principal, input.artifactId, input.variant),
    }),
  }),
  tool({
    name: 'list_activity',
    title: 'List activity',
    description: 'Lists who did what, newest first. With artifactId: the history of one artifact (created, texts changed, versions uploaded, replaced, removed or restored from an earlier file, deactivated, moved, deleted, restored, internal members, grants to recipients, invitations). With workspaceId: the history of the workspace itself (name, default expiry, members, folders). Each entry has at, actor (address of the person), kind and detail (e.g. email of the person concerned, from/to for old and new value). Views by recipients are not here; they are in get_artifact. "next" is not null when older entries exist: pass it as after.',
    input: z.object({
      artifactId: artifactId.optional(),
      workspaceId: z.uuid().optional().describe('ID of a workspace, from list_workspaces'),
      limit: z.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT).describe('Entries per call, at most 200'),
      after: activityQuery.shape.after.describe('"next" of the call before, for older entries'),
    }).refine((value) => (value.artifactId === undefined) !== (value.workspaceId === undefined), 'give exactly one of artifactId or workspaceId'),
    readOnly: true,
    run: (deps, principal, input) => {
      const page = { limit: input.limit, after: input.after };
      if (input.artifactId !== undefined) return artifactActivity(deps, principal, input.artifactId, page);
      return workspaceActivity(deps, principal, input.workspaceId ?? '', page);
    },
  }),
  // Workspaces, folders, members and moving (S-77), in workspaceTools.ts.
  ...workspaceTools(tool),
  // Inviting an external person in three steps (S-83), in invitationTools.ts.
  ...invitationTools(tool),
  // Large files through a signed link (S-84), in uploadTools.ts.
  ...uploadTools(tool),
];
