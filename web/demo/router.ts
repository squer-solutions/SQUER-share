// Demo only: in-memory router, so the single HTML file works from file:// and inside a sandboxed viewer.
import { useEffect, useState } from 'react';

let current = '/';
const EVENT = 'demo-navigate';

export function navigate(path: string): void {
  current = path;
  window.dispatchEvent(new Event(EVENT));
}

export function currentPath(): string {
  return current;
}

export function usePath(): string {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const update = () => setPath(current);
    window.addEventListener(EVENT, update);
    return () => window.removeEventListener(EVENT, update);
  }, []);
  return path;
}

export { parseRoute, type Route } from '../src/lib/routes.js';
