/** Settings of the Function App. Names and meaning: docs/02-BETRIEB.md §3. */
export interface Config {
  internalTenantId: string;
  adminAppRole: string;
  /** Origin of the portal, e.g. https://share.squer.io; only this origin may frame content. */
  portalOrigin: string;
  /** Base URL of the content host (the Function App's own host name), without trailing slash. */
  contentBaseUrl: string;
  storageAccountName: string;
  store: 'azure' | 'memory';
}

/** Local development is only possible outside Azure: App Service always sets WEBSITE_INSTANCE_ID. */
export function isLocalDev(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LOCAL_DEV === '1' && !env.WEBSITE_INSTANCE_ID;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const store = env.SHARE_STORE === 'memory' && isLocalDev(env) ? 'memory' : 'azure';
  return {
    internalTenantId: env.INTERNAL_TENANT_ID ?? '',
    adminAppRole: env.ADMIN_APP_ROLE || 'Share.Admin',
    portalOrigin: (env.PORTAL_ORIGIN ?? '').replace(/\/$/, ''),
    contentBaseUrl: (env.CONTENT_BASE_URL ?? '').replace(/\/$/, ''),
    storageAccountName: env.STORAGE_ACCOUNT_NAME ?? '',
    store,
  };
}
