import * as path from 'path';
import * as vscode from 'vscode';
import { checkAllPackageJson } from '../utils/files';
import { runFullDiagnostics } from '../providers/diagnosticsProvider';
import { DepMismatch } from '../types';

function toRelativePath(absPath: string): string {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!root) return absPath;
  const rel = path.relative(root, absPath);
  return rel.startsWith('.') ? rel : `.${path.sep}${rel}`;
}

/**
 * Check all package.json files and show notifications.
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

  // Show notification
  if (allMismatches.length === 0) {
    vscode.window.showInformationMessage('All npm dependencies are up to date!');
  } else {
    const mismatchByFile = new Map<string, DepMismatch[]>();
    for (const m of allMismatches) {
      const arr = mismatchByFile.get(m.packageJsonPath) ?? [];
      arr.push(m);
      mismatchByFile.set(m.packageJsonPath, arr);
    }

    // Show one notification per file with issues
    for (const [filePath, mismatches] of mismatchByFile) {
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
    }
  }

  if (allErrors.length > 0) {
    for (const e of allErrors) {
      vscode.window.showErrorMessage(`Error checking ${toRelativePath(e.path)}: ${e.err}`);
    }
  }
}
