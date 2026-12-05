import { useEffect, useRef } from 'react';

/** Open dialogs, the topmost last; Escape closes only that one. */
const open: { current: () => void }[] = [];

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const top = open[open.length - 1];
  if (!top) return;
  event.preventDefault();
  top.current();
}

/**
 * Closes a dialog with Escape. With several dialogs open (e.g. the invitation above "Share"), only
 * the one opened last reacts. Pass enabled false while the dialog is busy and must not be closed.
 */
export function useEscape(close: () => void, enabled = true): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!enabled) return undefined;
    if (open.length === 0) document.addEventListener('keydown', onKey);
    open.push(latest);
    return () => {
      open.splice(open.indexOf(latest), 1);
      if (open.length === 0) document.removeEventListener('keydown', onKey);
    };
  }, [enabled]);
}
