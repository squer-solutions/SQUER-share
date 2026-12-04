import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import { previewPath } from '../lib/routes.js';
import type { Artifact, VariantKey } from '../lib/types.js';
import { ACCEPT, deviceOf, languageOf, variantFromFileName } from '../lib/variants.js';
import { VariantSlots } from './VariantSlots.js';

interface Props {
  artifact: Artifact;
  onChanged(): void;
  onNotice(notice: { text: string; ok: boolean }): void;
}

/** Editing an artifact: its versions (files) and its title and description. Needs the right "edit". */
export function ArtifactEdit({ artifact, onChanged, onNotice }: Props) {
  const { t } = useI18n();
  const { id } = artifact;
  const [texts, setTexts] = useState({
    title: artifact.title, description: artifact.description, titleEn: artifact.titleEn, descriptionEn: artifact.descriptionEn,
  });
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

  async function upload(key: VariantKey, file: File) {
    try {
      await adminApi.upload(id, key, file);
      onChanged();
    } catch {
      onNotice({ text: t('error'), ok: false });
    }
  }

  async function remove(key: VariantKey) {
    await adminApi.removeVariant(id, key);
    onChanged();
  }

  /** Uploads the files of a Claude export at once; the version comes from each file name. */
  async function uploadExport(files: readonly File[]) {
    const done: VariantKey[] = [];
    const skipped: string[] = [];
    try {
      for (const file of files) {
        const key = variantFromFileName(file.name);
        if (!key) { skipped.push(file.name); continue; }
        await adminApi.upload(id, key, file);
        done.push(key);
      }
    } catch {
      onNotice({ text: t('error'), ok: false });
      onChanged();
      return;
    }
    const parts = [t('detailExportDone', { count: String(done.length), variants: done.map(variantName).join(', ') })];
    if (skipped.length > 0) parts.push(t('detailExportSkipped', { files: skipped.join(', ') }));
    onNotice({ text: parts.join(' '), ok: skipped.length === 0 && done.length > 0 });
    onChanged();
  }

  return (
    <>
      <section className="panel">
        <div className="panel-head"><h2>{t('detailVariants')}</h2></div>
        <p className="small muted">{t('detailVariantsHint')}</p>
        <VariantSlots artifact={artifact} onUpload={upload} onPreview={(key) => navigate(previewPath(id, key))} onRemove={remove} canEdit />
        <div className="row">
          <label className="btn primary">
            {t('detailExport')}
            <input hidden type="file" multiple accept={ACCEPT}
              onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void uploadExport(files); }} />
          </label>
          <span className="small muted">{t('detailExportHint')}</span>
        </div>
      </section>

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
