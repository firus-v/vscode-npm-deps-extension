/**
 * Simple in-memory cache for installed package versions.
 * Invalidated when a lock file changes.
 */
interface CacheEntry {
  version: string;
  timestamp: number;
}

export class DepsCache {
  private cache = new Map<string, CacheEntry>();
  private ttlMs: number;

  constructor(ttlMs = 30_000) {
    this.ttlMs = ttlMs;
  }

  get(key: string): string | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.version;
  }

  set(key: string, version: string): void {
    this.cache.set(key, { version, timestamp: Date.now() });
  }

  clear(): void {
    this.cache.clear();
  }
}
