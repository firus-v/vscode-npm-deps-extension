import * as vscode from 'vscode';

export type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun';

export type DependencyType = 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
export type UpdateType = 'patch' | 'minor' | 'major' | 'unknown';

export interface ParsedDependency {
  name: string;
  versionRange: string;
  dependencyType: DependencyType;
}

export interface PackageJsonInfo {
  uri: vscode.Uri;
  dependencies: ParsedDependency[];
  packageManager: PackageManager;
}

export interface DepMismatch {
  dependency: ParsedDependency;
  packageJsonPath: string;
  installedVersion: string | null;
}

export interface CheckResult {
  packageJsonPath: string;
  mismatches: DepMismatch[];
  errors: string[];
}

/** Information about a package update available from registry */
export interface PackageUpdateInfo {
  name: string;
  currentVersion: string;
  latestVersion: string;
  updateType: UpdateType;
  description?: string;
  deprecated?: boolean;
  deprecationMessage?: string;
}

/** Resolved version of a dependency (installed + latest from registry) */
export interface ResolvedDependency {
  parsed: ParsedDependency;
  installedVersion: string | null;
  updateInfo: PackageUpdateInfo | null;
}
