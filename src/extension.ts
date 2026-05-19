import * as vscode from 'vscode';
import { COMMANDS } from './constants';
import { FileWatcher } from './watchers/fileWatcher';
import { refreshDiagnosticsForDocument, runFullDiagnostics, getDiagnosticCollection } from './providers/diagnosticsProvider';
import { DepsCodeActionProvider } from './providers/codeActionProvider';
import { checkDependenciesCommand } from './commands/check';
import { installDependenciesCommand } from './commands/install';
import { openDiagnosticFileCommand } from './commands/openFile';

let fileWatcher: FileWatcher | undefined;

export function activate(context: vscode.ExtensionContext): void {
  console.log('[npm-deps-checker] Activating...');

  // --- Register commands ---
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

  // --- Register diagnostic collection ---
  context.subscriptions.push(getDiagnosticCollection());

  // --- Listen for document open/change to refresh diagnostics ---
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(async (doc) => {
      if (doc.fileName.endsWith('package.json')) {
        await refreshDiagnosticsForDocument(doc);
      }
    })
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(async (event) => {
      if (event.document.fileName.endsWith('package.json')) {
        await refreshDiagnosticsForDocument(event.document);
      }
    })
  );

  // --- Set up file watcher (package.json changes, git HEAD) ---
  fileWatcher = new FileWatcher(async () => {
    await runFullDiagnostics();
  });
  fileWatcher.start();
  context.subscriptions.push(fileWatcher);

  // --- Run initial check ---
  setTimeout(async () => {
    await runFullDiagnostics();

    // If mismatches found, show notification
    await checkDependenciesCommand();
  }, 2000);

  console.log('[npm-deps-checker] Activated.');
}

export function deactivate(): void {
  fileWatcher?.dispose();
}
