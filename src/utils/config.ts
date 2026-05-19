import * as vscode from 'vscode';

const ROOT = 'npmDepsChecker';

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
}

const defaults: ExtensionConfig = {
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
 * Read the full extension configuration from VS Code settings.
 */
export function getConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration(ROOT);
  const out: any = {};
  for (const key of Object.keys(defaults) as (keyof ExtensionConfig)[]) {
    const val = cfg.inspect<unknown>(key);
    // Prefer effective value (workspace > user > defaults)
    out[key] = val?.workspaceValue ?? val?.globalValue ?? val?.defaultValue ?? defaults[key];
  }
  return out as ExtensionConfig;
}

/**
 * Subscribe to configuration changes relevant to this extension.
 * Returns a disposable.
 */
export function onConfigChange(cb: (config: ExtensionConfig) => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(ROOT)) {
      cb(getConfig());
    }
  });
}
