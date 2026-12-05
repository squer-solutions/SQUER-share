import { useI18n, formatDateTime } from '../i18n/index.js';
import type { Artifact, EarlierFile, VariantKey } from '../lib/types.js';
import { deviceOf, formatSize, languageOf, VARIANT_KEYS } from '../lib/variants.js';
import { ACCEPT } from './AdminList.js';
import { EarlierFiles } from './EarlierFiles.js';
import { InspectionReport } from './InspectionReport.js';

interface Props {
  artifact: Artifact;
  onUpload(key: VariantKey, file: File): void;
  onPreview(key: VariantKey): void;
  onRemove(key: VariantKey): void;
  /** Without the right to edit only the preview is offered. */
  canEdit: boolean;
  /** Versions uploaded just now: their report is shown opened. */
  fresh: readonly VariantKey[];
  /** Earlier files of all versions (S-73); shown per version, also for one whose file was removed. */
  earlier?: readonly EarlierFile[];
  onViewEarlier?(entry: EarlierFile): void;
  onRestoreEarlier?(entry: EarlierFile): void;
}

/** The four versions of an artifact: German and English, each for desktop and phone. */
export function VariantSlots({ artifact, onUpload, onPreview, onRemove, canEdit, fresh, earlier = [], onViewEarlier, onRestoreEarlier }: Props) {
  const { t, language } = useI18n();
  return (
    <div className="variants">
      {VARIANT_KEYS.map((key) => {
        const variant = artifact.variants.find((item) => item.key === key);
        const name = t('variant_label', { language: t(`lang_${languageOf(key)}`), device: t(`device_${deviceOf(key)}`) });
        return (
          <div key={key} className={variant ? 'slot filled' : 'slot'}>
            <span className="eyebrow">{name}</span>
            {variant ? (
              <>
                <strong className="slot-file">{variant.fileName}</strong>
                <span className="small muted">
                  {t('detailUploaded', { size: formatSize(variant.sizeBytes), date: formatDateTime(language, variant.uploadedAt), by: variant.uploadedBy })}
                </span>
                {variant.restoredAt && (
                  <span className="small muted">
                    {t('earlierRestoredInfo', { date: formatDateTime(language, variant.restoredAt), by: variant.restoredBy ?? '' })}
                  </span>
                )}
                <InspectionReport key={variant.uploadedAt} inspection={variant.inspection} open={fresh.includes(key)} />
              </>
            ) : <span className="small muted">{t('detailEmptySlot')}</span>}
            <div className="actions">
              {canEdit && (
                <label className={variant ? 'btn small' : 'btn small primary'}>
                  {variant ? t('detailReplace') : t('detailUpload')}
                  <input hidden type="file" accept={ACCEPT}
                    onChange={(e) => { const file = e.target.files?.[0]; if (file) onUpload(key, file); e.target.value = ''; }} />
                </label>
              )}
              {variant && <button className="btn small" onClick={() => onPreview(key)}>{t('detailPreview')}</button>}
              {variant && canEdit && (
                <button className="btn small ghost"
                  onClick={() => { if (window.confirm(t('detailRemoveConfirm', { variant: name }))) onRemove(key); }}>
                  {t('detailRemove')}
                </button>
              )}
            </div>
            {canEdit && onViewEarlier && onRestoreEarlier && (
              <EarlierFiles items={earlier.filter((entry) => entry.key === key)} onView={onViewEarlier} onRestore={onRestoreEarlier} />
            )}
          </div>
        );
      })}
    </div>
  );
}
