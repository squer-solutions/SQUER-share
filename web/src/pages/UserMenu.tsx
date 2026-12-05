import { useEffect, useRef } from 'react';

export interface MenuEntry {
  label: string;
  danger?: boolean;
  run(): void;
}

interface Props {
  /** Accessible name of the button, e.g. "Aktionen für <address>". */
  label: string;
  open: boolean;
  onToggle(open: boolean): void;
  entries: readonly MenuEntry[];
}

/** The "⋯" button of a row with its menu. Closes on Escape and on a click anywhere else. */
export function UserMenu({ label, open, onToggle, entries }: Props) {
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) onToggle(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onToggle(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onToggle]);

  const danger = entries.findIndex((entry) => entry.danger);
  return (
    <span className="menu-root" ref={root}>
      <button className={open ? 'dots on' : 'dots'} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        onClick={() => onToggle(!open)}>⋯</button>
      {open && (
        <span className="menu" role="menu">
          {entries.map((entry, index) => (
            <button key={entry.label} role="menuitem" className={`${entry.danger ? 'crit' : ''}${index === danger && index > 0 ? ' first-crit' : ''}`}
              onClick={() => { onToggle(false); entry.run(); }}>{entry.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}
