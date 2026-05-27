import * as vscode from 'vscode';
import { registryService } from '../core/registry';
import { getConfig } from '../utils/config';
import { findDependencyAtPosition } from '../utils/files';

/**
 * Completion provider for package.json version fields.
 * When editing a dependency version, suggests versions from the npm registry.
 */
export class DepsCompletionProvider implements vscode.CompletionItemProvider {
  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    _token: vscode.CancellationToken,
    _context: vscode.CompletionContext
  ): Promise<vscode.CompletionItem[] | null> {
    if (!document.fileName.endsWith('package.json')) return null;

    const config = getConfig();
    if (!config.enabled || !config.features.versionCompletion || !config.features.registryLookup) {
      return null;
    }

    // Only trigger after `: "` or `": ` — i.e. when entering a version value
    const lineText = document.lineAt(position.line).text;
    const textBeforeCursor = lineText.substring(0, position.character);

    // Check if we're inside a version value (after colon and quote)
    const versionValueMatch = textBeforeCursor.match(/:\s*"([^"]*)$/);
    if (!versionValueMatch) return null;

    // Find the dependency name on this line
    const depName = findDependencyAtPosition(document, position);
    if (!depName) return null;

    // Fetch package info from registry
    const info = await registryService.getPackageInfo(depName);
    if (!info?.versions) return null;

    const items: vscode.CompletionItem[] = [];

    // dist-tags (latest, next, etc.)
    for (const [tag, version] of Object.entries(info['dist-tags'] ?? {})) {
      const item = new vscode.CompletionItem(tag, vscode.CompletionItemKind.Constant);
      item.detail = `${version} (${tag})`;
      item.insertText = version;
      item.documentation = `Tag "${tag}" → v${version}`;
      item.sortText = `0_${tag}`; // dist-tags first
      items.push(item);
    }

    // Add some recent versions (limit to 20)
    const versionKeys = Object.keys(info.versions).sort(compareSemver).reverse().slice(0, 20);
    for (const version of versionKeys) {
      const versionData = info.versions[version];
      const item = new vscode.CompletionItem(version, vscode.CompletionItemKind.Value);
      item.detail = version;
      item.insertText = version;
      item.sortText = `1_${version}`;

      if (versionData?.deprecated) {
        item.detail += ` (deprecated: ${versionData.deprecated})`;
        item.tags = [vscode.CompletionItemTag.Deprecated];
      }

      items.push(item);
    }

    return items;
  }
}

/**
 * Simple semver sort helper (newest first).
 */
function compareSemver(a: string, b: string): number {
  const pa = a.match(/^(\d+)\.(\d+)\.(\d+)/);
  const pb = b.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) {
    const na = parseInt(pa[i], 10);
    const nb = parseInt(pb[i], 10);
    if (na !== nb) return na - nb;
  }
  return 0;
}
