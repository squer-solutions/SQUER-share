import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { z } from 'zod';
import { ShareError } from '../domain/errors.js';
import type { Principal, Role } from '../domain/types.js';
import { principalOf } from './principal.js';

const API_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(status: number, body: unknown): HttpResponseInit {
  return { status, jsonBody: body, headers: API_HEADERS };
}

const STATUS: Record<ShareError['code'], number> = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  too_large: 413,
  unavailable: 502,
};

export async function readJson<T>(request: HttpRequest, schema: z.ZodType<T>, maxBytes = 64 * 1024): Promise<T> {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new ShareError('too_large', 'request body too large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ShareError('invalid', 'body is not JSON');
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new ShareError('invalid', 'body does not match the schema');
  return result.data;
}

/** Reads the query parameters a schema names; unknown ones are ignored, wrong ones are invalid. */
export function readQuery<T>(request: HttpRequest, schema: z.ZodType<T>): T {
  const result = schema.safeParse(Object.fromEntries(request.query.entries()));
  if (!result.success) throw new ShareError('invalid', 'query does not match the schema');
  return result.data;
}

/** Both internal roles; what each may do with an artifact decides domain/access.ts. */
export const INTERNAL: readonly Role[] = ['share_admin', 'employee'];

export interface Handled {
  request: HttpRequest;
  context: InvocationContext;
  principal: Principal;
}

/**
 * Wraps a route: checks sign-in and role before the handler runs, maps expected errors to
 * status codes and never returns details of unexpected errors.
 */
export function withRole(role: Role | readonly Role[], handler: (input: Handled) => Promise<HttpResponseInit>) {
  const wanted: readonly Role[] = typeof role === 'string' ? [role] : role;
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const principal = principalOf(request.headers);
    if (!principal) return json(401, { error: 'unauthenticated' });
    if (!principal.roles.some((own) => wanted.includes(own))) return json(403, { error: 'forbidden' });
    try {
      return await handler({ request, context, principal });
    } catch (error) {
      if (error instanceof ShareError) {
        return json(STATUS[error.code], { error: error.code, message: error.message, ...(error.reason ? { reason: error.reason } : {}) });
      }
      context.error('unexpected error', error);
      return json(500, { error: 'internal' });
    }
  };
}
