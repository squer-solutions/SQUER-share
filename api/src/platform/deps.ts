import { randomBytes, randomUUID } from 'node:crypto';
import { ShareError } from '../domain/errors.js';
import type { Clock, GuestDirectory, Ids, ShareStore } from '../domain/ports.js';
import { AzureStore } from '../store/azureStore.js';
import { GraphDirectory } from '../store/graphDirectory.js';
import { MemoryDirectory } from '../store/memoryDirectory.js';
import { MemoryStore } from '../store/memoryStore.js';
import { loadConfig, type Config } from './config.js';

export interface Deps {
  config: Config;
  store: ShareStore;
  directory: GuestDirectory;
  clock: Clock;
  ids: Ids;
  contentBaseUrl: string;
  portalOrigin: string;
  internalDomains: readonly string[];
}

const systemClock: Clock = { now: () => new Date() };
const systemIds: Ids = {
  id: () => randomUUID(),
  token: () => randomBytes(32).toString('base64url'),
};

/** Without its settings no account can be created, so nothing can be shared (S-2). */
const unconfiguredDirectory: GuestDirectory = {
  ensureGuest: async () => { throw new ShareError('unavailable', 'guest directory not configured'); },
  removeGuest: async () => { throw new ShareError('unavailable', 'guest directory not configured'); },
};

function guestDirectory(config: Config): GuestDirectory {
  if (config.store === 'memory') return new MemoryDirectory();
  const { externalTenantId, externalTenantDomain, guestDirectoryClientId, managedIdentityClientId } = config;
  if (!externalTenantId || !externalTenantDomain || !guestDirectoryClientId || !managedIdentityClientId) return unconfiguredDirectory;
  return new GraphDirectory({
    tenantId: externalTenantId, tenantDomain: externalTenantDomain, clientId: guestDirectoryClientId, managedIdentityClientId,
  });
}

let cached: Deps | undefined;

export function deps(): Deps {
  if (cached) return cached;
  const config = loadConfig();
  const store = config.store === 'memory' ? new MemoryStore() : new AzureStore(config.storageAccountName);
  cached = {
    config, store, directory: guestDirectory(config), clock: systemClock, ids: systemIds, contentBaseUrl: config.contentBaseUrl, portalOrigin: config.portalOrigin,
    internalDomains: config.internalDomains,
  };
  return cached;
}
