import { DepMismatch } from '../types';

/**
 * Generates a stable hash key for a set of mismatches in a single file.
 * Two calls with the same mismatches (same deps, same versions) produce the same key.
 */
function hashMismatches(mismatches: DepMismatch[]): string {
  const normalized = mismatches
    .map(m => `${m.dependency.name}@${m.dependency.versionRange}:${m.installedVersion ?? '__missing__'}`)
    .sort();
  return normalized.join('|');
}

/**
 * Tracks the last notified mismatch state per file path.
 * If the same file is re-checked with an identical set of mismatches,
 * the notification is suppressed (deduplication).
 */
class NotificationStateManager {
  /** Map: filePath → hash of last notified mismatch set */
  private state = new Map<string, string>();

  /**
   * Check whether a notification for this set of mismatches should be shown.
   * Returns `true` if the state is new/changed (notification should be shown),
   * and updates the stored state.
   *
   * Returns `false` if the same mismatches were already notified (dedup).
   */
  shouldNotify(filePath: string, mismatches: DepMismatch[]): boolean {
    if (mismatches.length === 0) return false;

    const newHash = hashMismatches(mismatches);
    const prevHash = this.state.get(filePath);

    if (prevHash === newHash) {
      return false; // already notified for this exact state
    }

    this.state.set(filePath, newHash);
    return true;
  }

  /**
   * Mark a file as notified without checking for dedup.
   * Used for aggregated multi-file notifications.
   */
  markNotified(filePath: string, mismatches: DepMismatch[]): void {
    if (mismatches.length === 0) return;
    this.state.set(filePath, hashMismatches(mismatches));
  }

  /**
   * Remove stored state for a file (e.g. when it's closed).
   */
  clear(filePath: string): void {
    this.state.delete(filePath);
  }

  /**
   * Clear all stored notification states.
   */
  clearAll(): void {
    this.state.clear();
  }
}

export const notificationState = new NotificationStateManager();
