import type { AppConfig } from '../config.js';
import { InMemoryDataStore } from './memory-store.js';
import { PrismaDataStore } from './prisma-store.js';
import type { DataStore } from './types.js';

export function createDataStore(config: AppConfig): DataStore {
  if (config.enableInMemoryFallback) {
    return new InMemoryDataStore();
  }
  return new PrismaDataStore();
}

export * from './types.js';
export { InMemoryDataStore } from './memory-store.js';
export { PrismaDataStore } from './prisma-store.js';
