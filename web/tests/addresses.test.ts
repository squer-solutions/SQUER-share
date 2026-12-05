import { describe, expect, it } from 'vitest';
import { isInternalAddress as apiRule } from '../../api/src/domain/addresses.js';
import type { ShareErrorReason } from '../../api/src/domain/errors.js';
import { isTextKey } from '../src/i18n/index.js';
import { addressProblem, isInternalAddress, looksComplete } from '../src/lib/addresses.js';
import { ApiError } from '../src/lib/api.js';
import { problemKey } from '../src/lib/problems.js';

/**
 * The dialogs check an address early with the rule of the API (S-84, S-85). The portal has its own
 * copy of the function, never of the domains; this keeps the two in step.
 */
describe('SQUER addresses in the portal', () => {
  const domains = ['squer.io', 'nook.example'];
  const cases = [
    'eva@squer.io', ' Eva@SQUER.io ', 'kim@nook.example', 'someone@gmail.com', 'eva@mail.squer.io', 'eva@squer.io.evil.example',
    'eva@notsquer.io', 'eva@squer.io@gmail.com', 'a@b@squer.io', '@squer.io', 'squer.io', 'eva@', '',
  ];

  it('decides like the API for every address', () => {
    for (const email of cases) expect(isInternalAddress(email, domains), email).toBe(apiRule(email, domains));
    expect(isInternalAddress('eva@squer.io', domains)).toBe(true);
    expect(isInternalAddress('someone@gmail.com', domains)).toBe(false);
  });

  it('names the problem only for a complete address and only when the domains are known', () => {
    expect(addressProblem('someone@gmail.com', 'internal', domains)).toBe('problem_address_not_internal');
    expect(addressProblem('eva@squer.io', 'internal', domains)).toBeNull();
    expect(addressProblem('eva@squer.io', 'external', domains)).toBe('problem_address_internal');
    expect(addressProblem(' Eva@Squer.IO ', 'external', domains)).toBe('problem_address_internal');
    expect(addressProblem('someone@gmail.com', 'external', domains)).toBeNull();
    // Still typing, or the API did not say which domains count: the API decides.
    for (const partial of ['', 'some', 'someone@', 'someone@gmail', 'someone@gmail.c']) {
      expect(looksComplete(partial), partial).toBe(false);
      expect(addressProblem(partial, 'internal', domains)).toBeNull();
    }
    expect(addressProblem('someone@gmail.com', 'internal', null)).toBeNull();
    expect(addressProblem('eva@squer.io', 'external', null)).toBeNull();
  });

  it('has a text for every reason the API gives, and the general one otherwise', () => {
    const reasons: Record<ShareErrorReason, true> = {
      address_invalid: true, address_not_internal: true, address_internal: true, owner_has_access: true, already_member: true,
      last_editor: true, name_invalid: true, name_taken: true, expiry_invalid: true, not_empty: true, folder_target: true,
    };
    for (const reason of Object.keys(reasons)) {
      const key = problemKey(new ApiError(400, 'x', reason));
      expect(key, reason).not.toBe('error');
      expect(isTextKey(key)).toBe(true);
    }
    expect(problemKey(new ApiError(400, 'x', 'address_not_internal'))).toBe('problem_address_not_internal');
    expect(problemKey(new ApiError(400, 'x', 'something_new'))).toBe('error');
    expect(problemKey(new ApiError(500, 'x'))).toBe('error');
    expect(problemKey(new Error('offline'), 'moveFailed')).toBe('moveFailed');
  });
});
