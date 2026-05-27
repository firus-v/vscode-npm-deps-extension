export const COMMANDS = {
  CHECK_DEPS: 'extension.checkNpmDeps',
  INSTALL_DEPS: 'extension.installNpmDeps',
  OPEN_DIAGNOSTIC_FILE: 'extension.openDiagnosticFile',
  UPDATE_DEPENDENCY: 'extension.updateDependency',
} as const;

export const DIAGNOSTIC_SOURCE = 'npm-deps-checker';

export const DEBOUNCE_MS = 500;

export const PACKAGE_JSON_GLOB = '**/package.json';
export const PACKAGE_JSON_IGNORE = '**/node_modules/**';
