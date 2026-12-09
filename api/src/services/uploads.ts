import { contentTypeFor, MAX_FILE_BYTES, safeFileName } from '../domain/content.js';
import { ShareError } from '../domain/errors.js';
import type { Artifact, Principal } from '../domain/types.js';
import {
  MAX_OPEN_UPLOADS, mediaType, sha256Hex, stateOf, tokenMatches, UPLOAD_LINK_TTL_MS,
  type PendingUpload, type ReceiveOutcome,
} from '../domain/uploads.js';
import type { VariantKey } from '../domain/variants.js';
import { requireAccess, uploadFile, type AdminDeps } from './admin.js';

/**
 * Upload through a signed link (S-84). Rights as for upload_version: "edit" on the artifact, checked
 * when the link is issued and again when the upload is completed. The link itself carries no
 * principal: only its token, compared with the stored hash, admits the file, and only one file that
 * matches the announced size and SHA-256. The file becomes a version only in completeUpload, by the
 * same person, through the same path as every other upload (admin.uploadFile).
 */

export interface UploadRequest {
  artifactId: string;
  variant: VariantKey;
  fileName: string;
  sizeBytes: number;
  sha256: string;
}

export interface IssuedUpload {
  uploadId: string;
  uploadUrl: string;
  method: 'PUT';
  /** Both headers are required; the token travels in a header, never in the URL, so no log records it. */
  headers: { 'Content-Type': string; 'X-Upload-Token': string };
  expiresAt: string;
  maxBytes: number;
}

export const UPLOAD_TOKEN_HEADER = 'X-Upload-Token';

export function uploadUrlOf(portalOrigin: string, id: string): string {
  return `${portalOrigin}/api/mcp/uploads/${id}`;
}

export async function requestUpload(
  deps: AdminDeps & { portalOrigin: string }, principal: Principal, input: UploadRequest,
): Promise<IssuedUpload> {
  await requireAccess(deps.store, principal, input.artifactId, 'edit');
  const fileName = safeFileName(input.fileName);
  const contentType = contentTypeFor(fileName);
  if (!contentType) throw new ShareError('invalid', 'file type not allowed');
  if (input.sizeBytes < 1) throw new ShareError('invalid', 'file is empty');
  if (input.sizeBytes > MAX_FILE_BYTES) throw new ShareError('too_large', 'file larger than 25 MB');
  const now = deps.clock.now();
  const open = (await deps.store.listUploadsByEmail(principal.email)).filter((item) => stateOf(item, now) !== 'expired');
  if (open.length >= MAX_OPEN_UPLOADS) {
    throw new ShareError('invalid', `at most ${MAX_OPEN_UPLOADS} open uploads; complete or cancel one first`);
  }
  const token = deps.ids.token();
  const upload: PendingUpload = {
    id: deps.ids.id(),
    tokenHash: sha256Hex(token),
    email: principal.email,
    artifactId: input.artifactId,
    variant: input.variant,
    fileName,
    contentType,
    sizeBytes: input.sizeBytes,
    sha256: input.sha256.toLowerCase(),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + UPLOAD_LINK_TTL_MS).toISOString(),
    receivedAt: null,
  };
  await deps.store.putUpload(upload);
  return {
    uploadId: upload.id,
    uploadUrl: uploadUrlOf(deps.portalOrigin, upload.id),
    method: 'PUT',
    headers: { 'Content-Type': contentType, [UPLOAD_TOKEN_HEADER]: token },
    expiresAt: upload.expiresAt,
    maxBytes: input.sizeBytes,
  };
}

/** Checks a PUT before its body is read: unknown links and wrong headers are refused without reading. */
export async function admitUpload(
  deps: Pick<AdminDeps, 'store' | 'clock'>, id: string, token: string, contentTypeHeader: string | null, declaredLength: number | null,
): Promise<{ upload: PendingUpload } | ReceiveOutcome> {
  const upload = await deps.store.getUpload(id);
  if (!upload || !tokenMatches(token, upload.tokenHash)) return { outcome: 'unknown' };
  const state = stateOf(upload, deps.clock.now());
  if (state === 'received') return { outcome: 'used' };
  if (state === 'expired') return { outcome: upload.receivedAt === null ? 'expired' : 'used' };
  if (mediaType(contentTypeHeader) !== mediaType(upload.contentType)) return { outcome: 'wrong_type' };
  if (declaredLength !== null && declaredLength > upload.sizeBytes) return { outcome: 'too_large' };
  return { upload };
}

/** Stores the body of an admitted PUT if it is exactly the announced file. */
export async function receiveUpload(
  deps: Pick<AdminDeps, 'store' | 'clock'>, upload: PendingUpload, body: Uint8Array,
): Promise<ReceiveOutcome> {
  if (body.byteLength > upload.sizeBytes) return { outcome: 'too_large' };
  if (body.byteLength !== upload.sizeBytes) return { outcome: 'mismatch', reason: 'size' };
  const sha256 = sha256Hex(body);
  if (sha256 !== upload.sha256) return { outcome: 'mismatch', reason: 'sha256' };
  const now = deps.clock.now().toISOString();
  const receivedAt = await deps.store.markUploadReceived(upload.id, now, { contentType: upload.contentType, body });
  if (receivedAt === undefined) return { outcome: 'unknown' };
  if (receivedAt !== now) return { outcome: 'used' };
  return { outcome: 'stored', sizeBytes: body.byteLength, sha256 };
}

/** Only the person who reserved an upload sees it; for everyone else it does not exist. */
async function ownUpload(deps: AdminDeps, principal: Principal, id: string): Promise<PendingUpload> {
  const upload = await deps.store.getUpload(id);
  if (!upload || upload.email !== principal.email) throw new ShareError('not_found', 'upload not found');
  return upload;
}

export async function completeUpload(
  deps: AdminDeps, principal: Principal, id: string,
): Promise<{ artifact: Artifact; variant: VariantKey }> {
  const upload = await ownUpload(deps, principal, id);
  const state = stateOf(upload, deps.clock.now());
  if (state === 'waiting') throw new ShareError('invalid', 'not_uploaded: the file has not arrived yet; run the PUT first');
  if (state === 'expired') throw new ShareError('invalid', 'expired: request a new upload link');
  const file = await deps.store.getUploadFile(id);
  if (!file) throw new ShareError('invalid', 'expired: request a new upload link');
  const artifact = await uploadFile(deps, principal, upload.artifactId, upload.variant, upload.fileName, file.body);
  await deps.store.deleteUpload(id);
  return { artifact, variant: upload.variant };
}

export async function cancelUpload(deps: AdminDeps, principal: Principal, id: string): Promise<{ cancelled: true }> {
  await ownUpload(deps, principal, id);
  await deps.store.deleteUpload(id);
  return { cancelled: true };
}
