import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.js';
import { useEscape } from '../lib/useEscape.js';

interface Props {
  title: string;
  initial?: string;
  submitLabel: string;
  /** Rejects when the name could not be saved; the dialog stays open and shows the error. */
  onSubmit(name: string): Promise<void>;
  onClose(): void;
}

/** Asks for one name: a new workspace, a new folder, or renaming one of them. */
export function NameDialog({ title, initial = '', submitLabel, onSubmit, onClose }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEscape(onClose, !busy);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      await onSubmit(name.trim());
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <form className="panel slim" onSubmit={submit}>
        <h2>{title}</h2>
        <label className="field"><span>{t('wsName')}</span>
          <input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
        {failed && <p className="error">{t('error')}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('cancel')}</button>
          <button className="btn primary" disabled={busy || !name.trim()}>{submitLabel}</button>
        </div>
      </form>
    </div>
  );
}
