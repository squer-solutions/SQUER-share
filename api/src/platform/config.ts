/** Settings of the Function App. Names and meaning: docs/02-BETRIEB.md §3. */
export interface Config {
  internalTenantId: string;
  adminAppRole: string;
  /** Origin of the portal, e.g. https://share.squer.io; only this origin may frame content. */
  portalOrigin: string;
  /** Base URL of the content host (the Function App's own host name), without trailing slash. */
  contentBaseUrl: string;
  storageAccountName: string;
  /** Client ID of the app registration "SQUER Share MCP"; empty switches the MCP endpoint off. */
  mcpClientId: string;
  /** Delegated scope of that app registration. */
  mcpScope: string;
  /** Browser origins allowed to call the MCP endpoint; requests without Origin are server-to-server. */
  mcpAllowedOrigins: string[];
  /** External ID tenant of the externals; with the two settings below, where guest accounts are created. */
  externalTenantId: string;
  /** Initial domain of that tenant, e.g. squershare.onmicrosoft.com. */
  externalTenantDomain: string;
  /** Client ID of the app registration "SQUER Share Gastkonten"; empty means accounts cannot be created. */
  guestDirectoryClientId: string;
  /** Client ID of the identity id-share, which signs in to that app registration. */
  managedIdentityClientId: string;
  /** Mail domains of SQUER accounts: only these are added internally, only others invited as externals (S-84, S-85). */
  internalDomains: string[];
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
    mcpClientId: env.MCP_CLIENT_ID ?? '',
    mcpScope: env.MCP_SCOPE || 'Share.Manage',
    mcpAllowedOrigins: (env.MCP_ALLOWED_ORIGINS || 'https://claude.ai,https://claude.com').split(',').map((item) => item.trim()).filter(Boolean),
    externalTenantId: env.EXTERNAL_TENANT_ID ?? '',
    externalTenantDomain: env.EXTERNAL_TENANT_DOMAIN ?? '',
    guestDirectoryClientId: env.GUEST_DIRECTORY_CLIENT_ID ?? '',
    managedIdentityClientId: env.AZURE_CLIENT_ID ?? '',
    internalDomains: (env.INTERNAL_DOMAINS || 'squer.io').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean),
    store,
  };
}
