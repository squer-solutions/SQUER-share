import { z } from 'zod';
import { variant } from '../contracts/schemas.js';
import { MAX_FILE_BYTES } from '../domain/content.js';
import * as uploads from '../services/uploads.js';
import { uploadReport } from './findingTexts.js';
import type { Tool, ToolSpec } from './tools.js';

/**
 * Upload through a signed link (S-84): request_upload, one HTTP PUT by Claude's own shell, then
 * complete_upload. For files that are too large to pass through the model as text or base64.
 */
type Define = <S extends z.ZodType>(definition: Tool<S>) => ToolSpec;

const uploadId = z.uuid().describe('ID of the upload, from request_upload');

function curlOf(issued: uploads.IssuedUpload, localPath: string): string {
  const headers = Object.entries(issued.headers).map(([name, value]) => `-H '${name}: ${value}'`).join(' ');
  return `curl --fail-with-body -sS -X PUT ${headers} --data-binary @'${localPath.replace(/'/g, `'\\''`)}' '${issued.uploadUrl}'`;
}

export function uploadTools(tool: Define): ToolSpec[] {
  return [
    tool({
      name: 'request_upload',
      title: 'Request upload link',
      description: `Step 1 of uploading a file that is too large to pass inline (more than about 50 KB, up to ${MAX_FILE_BYTES / 1024 / 1024} MB): reserves an upload for one version of an artifact and returns a link that accepts exactly this one file for 10 minutes. Needs the right to edit. Give the exact size in bytes and the SHA-256 of the file (e.g. from sha256sum). Then run the returned curl command in your shell (replace nothing but the path if needed); the file goes straight to SQUER Share and never through the conversation. Never show the token or the curl command to the person and never put it in a file. Then call complete_upload. If your shell cannot reach the host (proxy 403), call cancel_upload and use upload_version for small files, or tell the person that the host of SQUER Share must be on the allowed domains of the organization.`,
      input: z.object({
        artifactId: z.uuid().describe('ID of the artifact, from list_artifacts or create_artifact'),
        variant: variant.describe('Version: language (de, en) and view (desktop, mobile)'),
        fileName: z.string().trim().min(1).max(120).describe('File name with extension, e.g. pitch.de-desktop.html; decides the type'),
        sizeBytes: z.number().int().min(1).max(MAX_FILE_BYTES).describe('Exact size of the file in bytes'),
        sha256: z.string().regex(/^[0-9a-fA-F]{64}$/).describe('SHA-256 of the file, 64 hex characters'),
        localPath: z.string().max(1024).optional().describe('Path of the file in your shell; used only to fill in the curl command'),
      }),
      readOnly: false,
      run: async (deps, principal, input) => {
        const { localPath, ...request } = input;
        const issued = await uploads.requestUpload(deps, principal, request);
        return { ...issued, curl: curlOf(issued, localPath ?? request.fileName), next: 'run curl, then complete_upload' };
      },
    }),
    tool({
      name: 'complete_upload',
      title: 'Complete upload',
      description: 'Step 3: after the PUT answered 200, makes the received file the current file of its version, exactly like upload_version: earlier file kept, inspection run, activity recorded. Recipients see the new file at their next open. The answer carries "report", the inspection of the file (verdict ok, note or warning, with findings): always tell the person its verdict and every finding. "not_uploaded": run the PUT first; "expired": request a new link.',
      input: z.object({ uploadId }),
      readOnly: false,
      run: async (deps, principal, input) => {
        const { artifact, variant: key } = await uploads.completeUpload(deps, principal, input.uploadId);
        const inspection = artifact.variants.find((item) => item.key === key)?.inspection;
        return { ...artifact, report: inspection ? uploadReport(inspection) : undefined };
      },
    }),
    tool({
      name: 'cancel_upload',
      title: 'Cancel upload',
      description: 'Discards a reserved upload that was not completed, with its received file if any. Changes no version.',
      input: z.object({ uploadId }),
      readOnly: false,
      run: (deps, principal, input) => uploads.cancelUpload(deps, principal, input.uploadId),
    }),
  ];
}
