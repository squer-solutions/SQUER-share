import { useEffect, useState } from 'react';
import { formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import type { EarlierFile, EarlierFilePreview as Preview } from '../lib/types.js';
import { useEscape } from '../lib/useEscape.js';
import { deviceOf, formatSize } from '../lib/variants.js';
import { Frame } from './Frame.js';
import { VerdictTag } from './InspectionReport.js';

interface Props {
  /** The earlier files of one variant, the most recently replaced first. */
  items: readonly EarlierFile[];
  onView(entry: EarlierFile): void;
  onRestore(entry: EarlierFile): void;
}

/**
 * The earlier files of one version (S-73): what was uploaded before and replaced or removed since.
 * Recipients never see them. Each can be looked at and made the current file again.
 */
export function EarlierFiles({ items, onView, onRestore }: Props) {
  const { t, language } = useI18n();
  if (items.length === 0) return null;
  return (
    <details className="earlier">
      <summary><span className="small muted">{t('earlierTitle', { count: items.length })}</span></summary>
      <ul>
        {items.map((entry) => (
          <li key={entry.id}>
            <span className="earlier-file" title={t('earlierReplaced', { date: formatDateTime(language, entry.replacedAt), by: entry.replacedBy })}>
              <span className="earlier-name">{entry.fileName}</span>
              <span className="small muted">
                {t('detailUploaded', { size: formatSize(entry.sizeBytes), date: formatDateTime(language, entry.uploadedAt), by: entry.uploadedBy })}
              </span>
            </span>
            {entry.inspection
              ? <VerdictTag verdict={entry.inspection.verdict} />
              : <span className="tag" title={t('inspectNoneHint')}>{t('inspectNone')}</span>}
            <span className="actions">
              <button type="button" className="btn small ghost" onClick={() => onView(entry)}>{t('earlierView')}</button>
              <button type="button" className="btn small" onClick={() => onRestore(entry)}>{t('earlierRestore')}</button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

type State = { status: 'loading' } | { status: 'open'; preview: Preview } | { status: 'failed' };

/**
 * Shows one earlier file in the sandboxed frame, like the viewer: content from the content host with
 * a one-time ticket that is fetched when the dialog opens and used nowhere but in the frame (S-74).
 */
export function EarlierFileDialog({ artifactId, entry, onClose }: { artifactId: string; entry: EarlierFile; onClose(): void }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ status: 'loading' });
  useEscape(onClose);

  useEffect(() => {
    let current = true;
    adminApi.previewEarlierFile(artifactId, entry.id).then(
      (preview) => { if (current) setState({ status: 'open', preview }); },
      () => { if (current) setState({ status: 'failed' }); },
    );
    return () => { current = false; };
  }, [artifactId, entry.id]);

  const title = t('earlierPreviewTitle', { file: entry.fileName });
  return (
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <div className="panel earlier-preview">
        <div className="panel-head">
          <h2>{title}</h2>
          <span className="spacer" />
          <button type="button" className="btn small" onClick={onClose}>{t('close')}</button>
        </div>
        <p className="small muted">{t('earlierPreviewHint')}</p>
        <div className="viewer-stage">
          {state.status === 'open' && (
            <Frame key={state.preview.contentUrl} url={state.preview.contentUrl} contentType={state.preview.contentType}
              title={title} device={deviceOf(entry.key)} />
          )}
          {state.status === 'loading' && <p className="muted viewer-wait">{t('opening')}</p>}
          {state.status === 'failed' && <p className="error viewer-wait">{t('viewerFailed')}</p>}
        </div>
      </div>
    </div>
  );
}
