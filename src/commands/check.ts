import * as path from 'path';
import * as vscode from 'vscode';
import { checkAllPackageJson, checkOnePackageJson } from '../utils/files';
import { refreshDiagnosticsForDocument, runFullDiagnostics } from '../providers/diagnosticsProvider';
import { getConfig } from '../utils/config';
import { notificationState } from '../utils/notificationState';
import { DepMismatch } from '../types';

function toRelativePath(absPath: string): string {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) return absPath;
  const rel = path.relative(root, absPath);
  return rel.startsWith('.') ? rel : `.${path.sep}${rel}`;
}

/**
 * Show warning notification for mismatches in a single file.
 * Returns true if notification was shown (i.e. there were mismatches).
 */
async function showMismatchNotification(
  filePath: string,
  mismatches: DepMismatch[]
): Promise<boolean> {
  if (mismatches.length === 0) return false;

  const shortName = mismatches[0].dependency.name;
  const count = mismatches.length;
  const relPath = toRelativePath(filePath);
  const message = count === 1
    ? `[npm-deps] Package "${shortName}" version mismatch in ${relPath}`
    : `[npm-deps] ${count} packages have version mismatches in ${relPath} (e.g. "${shortName}")`;

  const installAction = await vscode.window.showWarningMessage(
    message,
    'Install dependencies',
    'Open file'
  );

  if (installAction === 'Install dependencies') {
    vscode.commands.executeCommand('extension.installNpmDeps', vscode.Uri.file(filePath));
  } else if (installAction === 'Open file') {
    vscode.commands.executeCommand('extension.openDiagnosticFile', vscode.Uri.file(filePath));
  }

  return true;
}

/**
 * Show error notification for a file.
 */
async function showErrorNotification(filePath: string, err: string): Promise<void> {
  vscode.window.showErrorMessage(`Error checking ${toRelativePath(filePath)}: ${err}`);
}

/**
 * Check a single package.json and show notification only if there are mismatches.
 * Does NOT show "All up to date" — used for automatic checks.
 * Respects `showNotifications` config and uses dedup via notificationState.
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

  // Show notification only on mismatches, respecting settings and dedup
  const config = getConfig();
  if (config.showNotifications && result.mismatches.length > 0) {
    if (notificationState.shouldNotify(uri.fsPath, result.mismatches)) {
      await showMismatchNotification(uri.fsPath, result.mismatches);
    }
  }

  for (const err of result.errors) {
    await showErrorNotification(uri.fsPath, err);
  }
}

/**
 * Check all currently open package.json documents and show notifications
 * only for those with mismatches. Used on git branch switch.
 */
export async function checkOpenDocumentsAndNotify(): Promise<void> {
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.fileName.endsWith('package.json') && doc.uri.scheme === 'file') {
      await checkAndNotify(doc.uri);
    }
  }
}

/**
 * Check all package.json files and show notifications with dedup.
 * Shows "All up to date" when no mismatches — used for manual command.
 */
export async function checkDependenciesCommand(): Promise<void> {
  const results = await checkAllPackageJson();
  const allMismatches: DepMismatch[] = [];
  const allErrors: { path: string; err: string }[] = [];

  for (const r of results) {
    allMismatches.push(...r.mismatches);
    for (const err of r.errors) {
      allErrors.push({ path: r.packageJsonPath, err });
    }
  }

  // Update diagnostics
  await runFullDiagnostics();

  // Show notifications
  if (allMismatches.length === 0) {
    vscode.window.showInformationMessage('All npm dependencies are up to date!');
  } else {
    const mismatchByFile = new Map<string, DepMismatch[]>();
    for (const m of allMismatches) {
      const arr = mismatchByFile.get(m.packageJsonPath) ?? [];
      arr.push(m);
      mismatchByFile.set(m.packageJsonPath, arr);
    }

    for (const [filePath, mismatches] of mismatchByFile) {
      if (notificationState.shouldNotify(filePath, mismatches)) {
        await showMismatchNotification(filePath, mismatches);
      }
    }
  }

  if (allErrors.length > 0) {
    for (const e of allErrors) {
      await showErrorNotification(e.path, e.err);
    }
  }
}

/**
 * Clear notification state for a file (e.g. on close).
 */
export function clearNotificationState(filePath: string): void {
  notificationState.clear(filePath);
}
