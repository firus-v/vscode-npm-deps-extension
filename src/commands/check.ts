import * as path from 'path';
import * as vscode from 'vscode';
import { checkAllPackageJson, checkOnePackageJson } from '../utils/files';
import { refreshDiagnosticsForDocument, runFullDiagnostics } from '../providers/diagnosticsProvider';
import { getConfig } from '../utils/config';
import { notificationState } from '../utils/notificationState';
import { DepMismatch } from '../types';
import { buildInstallCommand, detectPackageManagerByPath, getInstallCmd } from '../utils/installBuilder';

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

interface FileItem extends vscode.QuickPickItem {
  filePath: string;
}

/**
 * Show a quick pick dialog listing all package.json files with mismatches.
 * All items are pre-selected. Has "Install" and "Cancel" buttons.
 * Returns the selected file paths, or null if cancelled.
 */
async function showInstallSelectionDialog(
  files: Array<{ filePath: string; mismatchCount: number; relativePath: string }>
): Promise<string[] | null> {
  const quickPick = vscode.window.createQuickPick<FileItem>();
  quickPick.title = 'Install dependencies';
  quickPick.placeholder = 'Select package.json files to install';
  quickPick.canSelectMany = true;
  quickPick.ignoreFocusOut = true;

  const items: FileItem[] = files.map(f => ({
    label: f.relativePath,
    description: mismatchCountText(f.mismatchCount),
    filePath: f.filePath,
  }));
  quickPick.items = items;
  // Pre-select all
  quickPick.selectedItems = [...items];

  // Action buttons
  const installBtn: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('check'),
    tooltip: 'Install selected',
  };
  quickPick.buttons = [installBtn];

  return new Promise<string[] | null>((resolve) => {
    let resolved = false;

    function finish(selected: string[] | null): void {
      if (resolved) return;
      resolved = true;
      resolve(selected);
      quickPick.dispose();
    }

    quickPick.onDidTriggerButton((btn) => {
      if (btn === installBtn) {
        finish(quickPick.selectedItems.map(item => item.filePath));
      }
    });

    quickPick.onDidAccept(() => {
      const selected = quickPick.selectedItems.map(item => item.filePath);
      if (selected.length > 0) {
        finish(selected);
      }
      // If nothing selected, stay open — user can cancel with Escape
    });

    quickPick.onDidHide(() => {
      finish(null);
    });

    quickPick.show();
  });
}

/**
 * Run install commands for one or more package.json directories.
 * Uses a single terminal, running installs sequentially.
 */
async function installMultiple(pkgJsonPaths: string[]): Promise<void> {
  if (pkgJsonPaths.length === 0) return;

  // Detect shell: PowerShell needs ';' instead of '&&' and plain 'cd' (no '/d')
  const shell = vscode.env.shell.toLowerCase();
  const isPowerShell = shell.includes('powershell') || shell.includes('pwsh');

  let separator: string;
  let cdPrefix: string;

  if (isPowerShell) {
    separator = '; ';
    cdPrefix = 'cd'; // PowerShell handles cross-drive cd natively
  } else {
    separator = ' && ';
    cdPrefix = process.platform === 'win32' ? 'cd /d' : 'cd';
  }

  const fullCommand = buildInstallCommand(pkgJsonPaths, separator, cdPrefix);

  const terminal = vscode.window.createTerminal({
    name: 'npm-deps: install',
  });
  terminal.show();
  terminal.sendText(fullCommand);
}

/**
 * Show "View and Install" for multiple files → opens QuickPick dialog.
 */
async function handleMismatches(
  mismatchByFile: Map<string, DepMismatch[]>
): Promise<void> {
  const files: Array<{ filePath: string; mismatchCount: number; relativePath: string }> = [];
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
 * Single file → notification with title "Update dependencies",
 * path on second line, and PM-specific install button.
 */
async function showSingleMismatchNotification(
  filePath: string,
  mismatches: DepMismatch[]
): Promise<void> {
  const relPath = toRelativePath(filePath);
  const pm = detectPackageManagerByPath(filePath);
  const installLabel = `Run "${getInstallCmd(pm)}"`;

  const message = `Update dependencies from ${relPath}`;

  const action = await vscode.window.showWarningMessage(message, installLabel, 'Open file');
  if (action === installLabel) {
    await installMultiple([filePath]);
  } else if (action === 'Open file') {
    vscode.commands.executeCommand('extension.openDiagnosticFile', vscode.Uri.file(filePath));
  }
}

/**
 * Multiple files → notification with title "Update dependencies",
 * list of paths, and "View and install..." button.
 */
async function showMultiMismatchNotification(
  mismatchByFile: Map<string, DepMismatch[]>
): Promise<void> {
  const fileList = Array.from(mismatchByFile.keys()).map(fp => toRelativePath(fp));
  const message = `Update dependencies from ${fileList[0]} and ${fileList.length - 1} others`;

  const action = await vscode.window.showWarningMessage(message, 'View and install...');
  if (action === 'View and install...') {
    await handleMismatches(mismatchByFile);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Single file auto-check (on open, edit). Shows notification with "npm install".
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
 * Check all open documents (git branch switch, etc.).
 * Single file → "npm install". Multiple → "View and Install".
 */
export async function checkOpenDocumentsAndNotify(): Promise<void> {
  const mismatchByFile = new Map<string, DepMismatch[]>();

  for (const doc of vscode.workspace.textDocuments) {
    if (!doc.fileName.endsWith('package.json') || doc.uri.scheme !== 'file') continue;
    const result = await checkOnePackageJson(doc.uri);
    if (result.mismatches.length > 0) {
      mismatchByFile.set(doc.uri.fsPath, result.mismatches);
    }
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
    const allSame = Array.from(mismatchByFile.entries()).every(
      ([fp, ms]) => !notificationState.shouldNotify(fp, ms)
    );
    if (!allSame) {
      for (const [fp, ms] of mismatchByFile) {
        notificationState.markNotified(fp, ms);
      }
      await showMultiMismatchNotification(mismatchByFile);
    }
  }
}

/**
 * Check ALL package.json files in workspace on git branch switch.
 * Shows aggregated notification if mismatches found, silent diagnostics otherwise.
 */
export async function checkAllOnGitSwitch(): Promise<void> {
  const results = await checkAllPackageJson();
  await runFullDiagnostics();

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

  const config = getConfig();
  if (!config.showNotifications) return;

  if (mismatchByFile.size === 1) {
    const [filePath, mismatches] = mismatchByFile.entries().next().value!;
    if (notificationState.shouldNotify(filePath, mismatches)) {
      await showSingleMismatchNotification(filePath, mismatches);
    }
  } else if (mismatchByFile.size > 1) {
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
 * Manual "Check all" command. Single file → "npm install". Multiple → "View and Install".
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

  await runFullDiagnostics();

  if (mismatchByFile.size === 0) {
    vscode.window.showInformationMessage('All npm dependencies are up to date!');
  } else if (mismatchByFile.size === 1) {
    const [filePath, mismatches] = mismatchByFile.entries().next().value!;
    if (notificationState.shouldNotify(filePath, mismatches)) {
      await showSingleMismatchNotification(filePath, mismatches);
    }
  } else {
    for (const [fp, ms] of mismatchByFile) {
      notificationState.markNotified(fp, ms);
    }
    await showMultiMismatchNotification(mismatchByFile);
  }

  for (const e of allErrors) {
    vscode.window.showErrorMessage(`Error checking ${toRelativePath(e.path)}: ${e.err}`);
  }
}

export function clearNotificationState(filePath: string): void {
  notificationState.clear(filePath);
}
