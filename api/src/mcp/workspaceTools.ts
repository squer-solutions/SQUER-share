import { z } from 'zod';
import { ShareError } from '../domain/errors.js';
import { MAX_DEFAULT_EXPIRY_DAYS } from '../domain/expiry.js';
import { normalizeEmail } from '../domain/grants.js';
import type { DefaultExpiry } from '../domain/types.js';
import { DEFAULT_INTERNAL_DOMAINS, isInternalAddress } from '../domain/workspaces.js';
import * as workspaces from '../services/workspaces.js';
import type { Tool, ToolDeps, ToolSpec } from './tools.js';

/**
 * Tools that manage workspaces (S-77): the workspace itself, its folders, its members and the place
 * of an artifact. Each one calls the same function of services/workspaces.ts as the administration
 * area, so the same rights apply: members with "edit" and admins manage, everybody else gets
 * "not found" (not a member) or "forbidden" (member without "edit"). Nothing here invites an
 * external person or sends mail, and members are SQUER addresses only (S-78).
 */
const workspaceId = z.uuid().describe('ID of the workspace, from list_workspaces or create_workspace');
const folderId = z.uuid().describe('ID of a folder of that workspace, from list_workspaces (folders[].id) or create_folder');
const name = z.string().trim().min(1).max(80);
const memberEmail = z.string().trim().min(3).max(254).describe('E-mail address of a SQUER colleague; external addresses are refused');
const level = z.enum(['read', 'share', 'edit']).describe('read: view; share: view and share internally and with externals; edit: everything, including managing the workspace');

const defaultExpiryInput = z.object({
  workspaceId,
  days: z.number().int().min(1).max(MAX_DEFAULT_EXPIRY_DAYS).optional().describe('New external grants in this workspace expire after this many days, e.g. 7, 30, 90'),
  unlimited: z.boolean().optional().describe('true: new external grants in this workspace have no expiry'),
  standard: z.boolean().optional().describe('true: remove the setting; the standard of 30 days applies again'),
}).refine((value) => [value.days !== undefined, value.unlimited === true, value.standard === true].filter(Boolean).length === 1,
  'give exactly one of days, unlimited=true or standard=true');

function defaultExpiryOf(input: z.output<typeof defaultExpiryInput>): DefaultExpiry {
  if (input.unlimited === true) return 'unlimited';
  return input.days ?? null;
}

/** Members come from the SQUER tenant only; an external address would never get a right, so it is refused outright. */
function internalEmail(deps: ToolDeps, value: string): string {
  const email = normalizeEmail(value);
  if (!isInternalAddress(email, deps.internalDomains ?? DEFAULT_INTERNAL_DOMAINS)) {
    throw new ShareError('invalid', 'only SQUER addresses can be members of a workspace; externals are invited to single artifacts (prepare_invitation)');
  }
  return email;
}

type Define = <S extends z.ZodType>(definition: Tool<S>) => ToolSpec;

export function workspaceTools(tool: Define): ToolSpec[] {
  return [
    tool({
      name: 'create_workspace',
      title: 'Create workspace',
      description: 'Creates a workspace: a shared space for SQUER colleagues with folders. The person becomes its first member with the level edit. Add colleagues with add_workspace_member afterwards.',
      input: z.object({ name: name.describe('Name of the workspace, 1 to 80 characters') }),
      readOnly: false,
      run: (deps, principal, input) => workspaces.createWorkspace(deps, principal, input.name),
    }),
    tool({
      name: 'rename_workspace',
      title: 'Rename workspace',
      description: 'Gives a workspace a new name. Needs the level edit in the workspace (or admin).',
      input: z.object({ workspaceId, name: name.describe('New name, 1 to 80 characters') }),
      readOnly: false,
      run: (deps, principal, input) => workspaces.renameWorkspace(deps, principal, input.workspaceId, input.name),
    }),
    tool({
      name: 'set_workspace_default_expiry',
      title: 'Set default access period of a workspace',
      description: 'Sets how long new external grants for artifacts in this workspace last by default: a number of days, unlimited, or the standard (30 days). It only preselects the period when somebody shares an artifact of this workspace in the portal; a single grant can still get another period, and existing grants are never changed. Needs the level edit in the workspace (or admin). The current value is defaultExpiry in list_workspaces (days, "unlimited", or null for the standard).',
      input: defaultExpiryInput,
      readOnly: false,
      run: (deps, principal, input) => workspaces.setWorkspaceDefaultExpiry(deps, principal, input.workspaceId, defaultExpiryOf(input)),
    }),
    tool({
      name: 'create_folder',
      title: 'Create folder',
      description: 'Creates a folder in a workspace, at the top level or below parentId (at most 5 levels deep). Needs the level edit in the workspace (or admin).',
      input: z.object({
        workspaceId,
        name: name.describe('Name of the folder, 1 to 80 characters'),
        parentId: z.uuid().optional().describe('ID of the folder above, from list_workspaces; without it the folder lies at the top level'),
      }),
      readOnly: false,
      run: (deps, principal, input) => workspaces.createFolder(deps, principal, input.workspaceId, { name: input.name, parentId: input.parentId ?? null }),
    }),
    tool({
      name: 'rename_folder',
      title: 'Rename folder',
      description: 'Gives a folder a new name; its place and content stay. Needs the level edit in the workspace (or admin).',
      input: z.object({ workspaceId, folderId, name: name.describe('New name, 1 to 80 characters') }),
      readOnly: false,
      run: (deps, principal, input) => workspaces.updateFolder(deps, principal, input.workspaceId, input.folderId, { name: input.name }),
    }),
    tool({
      name: 'delete_folder',
      title: 'Delete folder',
      description: 'Deletes a folder for good. Only an empty folder can be deleted: no subfolder and no artifact in it (artifacts in the trash do not count; they come back at the top level of the workspace when restored). Move or delete its content first. Needs the level edit in the workspace (or admin). Confirm with the person first, naming the folder.',
      input: z.object({ workspaceId, folderId }),
      readOnly: false,
      destructive: true,
      run: async (deps, principal, input) => {
        await workspaces.deleteFolder(deps, principal, input.workspaceId, input.folderId);
        return { deleted: true };
      },
    }),
    tool({
      name: 'move_artifact',
      title: 'Move artifact',
      description: 'Moves an artifact into a workspace (its top level or the folder folderId), between folders, or with workspaceId=null out of a workspace into the person\'s own private space. Needs the right to edit the artifact and the level edit in every workspace involved. Moving changes who can see it: in a workspace every member gets access by their level; moved out, the person becomes the owner and the other workspace members lose access. External grants and single members stay as they are. Confirm with the person first, naming the artifact and the target.',
      input: z.object({
        artifactId: z.uuid().describe('ID of the artifact, from list_artifacts or create_artifact'),
        workspaceId: z.uuid().nullable().describe('ID of the target workspace, from list_workspaces; null: the person\'s own private space'),
        folderId: z.uuid().optional().describe('ID of a folder of the target workspace; without it the top level'),
      }),
      readOnly: false,
      run: (deps, principal, input) =>
        workspaces.moveArtifact(deps, principal, input.artifactId, { workspaceId: input.workspaceId, folderId: input.folderId ?? null }),
    }),
    tool({
      name: 'add_workspace_member',
      title: 'Add workspace member',
      description: 'Adds a SQUER colleague to a workspace with a level; the level applies to every artifact in the workspace. Only SQUER addresses are accepted: externals can never be members and are not invited to a workspace (invite them to single artifacts, starting with prepare_invitation). No mail is sent; tell the colleague yourself. Needs the level edit in the workspace (or admin). For somebody who is a member already use change_workspace_member_level.',
      input: z.object({ workspaceId, email: memberEmail, level }),
      readOnly: false,
      run: (deps, principal, input) =>
        workspaces.setWorkspaceMember(deps, principal, input.workspaceId, { email: internalEmail(deps, input.email), level: input.level }, 'add'),
    }),
    tool({
      name: 'change_workspace_member_level',
      title: 'Change level of a workspace member',
      description: 'Changes the level (read, share, edit) of somebody who is a member of the workspace already. At least one member with edit must remain. Needs the level edit in the workspace (or admin).',
      input: z.object({ workspaceId, email: memberEmail, level }),
      readOnly: false,
      run: (deps, principal, input) =>
        workspaces.setWorkspaceMember(deps, principal, input.workspaceId, { email: input.email, level: input.level }, 'change'),
    }),
    tool({
      name: 'remove_workspace_member',
      title: 'Remove workspace member',
      description: 'Removes a member from a workspace: they lose access to every artifact in it at once, unless they are a single member of an artifact. At least one member with edit must remain. Needs the level edit in the workspace (or admin). Confirm with the person first, naming the member and the workspace.',
      input: z.object({ workspaceId, email: memberEmail }),
      readOnly: false,
      destructive: true,
      run: (deps, principal, input) => workspaces.removeWorkspaceMember(deps, principal, input.workspaceId, input.email),
    }),
  ];
}
