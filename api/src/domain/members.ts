import type { ArtifactMember, MemberLevel } from './types.js';

function field(record: object, key: string): unknown {
  return Object.entries(record).find(([name]) => name === key)?.[1];
}

function text(record: object, key: string): string {
  const value = field(record, key);
  return typeof value === 'string' ? value : '';
}

/**
 * Level of a stored member. Records written before the three levels existed carry
 * `access: 'read' | 'edit'` and `canShare`: edit stays edit (it always shares now), read with
 * canShare becomes share, read without stays read. Anything else is no valid member.
 */
function levelOf(record: object): MemberLevel | undefined {
  const level = field(record, 'level');
  if (level === 'read' || level === 'share' || level === 'edit') return level;
  if (level !== undefined) return undefined;
  const access = field(record, 'access');
  if (access === 'edit') return 'edit';
  if (access === 'read') return field(record, 'canShare') === true ? 'share' : 'read';
  return undefined;
}

/** Reads one stored member in the current or the old format; undefined when it is not usable. */
export function memberFromRecord(value: unknown): ArtifactMember | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const email = text(value, 'email');
  const level = levelOf(value);
  if (email === '' || level === undefined) return undefined;
  return { email, level, addedAt: text(value, 'addedAt'), addedBy: text(value, 'addedBy') };
}

/** Reads a stored member list; stores call this on every read, so only the current format leaves them. */
export function membersFromRecords(value: unknown): ArtifactMember[] {
  if (!Array.isArray(value)) return [];
  return value.map(memberFromRecord).filter((item): item is ArtifactMember => item !== undefined);
}
