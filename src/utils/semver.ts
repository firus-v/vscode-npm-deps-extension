/**
 * Minimal semver comparison — no external dependencies.
 * Supports: exact, ^x.y.z, ~x.y.z, >=x.y.z, <=x.y.z, x.y.z - x.y.z
 */

interface SemVerParts {
  major: number;
  minor: number;
  patch: number;
}

function parseSemver(version: string): SemVerParts | null {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
  };
}

function compareParts(a: SemVerParts, b: SemVerParts): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function gte(a: SemVerParts, b: SemVerParts): boolean {
  return compareParts(a, b) >= 0;
}

function lt(a: SemVerParts, b: SemVerParts): boolean {
  return compareParts(a, b) < 0;
}

/**
 * Returns true if `installed` satisfies the given `range`.
 */
export function satisfies(installed: string, range: string): boolean {
  const installedParts = parseSemver(installed);
  if (!installedParts) return false;

  const trimmed = range.trim();

  // Exact match
  if (/^\d+\.\d+\.\d+$/.test(trimmed)) {
    const target = parseSemver(trimmed);
    return target !== null && compareParts(installedParts, target) === 0;
  }

  // Caret: ^x.y.z
  const caretMatch = trimmed.match(/^\^(\d+)\.(\d+)\.(\d+)$/);
  if (caretMatch) {
    const target: SemVerParts = {
      major: parseInt(caretMatch[1], 10),
      minor: parseInt(caretMatch[2], 10),
      patch: parseInt(caretMatch[3], 10),
    };
    const upper: SemVerParts = { major: target.major + 1, minor: 0, patch: 0 };
    return gte(installedParts, target) && lt(installedParts, upper);
  }

  // Tilde: ~x.y.z
  const tildeMatch = trimmed.match(/^~(\d+)\.(\d+)\.(\d+)$/);
  if (tildeMatch) {
    const target: SemVerParts = {
      major: parseInt(tildeMatch[1], 10),
      minor: parseInt(tildeMatch[2], 10),
      patch: parseInt(tildeMatch[3], 10),
    };
    const upper: SemVerParts = { major: target.major, minor: target.minor + 1, patch: 0 };
    return gte(installedParts, target) && lt(installedParts, upper);
  }

  // >=x.y.z
  const gteMatch = trimmed.match(/^>=(\d+)\.(\d+)\.(\d+)$/);
  if (gteMatch) {
    const target: SemVerParts = {
      major: parseInt(gteMatch[1], 10),
      minor: parseInt(gteMatch[2], 10),
      patch: parseInt(gteMatch[3], 10),
    };
    return gte(installedParts, target);
  }

  // <=x.y.z
  const lteMatch = trimmed.match(/^<=(\d+)\.(\d+)\.(\d+)$/);
  if (lteMatch) {
    const target: SemVerParts = {
      major: parseInt(lteMatch[1], 10),
      minor: parseInt(lteMatch[2], 10),
      patch: parseInt(lteMatch[3], 10),
    };
    return compareParts(installedParts, target) <= 0;
  }

  // Range: x.y.z - x.y.z
  const rangeMatch = trimmed.match(/^(\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+)$/);
  if (rangeMatch) {
    const lower = parseSemver(rangeMatch[1]);
    const upper = parseSemver(rangeMatch[2]);
    if (!lower || !upper) return false;
    return gte(installedParts, lower) && compareParts(installedParts, upper) <= 0;
  }

  // Fallback: treat as exact match
  const target = parseSemver(trimmed);
  return target !== null && compareParts(installedParts, target) === 0;
}

/**
 * Compare two version strings. Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  return compareParts(pa, pb);
}
