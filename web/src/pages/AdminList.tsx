import { useEffect, useState, type FormEvent } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { ArtifactSummary } from '../lib/types.js';

const ACCEPT = '.html,.htm,.pdf,.png,.jpg,.jpeg,.svg,.webp';

function NewArtifact() {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      const artifact = await adminApi.create(title, description);
      await adminApi.upload(artifact.id, file);
      navigate(`/admin/a/${artifact.id}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{t('adminNew')}</h2>
      <label>{t('adminTitleField')}<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>{t('adminDescriptionField')}
        <textarea maxLength={2000} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>{t('adminFileField')}<input required type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      {failed && <p className="error">{t('error')}</p>}
      <button className="primary" disabled={busy || !file || !title.trim()}>{t('adminCreate')}</button>
    </form>
  );
}

export function AdminList() {
  const { t, language } = useI18n();
  const [items, setItems] = useState<ArtifactSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    adminApi.list().then(setItems, () => setFailed(true));
  }, []);

  return (
    <main>
      <h1>{t('adminTitle')}</h1>
      <NewArtifact />
      {failed && <p className="error">{t('error')}</p>}
      {!failed && !items && <p className="muted">{t('loading')}</p>}
      {items && items.length === 0 && <p className="muted">{t('adminEmpty')}</p>}
      {items && items.length > 0 && (
        <div className="scroll"><table>
          <thead>
            <tr><th>{t('adminColTitle')}</th><th>{t('adminColGrants')}</th><th>{t('adminColViews')}</th><th>{t('adminColUpdated')}</th></tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="clickable" onClick={() => navigate(`/admin/a/${item.id}`)}>
                <td>
                  {item.title}
                  {item.archivedAt && <span className="tag">{t('adminArchived')}</span>}
                  {!item.hasFile && <span className="tag">{t('adminNoFile')}</span>}
                </td>
                <td>{item.activeGrants}</td>
                <td>{item.views}</td>
                <td>{formatDate(language, item.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
