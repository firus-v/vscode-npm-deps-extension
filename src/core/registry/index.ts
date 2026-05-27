import * as https from 'https';
import { getConfig } from '../../utils/config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RegistryPackageInfo {
  name: string;
  description: string;
  'dist-tags': Record<string, string>;
  versions: Record<string, RegistryVersionInfo>;
  time?: Record<string, string>;
  homepage?: string;
  repository?: { type?: string; url?: string };
  deprecated?: boolean;
}

export interface RegistryVersionInfo {
  version: string;
  deprecated?: string;
  peerDependencies?: Record<string, string>;
  engines?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// LRU Cache
// ---------------------------------------------------------------------------

interface CacheEntry {
  data: RegistryPackageInfo;
  fetchedAt: number;
}

class RegistryCache {
  private cache = new Map<string, CacheEntry>();
  private maxEntries = 500;

  get(key: string): RegistryPackageInfo | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    // Respect TTL from config
    const config = getConfig();
    const ttl = config.features.registryCacheTtlMs;
    if (Date.now() - entry.fetchedAt > ttl) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.data;
  }

  set(key: string, data: RegistryPackageInfo): void {
    // Evict oldest entry if at capacity
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { data, fetchedAt: Date.now() });
  }

  clear(): void {
    this.cache.clear();
  }
}

// ---------------------------------------------------------------------------
// Rate Limiter
// ---------------------------------------------------------------------------

class RateLimiter {
  private timestamps: number[] = [];

  /** Check if a request is allowed under the configured rate limit. */
  isAllowed(): boolean {
    const config = getConfig();
    const maxPerSecond = config.features.registryRateLimit;
    const now = Date.now();

    // Remove timestamps older than 1 second
    this.timestamps = this.timestamps.filter(ts => now - ts < 1000);

    if (this.timestamps.length >= maxPerSecond) {
      return false;
    }

    this.timestamps.push(now);
    return true;
  }

  /** Wait until a request is allowed (up to `timeoutMs`). Returns false if timeout. */
  async waitForSlot(timeoutMs = 5000): Promise<boolean> {
    if (this.isAllowed()) return true;

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await sleep(100);
      if (this.isAllowed()) return true;
    }
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Registry Service
// ---------------------------------------------------------------------------

const REGISTRY_BASE = 'https://registry.npmjs.org';

class RegistryService {
  private cache = new RegistryCache();
  private rateLimiter = new RateLimiter();

  /**
   * Fetch package metadata from npm registry.
   * Uses in-memory cache with TTL from config.
   * Respects rate limiting to avoid being banned.
   */
  async getPackageInfo(name: string): Promise<RegistryPackageInfo | null> {
    // Check cache first
    const cached = this.cache.get(name);
    if (cached) return cached;

    // Rate limit
    const allowed = await this.rateLimiter.waitForSlot();
    if (!allowed) {
      console.warn(`[npm-deps-checker] Rate limited, skipping fetch for "${name}"`);
      return null;
    }

    try {
      const data = await this.fetchJson<RegistryPackageInfo>(
        `${REGISTRY_BASE}/${encodeURIComponent(name).replace('%40', '@')}`
      );
      if (!data || !data.versions) return null;

      this.cache.set(name, data);
      return data;
    } catch (err) {
      console.error(`[npm-deps-checker] Failed to fetch "${name}":`, err);
      return null;
    }
  }

  /**
   * Get the latest version (dist-tag "latest") for a package.
   * Returns null if not found or error.
   */
  async getLatestVersion(name: string): Promise<string | null> {
    const info = await this.getPackageInfo(name);
    if (!info?.['dist-tags']) return null;
    return info['dist-tags'].latest ?? null;
  }

  /**
   * Check if a specific version is deprecated.
   * Returns the deprecation message, or null if not deprecated.
   */
  getDeprecation(info: RegistryPackageInfo, version: string): string | null {
    const versionData = info.versions?.[version];
    return versionData?.deprecated ?? null;
  }

  /** Clear the entire cache. */
  clearCache(): void {
    this.cache.clear();
  }

  // -----------------------------------------------------------------------
  // Private
  // -----------------------------------------------------------------------

  private fetchJson<T>(url: string): Promise<T> {
    return new Promise((resolve, reject) => {
      https.get(url, { headers: { Accept: 'application/json' } }, (res) => {
        // Handle redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          this.fetchJson<T>(res.headers.location).then(resolve).catch(reject);
          return;
        }

        if (res.statusCode !== 200) {
          reject(new Error(`Registry request failed: ${res.statusCode}`));
          return;
        }

        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body) as T);
          } catch (e) {
            reject(new Error('Failed to parse registry response'));
          }
        });
      }).on('error', reject);
    });
  }
}

export const registryService = new RegistryService();
