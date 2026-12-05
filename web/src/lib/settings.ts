import { useEffect, useState } from 'react';
import { adminApi } from './api.js';

/**
 * Settings of the API the dialogs need: the mail domains that count as SQUER addresses (S-84).
 * Asked once per page load. Null while loading or when the request failed; the dialogs then check
 * nothing early and the API answers.
 */
let loaded: Promise<readonly string[] | null> | undefined;

export function loadInternalDomains(): Promise<readonly string[] | null> {
  loaded ??= adminApi.settings().then((settings) => settings.internalDomains, () => null);
  return loaded;
}

export function useInternalDomains(): readonly string[] | null {
  const [domains, setDomains] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let current = true;
    void loadInternalDomains().then((value) => { if (current) setDomains(value); });
    return () => { current = false; };
  }, []);
  return domains;
}
