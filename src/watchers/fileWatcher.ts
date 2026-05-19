import * as vscode from 'vscode';
import { DEBOUNCE_MS, PACKAGE_JSON_GLOB, PACKAGE_JSON_IGNORE } from '../constants';

export type WatchCallback = () => void;

/**
 * Watches for package.json changes and .git/HEAD changes (git branch switch).
 * Uses debounce to batch rapid events.
 */
export class FileWatcher {
  private pkgWatcher: vscode.FileSystemWatcher | undefined;
  private gitWatcher: vscode.FileSystemWatcher | undefined;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private onChange: WatchCallback;

  constructor(onChange: WatchCallback) {
    this.onChange = onChange;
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
    // Add separate watcher for changes (to handle content changes)
    this.pkgWatcher.onDidCreate(() => this.schedule());
    this.pkgWatcher.onDidChange(() => this.schedule());
    this.pkgWatcher.onDidDelete(() => this.schedule());

    // Watch .git/HEAD for branch switches
    const gitHeadPattern = new vscode.RelativePattern(
      vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file('.'),
      '.git/HEAD'
    );
    this.gitWatcher = vscode.workspace.createFileSystemWatcher(gitHeadPattern);
    this.gitWatcher.onDidChange(() => this.schedule());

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
      watcher.onDidChange(() => this.schedule());
    }
  }

  private schedule(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.onChange();
    }, DEBOUNCE_MS);
  }

  private disposeWatchers(): void {
    this.pkgWatcher?.dispose();
    this.gitWatcher?.dispose();
  }

  dispose(): void {
    this.disposeWatchers();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
  }
}
