import * as vscode from 'vscode';
import { DEBOUNCE_MS, PACKAGE_JSON_GLOB } from '../constants';

export type WatchCallback = () => void;

/**
 * Watches for:
 * - package.json file system changes (create/change/delete) — triggers onPkgChange
 * - .git/HEAD changes (git branch switch) — triggers onGitHeadChange
 * - lock file changes (package-lock.json, yarn.lock, pnpm-lock.yaml) — triggers onPkgChange
 * Uses debounce to batch rapid events.
 */
export class FileWatcher {
  private pkgWatcher: vscode.FileSystemWatcher | undefined;
  private gitWatcher: vscode.FileSystemWatcher | undefined;
  private lockWatchers: vscode.FileSystemWatcher[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private gitDebounceTimer: ReturnType<typeof setTimeout> | undefined;
  private onPkgChange: WatchCallback;
  private onGitHeadChange?: WatchCallback;

  constructor(onPkgChange: WatchCallback, onGitHeadChange?: WatchCallback) {
    this.onPkgChange = onPkgChange;
    this.onGitHeadChange = onGitHeadChange;
  }

  start(): void {
    this.disposeWatchers();

    // Watch all package.json files
    this.pkgWatcher = vscode.workspace.createFileSystemWatcher(
      PACKAGE_JSON_GLOB,
      false, // watchCreate
      false, // watchChange
      false  // watchDelete
    );
    this.pkgWatcher.onDidCreate(() => this.schedulePkg());
    this.pkgWatcher.onDidChange(() => this.schedulePkg());
    this.pkgWatcher.onDidDelete(() => this.schedulePkg());

    // Watch .git/HEAD for branch switches
    const gitHeadPattern = new vscode.RelativePattern(
      vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file('.'),
      '.git/HEAD'
    );
    this.gitWatcher = vscode.workspace.createFileSystemWatcher(gitHeadPattern);
    this.gitWatcher.onDidChange(() => this.scheduleGit());

    // Watch lock files for cache invalidation triggers
    this.watchLockFiles();
  }

  private watchLockFiles(): void {
    const lockPatterns = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'];
    for (const pattern of lockPatterns) {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(
          vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file('.'),
          `**/${pattern}`
        ),
        false, true, false
      );
      watcher.onDidChange(() => this.schedulePkg());
      this.lockWatchers.push(watcher);
    }
  }

  private schedulePkg(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.onPkgChange();
    }, DEBOUNCE_MS);
  }

  private scheduleGit(): void {
    if (this.gitDebounceTimer) {
      clearTimeout(this.gitDebounceTimer);
    }
    this.gitDebounceTimer = setTimeout(() => {
      this.onGitHeadChange?.();
    }, DEBOUNCE_MS);
  }

  private disposeWatchers(): void {
    this.pkgWatcher?.dispose();
    this.gitWatcher?.dispose();
    for (const w of this.lockWatchers) {
      w.dispose();
    }
    this.lockWatchers = [];
  }

  dispose(): void {
    this.disposeWatchers();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    if (this.gitDebounceTimer) {
      clearTimeout(this.gitDebounceTimer);
    }
  }
}
