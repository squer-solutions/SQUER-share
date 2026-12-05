import { formatDateTime, isTextKey, useI18n, type I18n } from '../i18n/index.js';
import type { Finding, FindingLevel, Inspection } from '../lib/types.js';

/** Colours of the three verdicts: green, yellow, red (styles/app.css). */
const TAG_CLASS: Record<FindingLevel, string> = { ok: 'tag active', note: 'tag note', warning: 'tag revoked' };
const RANK: Record<FindingLevel, number> = { ok: 0, note: 1, warning: 2 };

/** The worst of the given verdicts; undefined when none of the files was inspected. */
export function worstVerdict(verdicts: readonly (FindingLevel | undefined)[]): FindingLevel | undefined {
  return verdicts.reduce<FindingLevel | undefined>(
    (worst, verdict) => (verdict !== undefined && (worst === undefined || RANK[verdict] > RANK[worst]) ? verdict : worst), undefined);
}

/** The text of a finding by its code; a code this version of the portal does not know is shown as it is. */
export function findingText(t: I18n['t'], finding: Finding): string {
  const key = `finding_${finding.code}`;
  return isTextKey(key) ? t(key) : t('finding_unknown', { code: finding.code });
}

/** Short label of a report, e.g. "2 Warnungen, 1 Hinweis". */
export function verdictLabel(t: I18n['t'], inspection: Inspection): string {
  const count = (level: FindingLevel) => inspection.findings.filter((item) => item.level === level).length;
  const warnings = count('warning');
  const notes = count('note');
  if (inspection.verdict === 'ok') return t('inspectOk');
  const parts: string[] = [];
  if (warnings > 0) parts.push(t(warnings === 1 ? 'inspectWarning' : 'inspectWarnings', { count: warnings }));
  if (notes > 0) parts.push(t(notes === 1 ? 'inspectNote' : 'inspectNotes', { count: notes }));
  return parts.join(', ');
}

/** Small sign in the list of artifacts: the worst verdict among the versions. */
export function VerdictTag({ verdict }: { verdict: FindingLevel }) {
  const { t } = useI18n();
  return <span className={TAG_CLASS[verdict]} title={t(`inspectListTitle_${verdict}`)}>{t(`inspectList_${verdict}`)}</span>;
}

interface Props {
  /** Undefined for a file uploaded before the check existed. */
  inspection: Inspection | undefined;
  open: boolean;
}

/** The report of one version: a coloured line that opens to the findings with their details. */
export function InspectionReport({ inspection, open }: Props) {
  const { t, language } = useI18n();
  if (!inspection) return <span><span className="tag" title={t('inspectNoneHint')}>{t('inspectNone')}</span></span>;
  return (
    <details className="inspect" open={open}>
      <summary>
        <span className={TAG_CLASS[inspection.verdict]}>{verdictLabel(t, inspection)}</span>
        <span className="small muted">{t('inspectTitle')}</span>
      </summary>
      <ul>
        {inspection.findings.map((finding) => (
          <li key={finding.code}>
            <span className={`dot ${finding.level}`} role="img" aria-label={t(`inspectLevel_${finding.level}`)} />
            <span>
              {findingText(t, finding)}
              {finding.detail && <code>{finding.detail}</code>}
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">{t('inspectHint', { date: formatDateTime(language, inspection.checkedAt) })}</p>
    </details>
  );
}
