import * as path from 'path';
import * as vscode from 'vscode';
import { detectPackageManager, getInstallCommand } from '../utils/files';

/**
 * Find the package type from a URI string.
 */
function parsePackageJsonPath(filePath: string): { dir: string; pm: vscode.Terminal } {
  const dir = path.dirname(filePath);
  return { dir, pm: vscode.window.createTerminal({ name: `npm-deps: ${path.basename(dir)}` }) };
}

/**
 * Run `npm install` (or yarn/pnpm) for the directory containing the given package.json URI.
 * If no URI is provided, detect the workspace root.
 */
export function installDependenciesCommand(pkgUri?: vscode.Uri): void {
  let targetDir: string;

  if (pkgUri) {
    targetDir = path.dirname(pkgUri.fsPath);
  } else if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
    targetDir = vscode.workspace.workspaceFolders[0].uri.fsPath;
  } else {
    vscode.window.showErrorMessage('No workspace folder found.');
    return;
  }

  // Detect PM from the package.json in target dir
  const pkgJsonPath = path.join(targetDir, 'package.json');
  let pm = 'npm';
  try {
    const content = require('fs').readFileSync(pkgJsonPath, 'utf8');
    const pkg = JSON.parse(content);
    pm = detectPackageManager(targetDir, pkg);
  } catch {
    // default to npm
  }

  const cmd = getInstallCommand(targetDir, pm as any);
  const terminal = vscode.window.createTerminal({
    name: `npm-deps: ${path.basename(targetDir)}`,
    cwd: targetDir,
  });
  terminal.show();
  terminal.sendText(cmd);
}
