import * as vscode from 'vscode';
import { COMMANDS } from './constants';
import { FileWatcher } from './watchers/fileWatcher';
import { runFullDiagnostics, getDiagnosticCollection } from './providers/diagnosticsProvider';
import { DepsCodeActionProvider } from './providers/codeActionProvider';
import { DepsHoverProvider } from './providers/hoverProvider';
import { DepsCompletionProvider } from './providers/completionProvider';
import { activateDecorationProvider } from './providers/decorationProvider';
import { checkAndNotify, checkDependenciesCommand, checkOpenDocumentsAndNotify, clearNotificationState } from './commands/check';
import { installDependenciesCommand } from './commands/install';
import { openDiagnosticFileCommand } from './commands/openFile';
import { getConfig, onConfigChange } from './utils/config';
import { notificationState } from './utils/notificationState';
import { registryService } from './core/registry';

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
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.UPDATE_DEPENDENCY, async (uri?: vscode.Uri, depName?: string) => {
      await updateDependencyCommand(uri, depName);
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

  // --- Register completion provider (conditional on feature flag) ---
  if (config.features.versionCompletion && config.features.registryLookup) {
    context.subscriptions.push(
      vscode.languages.registerCompletionItemProvider(
        { pattern: '**/package.json' },
        new DepsCompletionProvider(),
        '"' // Trigger on quote character
      )
    );
  }

  // --- Activate decoration provider (conditional on feature flag) ---
  if (config.features.inlineDecorations && config.features.registryLookup) {
    context.subscriptions.push(activateDecorationProvider());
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
    // Git HEAD change (branch switch) → check + notify for open documents
    async () => {
      const config = getConfig();
      if (config.enabled && config.checkOnGitSwitch) {
        await checkOpenDocumentsAndNotify();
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

/**
 * Update a dependency to its latest version from the npm registry.
 */
async function updateDependencyCommand(uri?: vscode.Uri, depName?: string): Promise<void> {
  if (!uri || !depName) {
    vscode.window.showErrorMessage('No dependency selected for update.');
    return;
  }

  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc);

  const latestVersion = await registryService.getLatestVersion(depName);
  if (!latestVersion) {
    vscode.window.showErrorMessage(`Could not fetch latest version for "${depName}".`);
    return;
  }

  // Build the workspace edit to replace the version string
  const edit = new vscode.WorkspaceEdit();
  const text = doc.getText();
  const lines = text.split('\n');

  const escaped = depName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const depRegex = new RegExp(`("${escaped}"\\s*:\\s*")[^"]*(")`);

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(depRegex);
    if (match) {
      // Replace the version between the quotes
      const line = lines[i];
      const quoteStart = line.indexOf('"', line.indexOf(`"${depName}"`) + depName.length + 2);
      if (quoteStart < 0) continue;
      const valueStart = quoteStart + 1;
      const quoteEnd = line.indexOf('"', valueStart);
      if (quoteEnd < 0) continue;

      const range = new vscode.Range(i, valueStart, i, quoteEnd);
      edit.replace(uri, range, latestVersion);
      break;
    }
  }

  const applied = await vscode.workspace.applyEdit(edit);
  if (applied) {
    vscode.window.showInformationMessage(`Updated "${depName}" to v${latestVersion}`);
  } else {
    vscode.window.showErrorMessage(`Failed to update "${depName}".`);
  }
}

export function deactivate(): void {
  fileWatcher?.dispose();
  clearAllDocTimers();
  if (periodicInterval) {
    clearInterval(periodicInterval);
    periodicInterval = undefined;
  }
}
