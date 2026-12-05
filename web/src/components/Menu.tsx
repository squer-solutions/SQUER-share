import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon.js';

export interface MenuItem {
  label: string;
  icon?: IconName;
  hint?: string;
  danger?: boolean;
  /** A line above this item. */
  separated?: boolean;
  run(): void;
}

interface Props {
  /** Accessible name of the button. */
  label: string;
  items: readonly MenuItem[];
  className?: string;
  children: ReactNode;
}

/**
 * A button that opens a small menu below it. Shows only the items it gets, so callers pass exactly
 * what the person may do. Closes on choice, on a click elsewhere and on Escape.
 */
export function Menu({ label, items, className, children }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <span className="menu-wrap" ref={root} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <button type="button" className={className ?? 'dots'} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(!open)}>{children}</button>
      {open && (
        <div className="menu" role="menu">
          {items.map((item) => (
            <button type="button" role="menuitem" key={item.label}
              className={[item.danger ? 'crit' : '', item.separated ? 'sep' : ''].join(' ').trim()}
              onClick={() => { setOpen(false); item.run(); }}>
              {item.icon && <Icon name={item.icon} />}
              <span>{item.label}</span>
              {item.hint && <span className="menu-hint">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
