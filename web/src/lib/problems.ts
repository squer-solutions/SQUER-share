import type { TextKey } from '../i18n/index.js';
import { ApiError } from './api.js';

/** Reasons the API gives for a refused input (api/src/domain/errors.ts) and their texts. */
const REASONS: Readonly<Record<string, TextKey>> = {
  address_invalid: 'problem_address_invalid',
  address_not_internal: 'problem_address_not_internal',
  address_internal: 'problem_address_internal',
  owner_has_access: 'problem_owner_has_access',
  already_member: 'problem_already_member',
  last_editor: 'wsLastEditor',
  name_invalid: 'problem_name_invalid',
  name_taken: 'problem_name_taken',
  expiry_invalid: 'problem_expiry_invalid',
  not_empty: 'problem_not_empty',
  folder_target: 'problem_folder_target',
};

/** The reason of a refused request; undefined for every other failure. */
export function reasonOf(error: unknown): string | undefined {
  return error instanceof ApiError ? error.reason : undefined;
}

/** The text for a failed request: the precise one when the API gave a reason, otherwise the general one. */
export function problemKey(error: unknown, fallback: TextKey = 'error'): TextKey {
  const reason = reasonOf(error);
  return (reason !== undefined ? REASONS[reason] : undefined) ?? fallback;
}
