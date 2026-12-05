import { useEffect, useState, type FormEvent } from 'react';
import { formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import { previewPath } from '../lib/routes.js';
import type { Artifact, EarlierFile, VariantKey } from '../lib/types.js';
import { ACCEPT, deviceOf, languageOf, variantFromFileName } from '../lib/variants.js';
import { EarlierFileDialog } from './EarlierFiles.js';
import { worstVerdict } from './InspectionReport.js';
import { VariantSlots } from './VariantSlots.js';

interface Props {
  artifact: Artifact;
  onChanged(): void;
  onNotice(notice: { text: string; ok: boolean }): void;
}

/**
 * Editing an artifact: its versions (files), each with the inspection report of its upload (S-32),
 * and its title and description. Needs the right "edit".
 */
export function ArtifactEdit({ artifact, onChanged, onNotice }: Props) {
  const { t, language } = useI18n();
  const { id } = artifact;
  const [earlier, setEarlier] = useState<readonly EarlierFile[]>([]);
  const [viewing, setViewing] = useState<EarlierFile | null>(null);

  // The earlier files change with every upload, removal and restore, i.e. whenever the artifact does.
  useEffect(() => {
    let current = true;
    adminApi.fileHistory(id).then((items) => { if (current) setEarlier(items); }, () => { if (current) setEarlier([]); });
    return () => { current = false; };
  }, [id, artifact.updatedAt]);
  const [texts, setTexts] = useState({
    title: artifact.title, description: artifact.description, titleEn: artifact.titleEn, descriptionEn: artifact.descriptionEn,
  });
  const [fresh, setFresh] = useState<readonly VariantKey[]>([]);
  const set = (key: keyof typeof texts) => (value: string) => setTexts({ ...texts, [key]: value });
  const variantName = (key: VariantKey) =>
    t('variant_label', { language: t(`lang_${languageOf(key)}`), device: t(`device_${deviceOf(key)}`) });

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await adminApi.update(id, texts);
      onNotice({ text: t('editSaved'), ok: true });
    } catch {
      onNotice({ text: t('error'), ok: false });
    }
    onChanged();
  }

  /** After an upload: the report of the new file is opened, and the notice says what it found. */
  function reportUploads(keys: readonly VariantKey[], latest: Artifact | undefined, before = '', okBefore = true): void {
    setFresh(keys);
    const verdict = worstVerdict(keys.map((key) => latest?.variants.find((item) => item.key === key)?.inspection?.verdict));
    const text = verdict ? t(`inspectUploaded_${verdict}`) : '';
    if (before === '' && text === '') return;
    onNotice({ text: [before, text].filter((part) => part !== '').join(' '), ok: okBefore && (verdict ?? 'ok') === 'ok' });
  }

  async function upload(key: VariantKey, file: File) {
    try {
      reportUploads([key], await adminApi.upload(id, key, file));
      onChanged();
    } catch {
      onNotice({ text: t('error'), ok: false });
    }
  }

  async function remove(key: VariantKey) {
    await adminApi.removeVariant(id, key);
    onChanged();
  }

  /** Makes an earlier file the current one again, after a confirmation that says what recipients will see. */
  async function restoreEarlier(entry: EarlierFile) {
    const question = t('earlierRestoreConfirm', {
      file: entry.fileName, date: formatDateTime(language, entry.uploadedAt), variant: variantName(entry.key),
    });
    if (!window.confirm(question)) return;
    try {
      await adminApi.restoreEarlierFile(id, entry.id);
      onNotice({ text: t('earlierRestored', { file: entry.fileName, variant: variantName(entry.key) }), ok: true });
    } catch {
      onNotice({ text: t('error'), ok: false });
    }
    onChanged();
  }

  /** Uploads the files of a Claude export at once; the version comes from each file name. */
  async function uploadExport(files: readonly File[]) {
    const done: VariantKey[] = [];
    const skipped: string[] = [];
    let latest: Artifact | undefined;
    try {
      for (const file of files) {
        const key = variantFromFileName(file.name);
        if (!key) { skipped.push(file.name); continue; }
        latest = await adminApi.upload(id, key, file);
        done.push(key);
      }
    } catch {
      onNotice({ text: t('error'), ok: false });
      onChanged();
      return;
    }
    const parts = [t('detailExportDone', { count: String(done.length), variants: done.map(variantName).join(', ') })];
    if (skipped.length > 0) parts.push(t('detailExportSkipped', { files: skipped.join(', ') }));
    reportUploads(done, latest, parts.join(' '), skipped.length === 0 && done.length > 0);
    onChanged();
  }

  return (
    <>
      <section className="panel">
        <div className="panel-head"><h2>{t('detailVariants')}</h2></div>
        <p className="small muted">{t('detailVariantsHint')}</p>
        <VariantSlots artifact={artifact} onUpload={upload} onPreview={(key) => navigate(previewPath(id, key))} onRemove={remove} canEdit fresh={fresh}
          earlier={earlier} onViewEarlier={setViewing} onRestoreEarlier={(entry) => { void restoreEarlier(entry); }} />
        <div className="row">
          <label className="btn primary">
            {t('detailExport')}
            <input hidden type="file" multiple accept={ACCEPT}
              onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void uploadExport(files); }} />
          </label>
          <span className="small muted">{t('detailExportHint')}</span>
        </div>
      </section>

      {viewing && <EarlierFileDialog artifactId={id} entry={viewing} onClose={() => setViewing(null)} />}

      <form className="panel" onSubmit={save}>
        <div className="panel-head"><h2>{t('detailTexts')}</h2></div>
        <p className="small muted">{t('detailTextsHint')}</p>
        <div className="grid2">
          <label className="field"><span>{t('adminTitleDe')}</span>
            <input required maxLength={200} value={texts.title} onChange={(e) => set('title')(e.target.value)} /></label>
          <label className="field"><span>{t('adminTitleEn')}</span>
            <input maxLength={200} value={texts.titleEn} onChange={(e) => set('titleEn')(e.target.value)} /></label>
          <label className="field"><span>{t('adminDescriptionDe')}</span>
            <textarea rows={2} maxLength={2000} value={texts.description} onChange={(e) => set('description')(e.target.value)} /></label>
          <label className="field"><span>{t('adminDescriptionEn')}</span>
            <textarea rows={2} maxLength={2000} value={texts.descriptionEn} onChange={(e) => set('descriptionEn')(e.target.value)} /></label>
        </div>
        <div className="actions"><button className="btn primary">{t('save')}</button></div>
      </form>
    </>
  );
}
