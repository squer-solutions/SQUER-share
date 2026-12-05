import { useState } from 'react';
import { Icon, type IconName } from '../components/Icon.js';
import { useI18n, type TextKey } from '../i18n/index.js';
import { problemKey } from '../lib/problems.js';
import { useEscape } from '../lib/useEscape.js';

/** One place something can move to, as a line of a tree. */
export interface MoveTarget {
  key: string;
  label: string;
  icon: IconName;
  depth: number;
  /** Where it lies now: shown, but not selectable. */
  current: boolean;
  /** Shown under the list while this target is chosen, e.g. what changes for the rights. */
  note?: string;
}

interface Props {
  title: string;
  hint?: string;
  targets: readonly MoveTarget[];
  /** Rejects when the move was refused; the dialog stays open and shows the error. */
  onMove(key: string): Promise<void>;
  onClose(): void;
}

/** Chooses a target for an artifact or a folder. Only targets the person may move to are offered. */
export function MoveDialog({ title, hint, targets, onMove, onClose }: Props) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEscape(onClose, !busy);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const note = targets.find((target) => target.key === chosen)?.note;

  async function move() {
    if (chosen === null) return;
    setBusy(true);
    setProblem(null);
    try {
      await onMove(chosen);
      onClose();
    } catch (error) {
      setProblem(problemKey(error, 'moveFailed'));
      setBusy(false);
    }
  }

  return (
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <div className="panel">
        <h2>{title}</h2>
        {hint && <p className="small muted">{hint}</p>}
        {targets.every((target) => target.current) && <p className="muted">{t('moveNoTarget')}</p>}
        <div className="targets" role="listbox" aria-label={title}>
          {targets.map((target) => (
            <button type="button" role="option" key={target.key} aria-selected={chosen === target.key} disabled={target.current}
              className={chosen === target.key ? 'tree-item on' : 'tree-item'} style={{ paddingLeft: 8 + target.depth * 16 }}
              onClick={() => setChosen(target.key)}>
              <Icon name={target.icon} /><span className="tree-label">{target.label}</span>
              {target.current && <span className="cnt">{t('moveCurrent')}</span>}
            </button>
          ))}
        </div>
        {note && <p className="hint small">{note}</p>}
        {problem && <p className="error" role="alert">{t(problem)}</p>}
        <div className="actions end">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('cancel')}</button>
          <button type="button" className="btn primary" disabled={busy || chosen === null} onClick={() => { void move(); }}>{t('moveHere')}</button>
        </div>
      </div>
    </div>
  );
}
