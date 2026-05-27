import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { readPackageJson } from '../utils/files';
import { registryService } from '../core/registry';
import { getConfig } from '../utils/config';
import { PackageUpdateInfo, UpdateType } from '../types';
import { compareVersions } from '../utils/semver';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getUpdateType(current: string, latest: string): UpdateType {
  const curParts = current.match(/^(\d+)\.(\d+)\.(\d+)/);
  const latParts = latest.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!curParts || !latParts) return 'unknown';
  if (curParts[1] !== latParts[1]) return 'major';
  if (curParts[2] !== latParts[2]) return 'minor';
  if (curParts[3] !== latParts[3]) return 'patch';
  return 'unknown';
}

function getUpdateLabel(update: PackageUpdateInfo): string {
  const prefix: Record<UpdateType, string> = {
    patch: '↑',
    minor: '↑',
    major: '⚠',
    unknown: '→',
  };
  return `${prefix[update.updateType]} ${update.latestVersion}`;
}

function getColorForType(updateType: UpdateType): string {
  const colors: Record<UpdateType, string> = {
    patch: '#4caf50',
    minor: '#ff9800',
    major: '#f44336',
    unknown: '#9e9e9e',
  };
  return colors[updateType];
}

/**
 * Find line index of a dependency `"name":` in the document.
 */
function findDependencyLine(lines: string[], depName: string): number {
  const escaped = depName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`"\\s*${escaped}\\s*"\\s*:`);
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) return i;
  }
  return -1;
}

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

// ---------------------------------------------------------------------------
// Decoration type (one type for all, content set per-range)
// ---------------------------------------------------------------------------

let decorationType: vscode.TextEditorDecorationType | undefined;

function getOrCreateDecorationType(): vscode.TextEditorDecorationType {
  if (!decorationType) {
    decorationType = vscode.window.createTextEditorDecorationType({
      after: {
        margin: '0 0 0 1.5em',
        fontWeight: 'normal',
      },
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    });
  }
  return decorationType;
}

function disposeDecorationType(): void {
  if (decorationType) {
    decorationType.dispose();
    decorationType = undefined;
  }
}

// ---------------------------------------------------------------------------
// Main update function
// ---------------------------------------------------------------------------

/**
 * Update decorations in the given editor showing available updates.
 */
export async function updateDecorations(editor: vscode.TextEditor): Promise<void> {
  const doc = editor.document;
  if (!doc.fileName.endsWith('package.json') || doc.uri.scheme !== 'file') return;

  const config = getConfig();
  if (!config.enabled || !config.features.inlineDecorations || !config.features.registryLookup) {
    editor.setDecorations(getOrCreateDecorationType(), []);
    return;
  }

  const pkgInfo = await readPackageJson(doc.uri);
  if (!pkgInfo) {
    editor.setDecorations(getOrCreateDecorationType(), []);
    return;
  }

  const text = doc.getText();
  const lines = text.split('\n');

  const options: vscode.DecorationOptions[] = [];

  // Process deps in batches to avoid overloading the registry
  const batchSize = 5;
  for (let i = 0; i < pkgInfo.dependencies.length; i += batchSize) {
    const batch = pkgInfo.dependencies.slice(i, i + batchSize);
    const batchResults = await Promise.allSettled(
      batch.map(async (dep) => {
        const lineIdx = findDependencyLine(lines, dep.name);
        if (lineIdx < 0) return null;

        const installedVersion = getInstalledVersion(doc.uri.fsPath, dep.name);
        if (!installedVersion) return null;

        const latestVersion = await registryService.getLatestVersion(dep.name);
        if (!latestVersion) return null;

        if (compareVersions(installedVersion, latestVersion) >= 0) return null;

        const updateType = getUpdateType(installedVersion, latestVersion);
        const updateInfo: PackageUpdateInfo = {
          name: dep.name,
          currentVersion: installedVersion,
          latestVersion,
          updateType,
        };

        return {
          range: new vscode.Range(lineIdx, 0, lineIdx, 0),
          renderOptions: {
            after: {
              contentText: getUpdateLabel(updateInfo),
              color: getColorForType(updateType),
            },
          } as vscode.DecorationRenderOptions,
        } as vscode.DecorationOptions;
      })
    );

    for (const result of batchResults) {
      if (result.status === 'fulfilled' && result.value) {
        options.push(result.value);
      }
    }
  }

  editor.setDecorations(getOrCreateDecorationType(), options);
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

/**
 * Activate decoration tracking for package.json editors.
 */
export function activateDecorationProvider(): vscode.Disposable {
  // Initial update for visible editors
  for (const editor of vscode.window.visibleTextEditors) {
    if (editor.document.fileName.endsWith('package.json')) {
      setTimeout(() => updateDecorations(editor), 1000);
    }
  }

  // Active editor change
  const changeSub = vscode.window.onDidChangeActiveTextEditor((editor) => {
    if (editor?.document.fileName.endsWith('package.json')) {
      updateDecorations(editor);
    }
  });

  // Document edit
  const editSub = vscode.workspace.onDidChangeTextDocument((event) => {
    if (!event.document.fileName.endsWith('package.json')) return;
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.fsPath === event.document.uri.fsPath) {
      updateDecorations(editor);
    }
  });

  return {
    dispose: () => {
      changeSub.dispose();
      editSub.dispose();
      disposeDecorationType();
    },
  };
}
