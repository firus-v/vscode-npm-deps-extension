import { parse, ParseError } from 'jsonc-parser';
import { ParsedDependency, DependencyType } from '../types';

/**
 * Parse a package.json text using jsonc-parser (supports comments, trailing commas).
 * Returns the parsed object, or null on failure.
 */
export function parsePackageJsonContent(content: string): { pkg: any; errors: ParseError[] } | null {
  const errors: ParseError[] = [];
  const pkg = parse(content, errors);
  // jsonc-parser returns errors even for non-fatal issues like trailing commas.
  // Only fail if the result isn't a valid object.
  if (!pkg || typeof pkg !== 'object') {
    return null;
  }
  return { pkg, errors };
}

/**
 * Parse dependencies from a package.json content object.
 * Supports: dependencies, devDependencies, peerDependencies, optionalDependencies.
 */
export function parseDependencies(pkgContent: any): ParsedDependency[] {
  const result: ParsedDependency[] = [];

  if (pkgContent?.dependencies) {
    for (const [name, version] of Object.entries(pkgContent.dependencies)) {
      result.push({ name, versionRange: String(version), dependencyType: 'dependencies' });
    }
  }

  if (pkgContent?.devDependencies) {
    for (const [name, version] of Object.entries(pkgContent.devDependencies)) {
      result.push({ name, versionRange: String(version), dependencyType: 'devDependencies' });
    }
  }

  if (pkgContent?.peerDependencies) {
    for (const [name, version] of Object.entries(pkgContent.peerDependencies)) {
      result.push({ name, versionRange: String(version), dependencyType: 'peerDependencies' });
    }
  }

  if (pkgContent?.optionalDependencies) {
    for (const [name, version] of Object.entries(pkgContent.optionalDependencies)) {
      result.push({ name, versionRange: String(version), dependencyType: 'optionalDependencies' });
    }
  }

  return result;
}

/**
 * Find dependency name at a given position in a package.json document.
 * Returns null if the position is not on a dependency line.
 */
export function findDepNameInLine(line: string): string | null {
  const depMatch = line.match(/^\s*"(@[^/]+\/[^"]+|[^"]+)"\s*:/);
  return depMatch ? depMatch[1] : null;
}

/**
 * Find the line index of a dependency `"name":` in the document lines.
 */
export function findDependencyLine(lines: string[], depName: string): number {
  const escaped = depName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`"\\s*${escaped}\\s*"\\s*:`);
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) return i;
  }
  return -1;
}

/**
 * Calculate the update type between two versions.
 */
export function getUpdateType(current: string, latest: string): 'patch' | 'minor' | 'major' | 'unknown' {
  const curParts = current.match(/^(\d+)\.(\d+)\.(\d+)/);
  const latParts = latest.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!curParts || !latParts) return 'unknown';
  if (curParts[1] !== latParts[1]) return 'major';
  if (curParts[2] !== latParts[2]) return 'minor';
  if (curParts[3] !== latParts[3]) return 'patch';
  return 'unknown';
}
