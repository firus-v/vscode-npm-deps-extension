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
 * Each directory gets: cd <dir> && <install-cmd>
 * On Windows uses `cd /d` for cross-drive navigation.
 *
 * No VS Code dependency — testable in plain Node.js.
 */
export function buildInstallCommand(pkgJsonPaths: string[]): string {
  if (pkgJsonPaths.length === 0) return '';

  const parts: string[] = [];
  for (const filePath of pkgJsonPaths) {
    const dir = path.dirname(filePath);
    const pm = detectPackageManagerByPath(filePath);
    const cmd = getInstallCmd(pm);
    const cdCmd = process.platform === 'win32'
      ? `cd /d "${dir}"`
      : `cd "${dir}"`;
    parts.push(`${cdCmd} && ${cmd}`);
  }

  return parts.join(' && ');
}
