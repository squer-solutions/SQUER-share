import { randomBytes, randomUUID } from 'node:crypto';
import type { Clock, Ids, ShareStore } from '../domain/ports.js';
import { AzureStore } from '../store/azureStore.js';
import { MemoryStore } from '../store/memoryStore.js';
import { loadConfig, type Config } from './config.js';

export interface Deps {
  config: Config;
  store: ShareStore;
  clock: Clock;
  ids: Ids;
  contentBaseUrl: string;
}

const systemClock: Clock = { now: () => new Date() };
const systemIds: Ids = {
  id: () => randomUUID(),
  token: () => randomBytes(32).toString('base64url'),
};

let cached: Deps | undefined;

export function deps(): Deps {
  if (cached) return cached;
  const config = loadConfig();
  const store = config.store === 'memory' ? new MemoryStore() : new AzureStore(config.storageAccountName);
  cached = { config, store, clock: systemClock, ids: systemIds, contentBaseUrl: config.contentBaseUrl };
  return cached;
}
