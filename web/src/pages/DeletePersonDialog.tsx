import { useState } from 'react';
import { useI18n } from '../i18n/index.js';
import { useEscape } from '../lib/useEscape.js';
import type { UserPerson } from '../lib/types.js';

interface Props {
  person: UserPerson;
  /** Resolves when the API answered; the dialog stays open and locked until then. */
  onDelete(): Promise<void>;
  onCancel(): void;
}

/**
 * Confirmation of "Person löschen" (S-82), offered to admins only: names the address, how many
 * grants go and that nothing of it can be undone. The API checks the right again.
 */
export function DeletePersonDialog({ person, onDelete, onCancel }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  useEscape(onCancel, !busy);

  async function confirm() {
    setBusy(true);
    await onDelete();
    setBusy(false);
  }

  return (
    <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-person-title">
      <div className="panel">
        <span className="eyebrow">{t('usersDeleteEyebrow')}</span>
        <h2 id="delete-person-title" className="delete-person-title">{t('usersDeleteTitle', { email: person.email })}</h2>
        <p>{t('usersDeleteCount', { count: person.grants.length })}</p>
        <ul className="delete-person-points small">
          <li>{t('usersDeleteAccess')}</li>
          <li>{t('usersDeleteAccount')}</li>
          <li>{t('usersDeleteStays')}</li>
        </ul>
        <p className="warnbox small">{t('usersDeleteFinal')}</p>
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
          <button type="button" className="btn danger" onClick={() => void confirm()} disabled={busy}>{t('usersDeleteConfirm')}</button>
        </div>
      </div>
    </div>
  );
}
