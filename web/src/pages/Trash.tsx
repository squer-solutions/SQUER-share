import { useCallback, useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { TrashItem } from '../lib/types.js';

/**
 * Deleted artifacts the person may restore; each is deleted for good 30 days after deletion.
 * onChanged tells the surrounding page that the counters of the sidebar are stale.
 */
export function Trash({ onChanged }: { onChanged?: () => void }) {
  const { t, language } = useI18n();
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    adminApi.trash().then(setItems, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  async function restore(id: string) {
    try {
      await adminApi.restore(id);
      load();
      onChanged?.();
    } catch {
      setFailed(true);
    }
  }

  return (
    <main>
      <div className="page-head"><div><span className="eyebrow">{t('adminEyebrow')}</span><h1>{t('trashTitle')}</h1></div></div>
      <p className="small muted">{t('trashHint')}</p>
      <section className="panel">
        {failed && <p className="error">{t('error')}</p>}
        {!failed && !items && <p className="muted">{t('loading')}</p>}
        {items?.length === 0 && <p className="muted">{t('trashEmpty')}</p>}
        {items && items.length > 0 && (
          <div className="tablewrap"><table>
            <thead>
              <tr><th>{t('adminColTitle')}</th><th>{t('adminColOwner')}</th><th>{t('trashDeleted')}</th><th>{t('trashPurgeAt')}</th><th /></tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td><button className="btn ghost small" onClick={() => navigate(`/admin/a/${item.id}`)}><strong>{item.title}</strong></button></td>
                  <td className="small muted">{item.ownerEmail}</td>
                  <td className="small">{item.deletedAt ? formatDate(language, item.deletedAt) : ''}<br /><span className="muted">{item.deletedBy}</span></td>
                  <td><span className="tag expired">{t('trashPurgeOn', { date: formatDate(language, item.purgeAt) })}</span></td>
                  <td><button className="btn small primary" onClick={() => void restore(item.id)}>{t('trashRestore')}</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </main>
  );
}
