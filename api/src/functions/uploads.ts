import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { MAX_FILE_BYTES } from '../domain/content.js';
import { RECEIVE_STATUS, type ReceiveOutcome } from '../domain/uploads.js';
import { deps } from '../platform/deps.js';
import { admitUpload, receiveUpload, UPLOAD_TOKEN_HEADER } from '../services/uploads.js';

/**
 * Receives the file of an upload reserved with request_upload (S-84). Lies below /api/mcp, which the
 * platform authentication lets through (infra/main.bicep, excludedPaths) and the portal proxies to
 * this function, so Claude reaches it under the portal's host name. Reads no principal and no
 * x-ms-client-principal: only the token in the header X-Upload-Token, compared with the stored hash,
 * admits exactly one file of the announced size and SHA-256. Switched off with the MCP endpoint.
 */
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

const MESSAGES: Record<Exclude<ReceiveOutcome['outcome'], 'stored'>, string> = {
  unknown: 'unknown upload or wrong token',
  expired: 'link expired; request a new one with request_upload',
  used: 'link already used; request a new one with request_upload',
  wrong_type: 'Content-Type does not match the file name of the reservation',
  too_large: 'body larger than announced',
  mismatch: 'body does not match the announced size or SHA-256',
};

function answer(result: ReceiveOutcome): HttpResponseInit {
  const status = RECEIVE_STATUS[result.outcome];
  if (result.outcome === 'stored') {
    return { status, headers: HEADERS, jsonBody: { received: true, sizeBytes: result.sizeBytes, sha256: result.sha256, next: 'complete_upload' } };
  }
  const detail = result.outcome === 'mismatch' ? { reason: result.reason } : {};
  return { status, headers: HEADERS, jsonBody: { error: result.outcome, message: MESSAGES[result.outcome], ...detail } };
}

function declaredLength(request: HttpRequest): number | null {
  const raw = request.headers.get('content-length');
  if (raw === null || !/^\d+$/.test(raw)) return null;
  return Number(raw);
}

async function handle(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const { config, store, clock } = deps();
  if (config.mcpClientId === '') return { status: 404, headers: HEADERS };
  if (request.method !== 'PUT') return { status: 405, headers: { ...HEADERS, Allow: 'PUT' } };
  const length = declaredLength(request);
  if (length !== null && length > MAX_FILE_BYTES) return answer({ outcome: 'too_large' });
  try {
    const admitted = await admitUpload({ store, clock }, request.params.uploadId ?? '', request.headers.get(UPLOAD_TOKEN_HEADER) ?? '',
      request.headers.get('content-type'), length);
    if (!('upload' in admitted)) return answer(admitted);
    const body = new Uint8Array(await request.arrayBuffer());
    const result = await receiveUpload({ store, clock }, admitted.upload, body);
    if (result.outcome === 'stored') context.log('upload received', { upload: admitted.upload.id, by: admitted.upload.email, bytes: result.sizeBytes });
    return answer(result);
  } catch (error) {
    context.error('upload failed', error);
    return { status: 500, headers: HEADERS, jsonBody: { error: 'internal' } };
  }
}

app.http('mcpUpload', { methods: ['PUT', 'POST', 'GET'], route: 'mcp/uploads/{uploadId}', authLevel: 'anonymous', handler: handle });
