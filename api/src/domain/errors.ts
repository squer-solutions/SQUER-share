export type ShareErrorCode = 'invalid' | 'not_found' | 'forbidden' | 'too_large' | 'unavailable';

/**
 * Why an input was refused, for a precise text in the portal (web/src/lib/problems.ts). Part of the
 * answer next to the code; never carries data of the request.
 */
export type ShareErrorReason =
  /** No valid e-mail address. */
  | 'address_invalid'
  /** Internal sharing with an address outside the internal domains (S-84). */
  | 'address_not_internal'
  /** External sharing with an address of the internal domains (S-85). */
  | 'address_internal'
  /** The owner of the artifact as its member. */
  | 'owner_has_access'
  /** Adding somebody who is a member already (connector). */
  | 'already_member'
  /** The last member with "edit" of a workspace would be gone. */
  | 'last_editor'
  /** Empty, too long, or with control characters (S-87). */
  | 'name_invalid'
  /** A workspace or a folder on the same level has this name already (S-87). */
  | 'name_taken'
  /** Past or no date. */
  | 'expiry_invalid'
  /** A folder or workspace that still holds something. */
  | 'not_empty'
  /** A folder into itself, below itself, too deep, or under an unknown parent. */
  | 'folder_target';

/** Expected failure of a request; mapped to an HTTP status in platform/http.ts. */
export class ShareError extends Error {
  constructor(readonly code: ShareErrorCode, message: string, readonly reason?: ShareErrorReason) {
    super(message);
    this.name = 'ShareError';
  }
}
