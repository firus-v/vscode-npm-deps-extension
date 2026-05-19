import * as vscode from 'vscode';

export type PackageManager = 'npm' | 'yarn' | 'pnpm';

export interface ParsedDependency {
  name: string;
  versionRange: string;
  isDev: boolean;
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
