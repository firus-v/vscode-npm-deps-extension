import * as vscode from 'vscode';

const ROOT = 'npmDepsChecker';
const FEATURES_ROOT = `${ROOT}.features`;

export interface FeatureFlags {
  registryLookup: boolean;
  inlineDecorations: boolean;
  hoverInfo: boolean;
  versionCompletion: boolean;
  updateQuickFix: boolean;
  peerDepsAnalysis: boolean;
  registryCacheTtlMs: number;
  registryRateLimit: number;
}

export interface ExtensionConfig {
  enabled: boolean;
  checkOnFileOpen: boolean;
  checkOnFileEdit: boolean;
  checkOnGitSwitch: boolean;
  periodicCheckEnabled: boolean;
  showNotifications: boolean;
  openDebounceMs: number;
  editDebounceMs: number;
  periodicCheckIntervalMs: number;
  features: FeatureFlags;
}

const defaultFeatures: FeatureFlags = {
  registryLookup: true,
  inlineDecorations: true,
  hoverInfo: true,
  versionCompletion: true,
  updateQuickFix: true,
  peerDepsAnalysis: true,
  registryCacheTtlMs: 300000,
  registryRateLimit: 10,
};

const defaults: Omit<ExtensionConfig, 'features'> = {
  enabled: true,
  checkOnFileOpen: true,
  checkOnFileEdit: true,
  checkOnGitSwitch: true,
  periodicCheckEnabled: true,
  showNotifications: true,
  openDebounceMs: 300,
  editDebounceMs: 5000,
  periodicCheckIntervalMs: 30000,
};

/**
 * Read feature flags from VS Code settings under `npmDepsChecker.features.*`.
 */
function readFeatureFlags(): FeatureFlags {
  const cfg = vscode.workspace.getConfiguration(FEATURES_ROOT);
  const flags: any = {};
  for (const key of Object.keys(defaultFeatures) as (keyof FeatureFlags)[]) {
    const val = cfg.inspect<unknown>(key);
    flags[key] = val?.workspaceValue ?? val?.globalValue ?? val?.defaultValue ?? defaultFeatures[key];
  }
  return flags as FeatureFlags;
}

/**
 * Read the full extension configuration from VS Code settings.
 */
export function getConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration(ROOT);
  const out: any = {};
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const val = cfg.inspect<unknown>(key);
    out[key] = val?.workspaceValue ?? val?.globalValue ?? val?.defaultValue ?? defaults[key];
  }
  out.features = readFeatureFlags();
  return out as ExtensionConfig;
}

/**
 * Subscribe to configuration changes relevant to this extension.
 * Returns a disposable.
 */
export function onConfigChange(cb: (config: ExtensionConfig) => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(ROOT) || e.affectsConfiguration(FEATURES_ROOT)) {
      cb(getConfig());
    }
  });
}
