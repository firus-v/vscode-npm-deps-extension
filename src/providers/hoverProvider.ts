import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { getConfig } from '../utils/config';
import { findDependencyAtPosition } from '../utils/files';

/**
 * Get installed version from node_modules.
 */
function getInstalledVersion(pkgJsonFsPath: string, depName: string): string | null {
  const pkgDir = path.dirname(pkgJsonFsPath);
  const pkgPath = path.join(pkgDir, 'node_modules', depName, 'package.json');
  try {
    const content = fs.readFileSync(pkgPath, 'utf8');
    const pkg = JSON.parse(content);
    return pkg.version ?? null;
  } catch {
    return null;
  }
}

/**
 * Hover provider for package.json files.
 * Shows: installed version for a dependency.
 */
export class DepsHoverProvider implements vscode.HoverProvider {
  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    _token: vscode.CancellationToken
  ): Promise<vscode.Hover | null> {
    if (!document.fileName.endsWith('package.json')) return null;

    const config = getConfig();
    if (!config.enabled || !config.features.hoverInfo) return null;

    // Find dependency name at the given position
    const depName = findDependencyAtPosition(document, position);
    if (!depName) return null;

    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**\`${depName}\`**`);

    // Get installed version
    const installedVersion = getInstalledVersion(document.uri.fsPath, depName);
    if (installedVersion) {
      markdown.appendMarkdown(`\n\n📦 **Installed:** \`${installedVersion}\``);
    } else {
      markdown.appendMarkdown('\n\n📦 **Not installed**');
    }

    markdown.isTrusted = true;
    return new vscode.Hover(markdown);
  }
}
