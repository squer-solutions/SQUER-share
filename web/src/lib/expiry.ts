import type { DefaultExpiry } from './types.js';

/** Access period preselected for a new external grant when the workspace sets none (S-76); the API uses the same value. */
export const STANDARD_GRANT_DAYS = 30;

/** Value of the option "not set" in the setting of a workspace. */
export const STANDARD_CHOICE = 'standard';

/** What the setting of a workspace offers; other day counts (set through the connector) are shown in addition. */
const SETTING_CHOICES: readonly string[] = [STANDARD_CHOICE, '7', '30', '90', 'unlimited'];

/** The choice of the expiry picker that a share dialog starts with: the default of the workspace, otherwise the standard. */
export function initialExpiryChoice(setting: DefaultExpiry | undefined): string {
  if (setting === 'unlimited') return 'unlimited';
  return String(setting ?? STANDARD_GRANT_DAYS);
}

/** The setting of a workspace as the value of its select. */
export function settingChoice(setting: DefaultExpiry): string {
  return setting === null ? STANDARD_CHOICE : String(setting);
}

/** Back from the select to the setting; anything that is not a whole number of days is "not set". */
export function settingFromChoice(choice: string): DefaultExpiry {
  if (choice === 'unlimited') return 'unlimited';
  const days = /^\d{1,3}$/.test(choice) ? Number(choice) : 0;
  return days >= 1 && days <= 730 ? days : null;
}

/** Options of the setting, with the current value added when it is none of the usual ones. */
export function settingChoices(setting: DefaultExpiry): string[] {
  const current = settingChoice(setting);
  return SETTING_CHOICES.includes(current) ? [...SETTING_CHOICES] : withDays(SETTING_CHOICES, current);
}

/** Inserts a day count among the day options of a list, in ascending order. */
export function withDays(choices: readonly string[], days: string): string[] {
  if (choices.includes(days) || !/^\d+$/.test(days)) return [...choices];
  const result = [...choices];
  const after = result.findIndex((item) => /^\d+$/.test(item) && Number(item) > Number(days));
  const lastDays = result.reduce((last, item, index) => (/^\d+$/.test(item) ? index : last), -1);
  result.splice(after === -1 ? lastDays + 1 : after, 0, days);
  return result;
}
