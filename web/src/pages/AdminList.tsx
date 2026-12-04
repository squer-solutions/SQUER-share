import { useEffect, useState, type FormEvent } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { ArtifactSummary, Device, Language, ListFilter } from '../lib/types.js';
import { DEVICES, LANGUAGES, variantKey } from '../lib/variants.js';
import { VerdictTag } from './InspectionReport.js';
import { VariantTags } from './VariantTags.js';

export const ACCEPT = '.html,.htm,.pdf,.png,.jpg,.jpeg,.svg,.webp';

function NewArtifact() {
  const { t } = useI18n();
  const [texts, setTexts] = useState({ title: '', description: '', titleEn: '', descriptionEn: '' });
  const [language, setLanguage] = useState<Language>('de');
  const [device, setDevice] = useState<Device>('desktop');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (key: keyof typeof texts) => (value: string) => setTexts({ ...texts, [key]: value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      const artifact = await adminApi.create(texts);
      await adminApi.upload(artifact.id, variantKey(language, device), file);
      navigate(`/admin/a/${artifact.id}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{t('adminNew')}</h2>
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
      <label className="field"><span>{t('adminFile')}</span>
        <input required type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      <div className="row">
        <span className="small muted">{t('adminFirstVariant')}</span>
        <span className="seg">
          {LANGUAGES.map((item) => (
            <button type="button" key={item} className={language === item ? 'on' : ''} onClick={() => setLanguage(item)}>{t(`lang_${item}`)}</button>
          ))}
        </span>
        <span className="seg">
          {DEVICES.map((item) => (
            <button type="button" key={item} className={device === item ? 'on' : ''} onClick={() => setDevice(item)}>{t(`device_${item}`)}</button>
          ))}
        </span>
      </div>
      {failed && <p className="error">{t('error')}</p>}
      <div className="actions"><button className="btn primary" disabled={busy || !file || !texts.title.trim()}>{t('adminCreate')}</button></div>
    </form>
  );
}

/** Employees choose between their own artifacts and those shared with them; admins also see all. */
function filtersFor(admin: boolean): ListFilter[] {
  return admin ? ['all', 'mine', 'shared'] : ['mine', 'shared'];
}

export function AdminList({ admin }: { admin: boolean }) {
  const { t, language } = useI18n();
  const [filter, setFilter] = useState<ListFilter>(admin ? 'all' : 'mine');
  const [items, setItems] = useState<ArtifactSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setItems(null);
    adminApi.list(filter).then(setItems, () => setFailed(true));
  }, [filter]);

  return (
    <main>
      <div className="page-head"><div><span className="eyebrow">{t('adminEyebrow')}</span><h1>{t('adminTitle')}</h1></div></div>
      <NewArtifact />
      <section className="panel">
        <div className="row">
          <span className="seg" role="group" aria-label={t('adminFilter')}>
            {filtersFor(admin).map((item) => (
              <button type="button" key={item} className={filter === item ? 'on' : ''} onClick={() => setFilter(item)}>
                {t(`adminFilter_${item}`)}
              </button>
            ))}
          </span>
          <span className="spacer" />
          <button className="btn small ghost" onClick={() => navigate('/admin/papierkorb')}>{t('navTrash')}</button>
        </div>
        {failed && <p className="error">{t('error')}</p>}
        {!failed && !items && <p className="muted">{t('loading')}</p>}
        {items?.length === 0 && <p className="muted">{t(`adminEmpty_${filter}`)}</p>}
        {items && items.length > 0 && (
          <div className="tablewrap"><table>
            <thead>
              <tr>
                <th>{t('adminColTitle')}</th><th>{t('adminColVariants')}</th><th className="num">{t('adminColGrants')}</th>
                <th className="num">{t('adminColViews')}</th><th>{t('adminColUpdated')}</th><th>{t('adminColOwner')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="clickable" onClick={() => navigate(`/admin/a/${item.id}`)}>
                  <td>
                    <strong>{item.title}</strong>{' '}
                    {item.archivedAt && <span className="tag">{t('adminArchived')}</span>}
                    {item.variants.length === 0 && <span className="tag expired">{t('adminNoFile')}</span>}
                    {item.verdict && <VerdictTag verdict={item.verdict} />}
                  </td>
                  <td><VariantTags variants={item.variants.map((variant) => variant.key)} /></td>
                  <td className="num">{item.activeGrants}</td>
                  <td className="num">{item.views}</td>
                  <td>{formatDate(language, item.updatedAt)}</td>
                  <td className="small">
                    <span className="muted">{item.ownerEmail}</span>{' '}
                    {!admin && !item.access.owner && item.access.edit && <span className="tag brand">{t('memberAccess_edit')}</span>}
                    {!admin && !item.access.owner && !item.access.edit && <span className="tag">{t(item.access.share ? 'memberAccess_share' : 'memberAccess_read')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </main>
  );
}
