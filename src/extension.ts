import * as vscode from 'vscode';
import { COMMANDS } from './constants';
import { FileWatcher } from './watchers/fileWatcher';
import { runFullDiagnostics, getDiagnosticCollection } from './providers/diagnosticsProvider';
import { DepsCodeActionProvider } from './providers/codeActionProvider';
import { DepsHoverProvider } from './providers/hoverProvider';
import { checkAndNotify, checkAllOnGitSwitch, checkDependenciesCommand, checkOpenDocumentsAndNotify, clearNotificationState } from './commands/check';
import { installDependenciesCommand } from './commands/install';
import { openDiagnosticFileCommand } from './commands/openFile';
import { getConfig, onConfigChange } from './utils/config';
import { notificationState } from './utils/notificationState';

let fileWatcher: FileWatcher | undefined;

// Per-document debounce timers for edit events
const editTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Per-document debounce timers for open events
const openTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Periodic check interval
let periodicInterval: ReturnType<typeof setInterval> | undefined;

/**
 * Clear per-document timers for a given file path.
 */
function clearDocTimers(fsPath: string): void {
  const editTimer = editTimers.get(fsPath);
  if (editTimer) {
    clearTimeout(editTimer);
    editTimers.delete(fsPath);
  }
  const openTimer = openTimers.get(fsPath);
  if (openTimer) {
    clearTimeout(openTimer);
    openTimers.delete(fsPath);
  }
}

/**
 * Clear ALL per-document timers and notification state.
 */
function clearAllDocTimers(): void {
  for (const t of editTimers.values()) clearTimeout(t);
  editTimers.clear();
  for (const t of openTimers.values()) clearTimeout(t);
  openTimers.clear();
  notificationState.clearAll();
}

/**
 * Run check + notify for all visible package.json editors.
 * Used by periodic interval.
 */
async function checkVisibleDocuments(): Promise<void> {
  const config = getConfig();
  if (!config.enabled || !config.periodicCheckEnabled) return;

  const seen = new Set<string>();
  for (const editor of vscode.window.visibleTextEditors) {
    const doc = editor.document;
    if (doc.fileName.endsWith('package.json') && doc.uri.scheme === 'file') {
      const key = doc.uri.fsPath;
      if (!seen.has(key)) {
        seen.add(key);
        await checkAndNotify(doc.uri);
      }
    }
  }
}

/**
 * Start or restart the periodic check interval using current config.
 */
function restartPeriodicInterval(): void {
  if (periodicInterval) {
    clearInterval(periodicInterval);
    periodicInterval = undefined;
  }

  const config = getConfig();
  if (config.enabled && config.periodicCheckEnabled) {
    periodicInterval = setInterval(() => {
      checkVisibleDocuments();
    }, config.periodicCheckIntervalMs);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  console.log('[npm-deps-checker] Activating...');
  const config = getConfig();

  // --- Register commands (always available, even when disabled) ---
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.CHECK_DEPS, checkDependenciesCommand)
  );
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.INSTALL_DEPS, (uri?: vscode.Uri) => {
      installDependenciesCommand(uri);
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.OPEN_DIAGNOSTIC_FILE, (uri?: vscode.Uri) => {
      openDiagnosticFileCommand(uri);
    })
  );

  // --- Register code action provider for package.json ---
  const codeActionProvider = vscode.languages.registerCodeActionsProvider(
    { pattern: '**/package.json' },
    new DepsCodeActionProvider(),
    { providedCodeActionKinds: DepsCodeActionProvider.providedCodeActionKinds }
  );
  context.subscriptions.push(codeActionProvider);

  // --- Register hover provider (conditional on feature flag) ---
  if (config.features.hoverInfo) {
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(
        { pattern: '**/package.json' },
        new DepsHoverProvider()
      )
    );
  }

  // --- Register diagnostic collection ---
  context.subscriptions.push(getDiagnosticCollection());

  // --- File OPEN: check + notify (debounced, configurable) ---
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (!doc.fileName.endsWith('package.json') || doc.uri.scheme !== 'file') return;

      const config = getConfig();
      if (!config.enabled || !config.checkOnFileOpen) return;

      const key = doc.uri.fsPath;
      const existing = openTimers.get(key);
      if (existing) clearTimeout(existing);

      openTimers.set(key, setTimeout(async () => {
        openTimers.delete(key);
        await checkAndNotify(doc.uri);
      }, config.openDebounceMs));
    })
  );

  // --- File EDIT: check + notify (debounced 5s per document, configurable) ---
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (!event.document.fileName.endsWith('package.json') || event.document.uri.scheme !== 'file') return;

      const config = getConfig();
      if (!config.enabled || !config.checkOnFileEdit) return;

      const key = event.document.uri.fsPath;
      const existing = editTimers.get(key);
      if (existing) clearTimeout(existing);

      editTimers.set(key, setTimeout(async () => {
        editTimers.delete(key);
        await checkAndNotify(event.document.uri);
      }, config.editDebounceMs));
    })
  );

  // --- File CLOSE: clean up timers ---
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc.fileName.endsWith('package.json') && doc.uri.scheme === 'file') {
        clearDocTimers(doc.uri.fsPath);
        clearNotificationState(doc.uri.fsPath);
      }
    })
  );

  // --- Set up file watcher ---
  fileWatcher = new FileWatcher(
    // Package.json / lock file changes on disk → silent diagnostics update
    async () => {
      await runFullDiagnostics();
    },
    // Git HEAD change (branch switch) → check ALL package.json files
    async () => {
      const config = getConfig();
      if (config.enabled && config.checkOnGitSwitch) {
        await checkAllOnGitSwitch();
      }
    }
  );
  fileWatcher.start();
  context.subscriptions.push(fileWatcher);

  // --- Periodic check for visible package.json files ---
  restartPeriodicInterval();
  context.subscriptions.push({ dispose: () => { if (periodicInterval) clearInterval(periodicInterval); } });

  // --- Listen for config changes to restart timers ---
  context.subscriptions.push(
    onConfigChange(() => {
      clearAllDocTimers();
      restartPeriodicInterval();
    })
  );

  // --- Run initial check (silent, no "All up to date") ---
  setTimeout(async () => {
    await runFullDiagnostics();

    const config = getConfig();
    if (config.enabled) {
      await checkOpenDocumentsAndNotify();
    }
  }, 2000);

  console.log('[npm-deps-checker] Activated.');
}

export function deactivate(): void {
  fileWatcher?.dispose();
  clearAllDocTimers();
  if (periodicInterval) {
    clearInterval(periodicInterval);
    periodicInterval = undefined;
  }
}
