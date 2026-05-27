import * as path from 'path';
import * as vscode from 'vscode';
import { checkAllPackageJson, checkOnePackageJson, detectPackageManager, getInstallCommand } from '../utils/files';
import { refreshDiagnosticsForDocument, runFullDiagnostics } from '../providers/diagnosticsProvider';
import { getConfig } from '../utils/config';
import { notificationState } from '../utils/notificationState';
import { DepMismatch } from '../types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toRelativePath(absPath: string): string {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) return absPath;
  const rel = path.relative(root, absPath);
  return rel.startsWith('.') ? rel : `.${path.sep}${rel}`;
}

function mismatchCountText(count: number): string {
  if (count === 1) return '1 mismatch';
  return `${count} mismatches`;
}

// ---------------------------------------------------------------------------
// QuickPick dialog: select package.json files to install
// ---------------------------------------------------------------------------

interface SelectablePkg {
  filePath: string;
  mismatchCount: number;
  relativePath: string;
}

/**
 * Show a quick pick dialog listing all package.json files with mismatches.
 * All items are pre-selected. User can unselect some.
 * Buttons: "Install" (confirm with selected), "Cancel".
 * Returns the selected file paths, or null if cancelled.
 */
async function showInstallSelectionDialog(
  files: SelectablePkg[]
): Promise<string[] | null> {
  const quickPick = vscode.window.createQuickPick<vscode.QuickPickItem & { filePath: string }>();
  quickPick.title = 'Install dependencies';
  quickPick.placeholder = 'Select package.json files to install';
  quickPick.canSelectMany = true;
  quickPick.ignoreFocusOut = true;

  quickPick.items = files.map(f => ({
    label: f.relativePath,
    description: mismatchCountText(f.mismatchCount),
    filePath: f.filePath,
    picked: true, // pre-selected by default
  }));

  return new Promise<string[] | null>((resolve) => {
    quickPick.onDidAccept(() => {
      const selected = quickPick.selectedItems.map(item => item.filePath);
      quickPick.dispose();
      resolve(selected);
    });

    quickPick.onDidHide(() => {
      quickPick.dispose();
      resolve(null);
    });

    quickPick.show();
  });
}

/**
 * Run install commands for multiple package.json directories.
 * Opens a separate terminal tab for each.
 */
async function installMultiple(pkgJsonPaths: string[]): Promise<void> {
  for (const filePath of pkgJsonPaths) {
    const dir = path.dirname(filePath);
    let pm = 'npm';
    try {
      const content = require('fs').readFileSync(filePath, 'utf8');
      const pkg = JSON.parse(content);
      pm = detectPackageManager(dir, pkg);
    } catch { /* default npm */ }

    const cmd = getInstallCommand(dir, pm as any);
    const terminal = vscode.window.createTerminal({
      name: `npm-deps: ${path.basename(dir)}`,
      cwd: dir,
    });
    terminal.show();
    terminal.sendText(cmd);
  }
}

/**
 * Show "View and Install" if there are multiple files, or "Install" for single file.
 * Then opens the QuickPick dialog.
 */
async function handleMismatches(
  mismatchByFile: Map<string, DepMismatch[]>
): Promise<void> {
  const files: SelectablePkg[] = [];
  for (const [filePath, mismatches] of mismatchByFile) {
    files.push({
      filePath,
      mismatchCount: mismatches.length,
      relativePath: toRelativePath(filePath),
    });
  }

  const selectedFiles = await showInstallSelectionDialog(files);
  if (selectedFiles && selectedFiles.length > 0) {
    await installMultiple(selectedFiles);
  }
}

// ---------------------------------------------------------------------------
// Notification helpers
// ---------------------------------------------------------------------------

/**
 * Show a single-file notification with "View and Install" and "Open file".
 */
async function showSingleMismatchNotification(
  filePath: string,
  mismatches: DepMismatch[]
): Promise<void> {
  const count = mismatches.length;
  const relPath = toRelativePath(filePath);
  const message = `[npm-deps] ${mismatchCountText(count)} in ${relPath}`;

  const action = await vscode.window.showWarningMessage(message, 'View and Install', 'Open file');
  if (action === 'View and Install') {
    const mbm = new Map<string, DepMismatch[]>();
    mbm.set(filePath, mismatches);
    await handleMismatches(mbm);
  } else if (action === 'Open file') {
    vscode.commands.executeCommand('extension.openDiagnosticFile', vscode.Uri.file(filePath));
  }
}

/**
 * Show an aggregated notification for multiple files.
 */
async function showMultiMismatchNotification(
  mismatchByFile: Map<string, DepMismatch[]>
): Promise<void> {
  const totalFiles = mismatchByFile.size;
  const totalMismatches = Array.from(mismatchByFile.values()).reduce((s, m) => s + m.length, 0);
  const message = `[npm-deps] ${totalMismatches} mismatches across ${totalFiles} package.json files`;

  const action = await vscode.window.showWarningMessage(message, 'View and Install');
  if (action === 'View and Install') {
    await handleMismatches(mismatchByFile);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show a notification if there are mismatches and dedup is OK.
 * For single file auto-checks (open, edit).
 */
export async function checkAndNotify(uri: vscode.Uri): Promise<void> {
  const result = await checkOnePackageJson(uri);

  // Update diagnostics
  const doc = vscode.workspace.textDocuments.find(
    d => d.uri.fsPath === uri.fsPath && d.uri.scheme === 'file'
  );
  if (doc) {
    await refreshDiagnosticsForDocument(doc);
  }

  // Show notification
  const config = getConfig();
  if (config.showNotifications && result.mismatches.length > 0) {
    if (notificationState.shouldNotify(uri.fsPath, result.mismatches)) {
      await showSingleMismatchNotification(uri.fsPath, result.mismatches);
    }
  }

  for (const err of result.errors) {
    vscode.window.showErrorMessage(`Error checking ${toRelativePath(uri.fsPath)}: ${err}`);
  }
}

/**
 * Check all open package.json documents.
 * If multiple files have mismatches, show ONE aggregated notification.
 * Used on git branch switch.
 */
export async function checkOpenDocumentsAndNotify(): Promise<void> {
  const mismatchByFile = new Map<string, DepMismatch[]>();

  for (const doc of vscode.workspace.textDocuments) {
    if (!doc.fileName.endsWith('package.json') || doc.uri.scheme !== 'file') continue;
    const result = await checkOnePackageJson(doc.uri);
    if (result.mismatches.length > 0) {
      mismatchByFile.set(doc.uri.fsPath, result.mismatches);
    }
    // Update diagnostics regardless
    await refreshDiagnosticsForDocument(doc);
  }

  const config = getConfig();
  if (!config.showNotifications || mismatchByFile.size === 0) return;

  if (mismatchByFile.size === 1) {
    const [filePath, mismatches] = mismatchByFile.entries().next().value!;
    if (notificationState.shouldNotify(filePath, mismatches)) {
      await showSingleMismatchNotification(filePath, mismatches);
    }
  } else {
    // Aggregate: dedup only if ALL files have the same hash as before
    const allSame = Array.from(mismatchByFile.entries()).every(
      ([fp, ms]) => !notificationState.shouldNotify(fp, ms)
    );
    if (!allSame) {
      // Mark all as notified
      for (const [fp, ms] of mismatchByFile) {
        notificationState.markNotified(fp, ms);
      }
      await showMultiMismatchNotification(mismatchByFile);
    }
  }
}

/**
 * Check ALL package.json in workspace. Shows aggregated "All up to date" or
 * aggregated notification for multiple files. Used by manual command.
 */
export async function checkDependenciesCommand(): Promise<void> {
  const results = await checkAllPackageJson();

  const mismatchByFile = new Map<string, DepMismatch[]>();
  const allErrors: { path: string; err: string }[] = [];

  for (const r of results) {
    if (r.mismatches.length > 0) {
      mismatchByFile.set(r.packageJsonPath, r.mismatches);
    }
    for (const err of r.errors) {
      allErrors.push({ path: r.packageJsonPath, err });
    }
  }

  // Update diagnostics
  await runFullDiagnostics();

  // Show notifications
  if (mismatchByFile.size === 0) {
    vscode.window.showInformationMessage('All npm dependencies are up to date!');
  } else if (mismatchByFile.size === 1) {
    const [filePath, mismatches] = mismatchByFile.entries().next().value!;
    if (notificationState.shouldNotify(filePath, mismatches)) {
      await showSingleMismatchNotification(filePath, mismatches);
    }
  } else {
    // Aggregated notification for multiple files
    for (const [fp, ms] of mismatchByFile) {
      notificationState.markNotified(fp, ms);
    }
    await showMultiMismatchNotification(mismatchByFile);
  }
  for (const e of allErrors) {
    vscode.window.showErrorMessage(`Error checking ${toRelativePath(e.path)}: ${e.err}`);
  }
}

/**
 * Clear notification state for a file (e.g. on close).
 */
export function clearNotificationState(filePath: string): void {
  notificationState.clear(filePath);
}
