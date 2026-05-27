import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { registryService } from '../core/registry';
import { getConfig } from '../utils/config';
import { findDependencyAtPosition } from '../utils/files';
import { compareVersions } from '../utils/semver';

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
 * Shows: latest version, installed version, description, deprecation info.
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

    // Get registry info
    if (config.features.registryLookup) {
      const info = await registryService.getPackageInfo(depName);
      if (info) {
        const latest = info['dist-tags']?.latest;
        if (latest) {
          if (installedVersion) {
            const cmp = compareVersions(installedVersion, latest);
            if (cmp < 0) {
              markdown.appendMarkdown(`\n\n⬆️ **Latest:** \`${latest}\``);

              // Deprecation check for installed version
              const deprecation = registryService.getDeprecation(info, installedVersion);
              if (deprecation) {
                markdown.appendMarkdown('\n\n⚠️ **Deprecated:** ' + deprecation);
              }
            } else if (cmp === 0) {
              markdown.appendMarkdown('\n\n✅ **Up to date**');
            }
          } else {
            markdown.appendMarkdown(`\n\n⬆️ **Latest:** \`${latest}\``);
          }
        }

        if (info.description) {
          markdown.appendMarkdown(`\n\n${info.description}`);
        }

        if (info.homepage) {
          markdown.appendMarkdown(`\n\n🔗 [Homepage](${info.homepage})`);
        }

        if (info.repository?.url) {
          const repoUrl = info.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
          markdown.appendMarkdown(`\n\n📄 [Repository](${repoUrl})`);
        }

        // npm link
        markdown.appendMarkdown(`\n\n📋 [npm](https://www.npmjs.com/package/${depName})`);
      }
    }

    markdown.isTrusted = true;
    return new vscode.Hover(markdown);
  }
}
