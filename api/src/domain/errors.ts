export type ShareErrorCode = 'invalid' | 'not_found' | 'forbidden' | 'too_large' | 'unavailable';

/** Expected failure of a request; mapped to an HTTP status in platform/http.ts. */
export class ShareError extends Error {
  constructor(readonly code: ShareErrorCode, message: string) {
    super(message);
    this.name = 'ShareError';
  }
}
