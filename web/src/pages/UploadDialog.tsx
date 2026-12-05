import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.js';
import { adminApi, type PlaceInput } from '../lib/api.js';
import { useEscape } from '../lib/useEscape.js';
import type { Artifact, Device, Language, VariantKey } from '../lib/types.js';
import { ACCEPT, deviceOf, DEVICES, languageOf, LANGUAGES, variantFromFileName, variantKey } from '../lib/variants.js';
import { InspectionReport } from './InspectionReport.js';

interface Props {
  /** single: one file, the person names language and view. export: the files of a Claude export, the version comes from each name. */
  mode: 'single' | 'export';
  target: PlaceInput;
  /** Where the artifact will lie, e.g. "Meine Ablage" or "Raiffeisen › Pitch 2026". */
  targetLabel: string;
  onClose(): void;
  onDone(artifactId: string): void;
}

/**
 * Creates an artifact in the place the list shows and uploads its first file or files. Afterwards
 * the dialog shows the inspection report of every uploaded version (S-32) before it leads on to
 * the artifact; the report informs only, nothing was blocked.
 */
export function UploadDialog({ mode, target, targetLabel, onClose, onDone }: Props) {
  const { t } = useI18n();
  const [texts, setTexts] = useState({ title: '', description: '', titleEn: '', descriptionEn: '' });
  const [language, setLanguage] = useState<Language>('de');
  const [device, setDevice] = useState<Device>('desktop');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState<Artifact | null>(null);
  useEscape(uploaded ? () => onDone(uploaded.id) : onClose, !busy);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (key: keyof typeof texts) => (value: string) => setTexts({ ...texts, [key]: value });

  /** Which file becomes which version; for an export files without a version in the name are left out. */
  function plan(): [VariantKey, File][] {
    if (mode === 'single') return files[0] ? [[variantKey(language, device), files[0]]] : [];
    const byKey = new Map<VariantKey, File>();
    for (const file of files) {
      const key = variantFromFileName(file.name);
      if (key) byKey.set(key, file);
    }
    return [...byKey.entries()];
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const uploads = plan();
    if (uploads.length === 0) {
      setProblem(t(mode === 'export' ? 'uploadNoVariant' : 'error'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      let artifact = await adminApi.create(texts, target);
      for (const [key, file] of uploads) artifact = await adminApi.upload(artifact.id, key, file);
      setUploaded(artifact);
    } catch {
      setProblem(t('error'));
    }
    setBusy(false);
  }

  if (uploaded) {
    return (
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t('uploadDoneTitle')}>
        <div className="panel">
          <h2>{t('uploadDoneTitle')}</h2>
          <p className="small muted">{t('uploadDoneHint', { title: uploaded.title, place: targetLabel })}</p>
          <div className="variants">
            {uploaded.variants.map((variant) => (
              <div key={variant.key} className="slot filled">
                <span className="eyebrow">
                  {t('variant_label', { language: t(`lang_${languageOf(variant.key)}`), device: t(`device_${deviceOf(variant.key)}`) })}
                </span>
                <strong className="slot-file">{variant.fileName}</strong>
                <InspectionReport inspection={variant.inspection} open={variant.inspection?.verdict !== 'ok'} />
              </div>
            ))}
          </div>
          <div className="actions end">
            <button type="button" className="btn primary" autoFocus onClick={() => onDone(uploaded.id)}>{t('uploadOpen')}</button>
          </div>
        </div>
      </div>
    );
  }

  const title = t(mode === 'export' ? 'uploadExportTitle' : 'uploadTitle');
  return (
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <form className="panel" onSubmit={submit}>
        <h2>{title}</h2>
        <p className="small muted">{t('uploadTo', { place: targetLabel })}</p>
        <label className="field"><span>{t('uploadTitleField')}</span>
          <input autoFocus required maxLength={200} value={texts.title} onChange={(e) => set('title')(e.target.value)} /></label>
        {mode === 'single' ? (
          <>
            <label className="field"><span>{t('adminFile')}</span>
              <input required type="file" accept={ACCEPT} onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 1))} /></label>
            <div className="row">
              <span className="small muted">{t('adminFirstVariant')}</span>
              <span className="seg">
                {LANGUAGES.map((item) => (
                  <button type="button" key={item} className={language === item ? 'on' : ''} aria-pressed={language === item}
                    onClick={() => setLanguage(item)}>{t(`lang_${item}`)}</button>
                ))}
              </span>
              <span className="seg">
                {DEVICES.map((item) => (
                  <button type="button" key={item} className={device === item ? 'on' : ''} aria-pressed={device === item}
                    onClick={() => setDevice(item)}>{t(`device_${item}`)}</button>
                ))}
              </span>
            </div>
          </>
        ) : (
          <label className="field"><span>{t('uploadFiles')}</span>
            <input required type="file" multiple accept={ACCEPT} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            <span className="small muted">{t('detailExportHint')}</span></label>
        )}
        <details className="more">
          <summary>{t('uploadMore')}</summary>
          <div className="stack">
            <label className="field"><span>{t('adminTitleEn')}</span>
              <input maxLength={200} value={texts.titleEn} onChange={(e) => set('titleEn')(e.target.value)} /></label>
            <label className="field"><span>{t('adminDescriptionDe')}</span>
              <textarea rows={2} maxLength={2000} value={texts.description} onChange={(e) => set('description')(e.target.value)} /></label>
            <label className="field"><span>{t('adminDescriptionEn')}</span>
              <textarea rows={2} maxLength={2000} value={texts.descriptionEn} onChange={(e) => set('descriptionEn')(e.target.value)} /></label>
          </div>
        </details>
        {problem && <p className="error">{problem}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy || files.length === 0 || !texts.title.trim()}>{t('uploadSubmit')}</button>
        </div>
      </form>
    </div>
  );
}
