import type { Finding, FindingLevel, Inspection } from './types.js';

const RANK: Record<FindingLevel, number> = { ok: 0, note: 1, warning: 2 };

/** Longest detail that is stored; keeps the record of an artifact small (one table column). */
export const MAX_DETAIL_LENGTH = 160;
/** Most findings stored per file; the rules produce at most one finding per code. */
export const MAX_FINDINGS = 30;

function isLevel(value: unknown): value is FindingLevel {
  return value === 'ok' || value === 'note' || value === 'warning';
}

/** The worst of the given levels; undefined when there is none. */
export function worstLevel(levels: readonly FindingLevel[]): FindingLevel | undefined {
  return levels.reduce<FindingLevel | undefined>(
    (worst, level) => (worst === undefined || RANK[level] > RANK[worst] ? level : worst), undefined);
}

export function shortDetail(detail: string): string {
  const clean = detail.replace(/\s+/g, ' ').trim();
  return clean.length <= MAX_DETAIL_LENGTH ? clean : `${clean.slice(0, MAX_DETAIL_LENGTH - 1)}…`;
}

/** Wraps the findings of one file into the stored report. */
export function inspectionOf(findings: readonly Finding[], checkedAt: string): Inspection {
  const kept = findings.slice(0, MAX_FINDINGS);
  return { checkedAt, verdict: worstLevel(kept.map((item) => item.level)) ?? 'ok', findings: kept };
}

function field(record: object, key: string): unknown {
  return Object.entries(record).find(([name]) => name === key)?.[1];
}

function findingFromRecord(value: unknown): Finding | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const level = field(value, 'level');
  const code = field(value, 'code');
  const detail = field(value, 'detail');
  if (!isLevel(level) || typeof code !== 'string' || code === '') return undefined;
  return typeof detail === 'string' && detail !== '' ? { level, code, detail: shortDetail(detail) } : { level, code };
}

/**
 * Reads a stored report. Undefined for records written before the check existed and for anything
 * unreadable: such a file counts as not inspected.
 */
export function inspectionFromRecord(value: unknown): Inspection | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const checkedAt = field(value, 'checkedAt');
  const verdict = field(value, 'verdict');
  const findings = field(value, 'findings');
  if (typeof checkedAt !== 'string' || !isLevel(verdict) || !Array.isArray(findings)) return undefined;
  const kept = findings.map(findingFromRecord).filter((item): item is Finding => item !== undefined).slice(0, MAX_FINDINGS);
  return { checkedAt, verdict, findings: kept };
}
