import * as fs from 'fs';
import * as path from 'path';

type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun';

/**
 * Detect package manager from a package.json file path.
 * Returns 'npm' if detection fails.
 */
export function detectPackageManagerByPath(pkgJsonPath: string): PackageManager {
  try {
    const content = fs.readFileSync(pkgJsonPath, 'utf8');
    const pkg = JSON.parse(content);
    const pm = pkg?.packageManager;
    if (typeof pm === 'string') {
      if (pm.startsWith('yarn')) return 'yarn';
      if (pm.startsWith('pnpm')) return 'pnpm';
      if (pm.startsWith('bun')) return 'bun';
      return 'npm';
    }
  } catch { /* default to npm */ }

  // Fallback: check for lock files in the same directory
  const dir = path.dirname(pkgJsonPath);
  try {
    if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  } catch { /* ignore */ }

  return 'npm';
}

/**
 * Get the install command for a given package manager.
 */
export function getInstallCmd(pm: PackageManager): string {
  const cmds: Record<PackageManager, string> = {
    npm: 'npm install',
    yarn: 'yarn install',
    pnpm: 'pnpm install',
    bun: 'bun install',
  };
  return cmds[pm];
}

/**
 * Build a chained shell command to install dependencies in one or more directories.
 *
 * @param separator Command separator: ' && ' (cmd/bash) or '; ' (PowerShell)
 * @param cdPrefix Change-directory command: 'cd /d' (cmd on Windows) or 'cd' (PowerShell/bash)
 *
 * No VS Code dependency — testable in plain Node.js.
 */
export function buildInstallCommand(
  pkgJsonPaths: string[],
  separator = ' && ',
  cdPrefix?: string
): string {
  if (pkgJsonPaths.length === 0) return '';

  // Default cd prefix by platform
  if (cdPrefix === undefined) {
    cdPrefix = process.platform === 'win32' ? 'cd /d' : 'cd';
  }

  const parts: string[] = [];
  for (const filePath of pkgJsonPaths) {
    const dir = path.dirname(filePath);
    const pm = detectPackageManagerByPath(filePath);
    const cmd = getInstallCmd(pm);
    parts.push(`${cdPrefix} "${dir}"${separator}${cmd}`);
  }

  return parts.join(separator);
}
