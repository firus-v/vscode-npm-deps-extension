# Change Log

## 0.3.2

- **New notification format**: "Update dependencies" with file path, PM-specific install button (npm/yarn/pnpm/bun)
- **Multi-file support**: aggregated notification with "View and install..." → QuickPick with pre-selected files
- **Single terminal**: all installs run sequentially in one terminal
- **PowerShell fix**: uses `;` separator and `cd` (no `/d`) when terminal is PowerShell
- **Hover provider removed**
- **Registry lookup removed** — fully local operation

## 0.3.1

- QuickPick dialog for selecting package.json files
- Aggregated notifications for multiple mismatched files
- View and Install flow

## 0.3.0

- jsonc-parser for robust JSON parsing (comments, trailing commas)
- peerDependencies + optionalDependencies support
- Feature flags system (npmDepsChecker.features.*)
- Bun support

## 0.2.0

- Config system with VS Code settings
- Notification deduplication
- Debounced checks on file open/edit
- Periodic checking (30s)
- Git branch switch detection

## 0.1.0

- Basic dependency checking
- Diagnostics and code actions for `package.json`
- Package manager auto-detection (npm/yarn/pnpm)
- Git branch switch re-check

## 0.0.1

- Initial release
