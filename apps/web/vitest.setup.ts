// Node 22.4+ ships its own experimental `globalThis.localStorage` accessor
// (throws/warns without `--localstorage-file`) that can shadow the one
// happy-dom installs, depending on init order — this replaces it with a
// plain in-memory Storage so store tests get a working localStorage
// regardless of Node version or flags.
class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

Object.defineProperty(globalThis, 'localStorage', {
  value: new MemoryStorage(),
  writable: true,
  configurable: true,
});

import { beforeEach } from 'vitest';
import { inventorySession } from './src/services/inventory/inventory-session';
import { loadContentMessages } from './src/i18n/content-messages';

await loadContentMessages();

// Unit tests run without a server: the camp chest counts as already opened, so the stash board opens.
beforeEach(() => {
  inventorySession.claimedRewards = ['camp-first-chest'];
});
