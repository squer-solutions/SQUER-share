import { createHash, timingSafeEqual } from 'node:crypto';
import type { VariantKey } from './variants.js';

/**
 * Upload through a signed link (S-84). The connector reserves an upload (request_upload), Claude
 * sends the file with one HTTP PUT to that link, then completes it (complete_upload). The file
 * never passes through the model. The link carries a random token; only its SHA-256 is stored.
 */

/** How long a link accepts its file. */
export const UPLOAD_LINK_TTL_MS = 10 * 60 * 1000;
/** How long a received file waits for complete_upload. */
export const UPLOAD_COMPLETE_TTL_MS = 60 * 60 * 1000;
/** Open reservations per person at the same time. */
export const MAX_OPEN_UPLOADS = 10;

export interface PendingUpload {
  id: string;
  /** SHA-256 of the token in the link, hex. */
  tokenHash: string;
  email: string;
  artifactId: string;
  variant: VariantKey;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** SHA-256 of the file as announced, hex lower case. */
  sha256: string;
  createdAt: string;
  expiresAt: string;
  /** Time the file arrived; null while waiting for it. Set once. */
  receivedAt: string | null;
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Constant-time comparison of a token from a link with the stored hash. */
export function tokenMatches(token: string, tokenHash: string): boolean {
  const given = Buffer.from(sha256Hex(token), 'hex');
  const stored = Buffer.from(tokenHash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
}

/** Content type without parameters, lower case: "text/html; charset=utf-8" → "text/html". */
export function mediaType(header: string | null): string {
  return (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export type UploadState = 'waiting' | 'received' | 'expired';

/** Waiting until the link expires; received until the completion window has passed. */
export function stateOf(upload: PendingUpload, now: Date): UploadState {
  if (upload.receivedAt === null) return now.getTime() < Date.parse(upload.expiresAt) ? 'waiting' : 'expired';
  return now.getTime() < Date.parse(upload.receivedAt) + UPLOAD_COMPLETE_TTL_MS ? 'received' : 'expired';
}

/** What a PUT to the link answers; mapped to HTTP status codes in functions/uploads.ts. */
export type ReceiveOutcome =
  | { outcome: 'stored'; sizeBytes: number; sha256: string }
  | { outcome: 'unknown' }
  | { outcome: 'expired' }
  | { outcome: 'used' }
  | { outcome: 'wrong_type' }
  | { outcome: 'too_large' }
  | { outcome: 'mismatch'; reason: 'size' | 'sha256' };

export const RECEIVE_STATUS: Record<ReceiveOutcome['outcome'], number> = {
  stored: 200,
  unknown: 403,
  expired: 410,
  used: 409,
  wrong_type: 415,
  too_large: 413,
  mismatch: 422,
};
