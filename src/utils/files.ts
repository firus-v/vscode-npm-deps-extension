import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ParsedDependency, PackageManager, PackageJsonInfo, DepMismatch, CheckResult } from '../types';
import { satisfies } from './semver';
import { DepsCache } from './cache';
import { PACKAGE_JSON_GLOB, PACKAGE_JSON_IGNORE } from '../constants';
import { parseDependencies, parsePackageJsonContent } from './parser';

const cache = new DepsCache();

/**
 * Find all package.json files in the workspace, excluding node_modules.
 */
export async function findPackageJsonFiles(): Promise<vscode.Uri[]> {
  const files = await vscode.workspace.findFiles(PACKAGE_JSON_GLOB, PACKAGE_JSON_IGNORE);
  return files;
}

/**
 * Determine package manager from package.json content or lock file presence.
 */
export function detectPackageManager(pkgDir: string, pkgContent: any): PackageManager {
  const pm = pkgContent?.packageManager;
  if (typeof pm === 'string') {
    if (pm.startsWith('yarn')) return 'yarn';
    if (pm.startsWith('pnpm')) return 'pnpm';
    return 'npm';
  }

  // Fallback: check for lock files
  try {
    if (fs.existsSync(path.join(pkgDir, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(pkgDir, 'yarn.lock'))) return 'yarn';
  } catch {
    // ignore
  }
  return 'npm';
}

/**
 * Read a single package.json file and return parsed info.
 */
export async function readPackageJson(uri: vscode.Uri): Promise<PackageJsonInfo | null> {
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const content = Buffer.from(bytes).toString('utf8');
    const result = parsePackageJsonContent(content);
    if (!result) {
      console.error(`[npm-deps-checker] Failed to parse package.json: ${uri.fsPath} (jsonc-parser returned null)`);
      return null;
    }
    const { pkg } = result;

    const pkgDir = path.dirname(uri.fsPath);
    return {
      uri,
      dependencies: parseDependencies(pkg),
      packageManager: detectPackageManager(pkgDir, pkg),
    };
  } catch (err) {
    console.error(`[npm-deps-checker] Error reading package.json ${uri.fsPath}:`, err);
    return null;
  }
}

/**
 * Read the installed version of a package from node_modules.
 */
function readInstalledVersion(packageJsonDir: string, depName: string): string | null {
  const cacheKey = `${packageJsonDir}:${depName}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  const pkgPath = path.join(packageJsonDir, 'node_modules', depName, 'package.json');
  try {
    const content = fs.readFileSync(pkgPath, 'utf8');
    const pkg = JSON.parse(content);
    const version = pkg.version ?? null;
    if (version) cache.set(cacheKey, version);
    return version;
  } catch {
    return null;
  }
}

/**
 * Check one package.json against installed node_modules.
 */
export async function checkOnePackageJson(uri: vscode.Uri): Promise<CheckResult> {
  const info = await readPackageJson(uri);
  if (!info) {
    return { packageJsonPath: uri.fsPath, mismatches: [], errors: ['Failed to parse package.json'] };
  }

  const pkgDir = path.dirname(uri.fsPath);
  const mismatches: DepMismatch[] = [];

  for (const dep of info.dependencies) {
    const installedVersion = readInstalledVersion(pkgDir, dep.name);
    if (installedVersion === null) {
      mismatches.push({ dependency: dep, packageJsonPath: uri.fsPath, installedVersion: null });
    } else if (!satisfies(installedVersion, dep.versionRange)) {
      mismatches.push({ dependency: dep, packageJsonPath: uri.fsPath, installedVersion });
    }
  }

  return { packageJsonPath: uri.fsPath, mismatches, errors: [] };
}

/**
 * Check all package.json files in the workspace.
 */
export async function checkAllPackageJson(): Promise<CheckResult[]> {
  const uris = await findPackageJsonFiles();
  const results = await Promise.allSettled(uris.map(checkOnePackageJson));
  return results
    .filter((r): r is PromiseFulfilledResult<CheckResult> => r.status === 'fulfilled')
    .map(r => r.value);
}

/**
 * Get the install command string for a given directory and package manager.
 */
export function getInstallCommand(packageJsonDir: string, pm: PackageManager): string {
  const cmds: Record<PackageManager, string> = {
    npm: 'npm install',
    yarn: 'yarn install',
    pnpm: 'pnpm install',
    bun: 'bun install',
  };
  return cmds[pm];
}

/**
 * Invalidate the version cache (e.g. after lock file changes or npm install).
 */
export function invalidateCache(): void {
  cache.clear();
}

/**
 * Find dependency name at a given position in a package.json document.
 * Returns null if the position is not on a dependency line.
 */
export function findDependencyAtPosition(
  document: vscode.TextDocument,
  position: vscode.Position
): string | null {
  const line = document.lineAt(position.line).text;
  const depMatch = line.match(/^\s*"(@[^/]+\/[^"]+|[^"]+)"\s*:/);
  if (!depMatch) return null;
  return depMatch[1];
}
