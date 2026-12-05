import type { IconName } from '../components/Icon.js';
import { formatDate, isTextKey, type Language, type TextKey } from '../i18n/index.js';
import type { ActivityEvent } from './types.js';

type Translate = (key: TextKey, values?: Record<string, string | number>) => string;

/** How a kind of the API (api/src/domain/activity.ts) is shown: its icon and what from/to mean. */
type Values = 'level' | 'expiry' | 'place' | 'folder' | 'period' | 'plain';

const KINDS: Record<string, { icon: IconName; values: Values }> = {
  artifact_created: { icon: 'plus', values: 'plain' },
  artifact_texts_changed: { icon: 'edit', values: 'plain' },
  artifact_deactivated: { icon: 'pause', values: 'plain' },
  artifact_activated: { icon: 'play', values: 'plain' },
  artifact_moved: { icon: 'move', values: 'place' },
  artifact_trashed: { icon: 'trash', values: 'plain' },
  artifact_restored: { icon: 'restore', values: 'plain' },
  owner_changed: { icon: 'person', values: 'plain' },
  version_uploaded: { icon: 'upload', values: 'plain' },
  version_replaced: { icon: 'upload', values: 'plain' },
  version_removed: { icon: 'close', values: 'plain' },
  version_restored: { icon: 'restore', values: 'plain' },
  member_added: { icon: 'people', values: 'level' },
  member_level_changed: { icon: 'people', values: 'level' },
  member_removed: { icon: 'people', values: 'level' },
  grant_created: { icon: 'globe', values: 'expiry' },
  grant_expiry_changed: { icon: 'globe', values: 'expiry' },
  grant_revoked: { icon: 'close', values: 'plain' },
  grant_removed: { icon: 'trash', values: 'plain' },
  invitation_recorded: { icon: 'link', values: 'plain' },
  workspace_created: { icon: 'workspace', values: 'plain' },
  workspace_renamed: { icon: 'edit', values: 'plain' },
  workspace_default_expiry_changed: { icon: 'globe', values: 'period' },
  workspace_member_added: { icon: 'people', values: 'level' },
  workspace_member_changed: { icon: 'people', values: 'level' },
  workspace_member_removed: { icon: 'people', values: 'level' },
  folder_created: { icon: 'folder', values: 'plain' },
  folder_renamed: { icon: 'folder', values: 'plain' },
  folder_moved: { icon: 'folder', values: 'folder' },
  folder_deleted: { icon: 'folder', values: 'plain' },
};

/** The kinds this version has an icon and a text for; a test compares them with the API. */
export const SHOWN_KINDS: readonly string[] = Object.keys(KINDS);

function keyed(t: Translate, prefix: string, value: string): string {
  const key = `${prefix}${value}`;
  return isTextKey(key) ? t(key) : value;
}

/** An old or new value as text: a level by its name, an end as a date, an empty place by its name, a default expiry as a period. */
function shown(t: Translate, language: Language, values: Values, value: string, short: boolean): string {
  if (values === 'level') return keyed(t, 'memberAccess_', value);
  if (values === 'place') return value === '' ? t('activityPrivate') : value;
  if (values === 'folder') return value === '' ? t('activityTopLevel') : value;
  if (values === 'period') {
    if (value === '') return t('activityNotSet');
    if (value === 'unlimited') return t('activityUnlimited');
    return /^\d+$/.test(value) ? t('grantDays', { days: Number(value) }) : value;
  }
  if (values === 'expiry') {
    if (value === '') return t('activityUnlimited');
    if (!Number.isFinite(Date.parse(value))) return value;
    return short ? formatDate(language, value) : t('activityUntil', { date: formatDate(language, value) });
  }
  return value;
}

function variantName(t: Translate, variant: string): string {
  const [language = '', device = ''] = variant.split('-');
  const languageKey = `lang_${language}`;
  const deviceKey = `device_${device}`;
  if (!isTextKey(languageKey) || !isTextKey(deviceKey)) return variant;
  return t('variant_label', { language: t(languageKey), device: t(deviceKey) });
}

/**
 * One line of the activity log: icon and sentence, without actor and time (the list shows those
 * next to it). A kind this version does not know (a newer API) gets a neutral line instead of failing.
 */
export function activityLine(t: Translate, language: Language, event: ActivityEvent): { icon: IconName; text: string } {
  const known = KINDS[event.kind];
  const key = `activity_${event.kind}`;
  if (!known || !isTextKey(key)) return { icon: 'dots', text: t('activityUnknown', { kind: event.kind }) };
  const { detail } = event;
  // "Shared with x (until …)" reads as a sentence; "a → b" as two bare values.
  const short = detail.from !== undefined;
  const text = t(key, {
    email: detail.email ?? '',
    name: detail.name ?? '',
    fileName: detail.fileName ?? '',
    variant: variantName(t, detail.variant ?? ''),
    from: shown(t, language, known.values, detail.from ?? '', short),
    to: shown(t, language, known.values, detail.to ?? '', short),
    fields: (detail.fields ?? []).map((field) => keyed(t, 'activityField_', field)).join(', '),
  });
  return { icon: known.icon, text };
}
