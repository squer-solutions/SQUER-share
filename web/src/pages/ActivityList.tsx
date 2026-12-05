import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { formatDateTime, useI18n } from '../i18n/index.js';
import { activityLine } from '../lib/activity.js';
import type { ActivityEvent, ActivityPage } from '../lib/types.js';

const PAGE_SIZE = 20;

interface Props {
  /** Loads one page, newest first; "after" is the "next" of the page before. */
  load(limit: number, after?: string): Promise<ActivityPage>;
  /** Changes when the log may have grown, so the list starts again from the newest entry. */
  refresh?: string;
}

/**
 * The activity log of an artifact or a workspace (S-70): who did what, compact, newest first. The
 * API decides who may read it; this list only shows what it returns and loads older entries on demand.
 */
export function ActivityList({ load, refresh = '' }: Props) {
  const { t, language } = useI18n();
  const [items, setItems] = useState<ActivityEvent[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const fetchPage = useCallback(async (after?: string) => {
    setBusy(true);
    setFailed(false);
    try {
      const page = await load(PAGE_SIZE, after);
      setItems((before) => (after === undefined || before === null ? page.items : [...before, ...page.items]));
      setNext(page.next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [load]);

  useEffect(() => { void fetchPage(); }, [fetchPage, refresh]);

  if (items === null) return <p className="muted">{failed ? t('activityFailed') : t('loading')}</p>;
  if (items.length === 0) return <p className="muted">{t('activityEmpty')}</p>;
  return (
    <>
      <ul className="activity">
        {items.map((event) => {
          const line = activityLine(t, language, event);
          return (
            <li key={event.id}>
              <span className="activity-icon"><Icon name={line.icon} /></span>
              <span className="activity-text">
                <span>{line.text}</span>
                <span className="small muted">{event.actor} · {formatDateTime(language, event.at)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {failed && <p className="error">{t('activityFailed')}</p>}
      {next !== null && (
        <div className="actions">
          <button type="button" className="btn small" disabled={busy} onClick={() => { void fetchPage(next); }}>{t('activityMore')}</button>
        </div>
      )}
    </>
  );
}
