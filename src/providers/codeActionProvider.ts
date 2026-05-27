import * as vscode from 'vscode';
import { DIAGNOSTIC_SOURCE, COMMANDS } from '../constants';
import { installDependenciesCommand } from '../commands/install';
import { registryService } from '../core/registry';
import { getConfig } from '../utils/config';

/**
 * Provides code actions for dependency mismatches in package.json.
 */
export class DepsCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
    _token: vscode.CancellationToken
  ): vscode.CodeAction[] {
    // Only act on package.json files
    if (!document.fileName.endsWith('package.json')) return [];

    const actions: vscode.CodeAction[] = [];
    const config = getConfig();

    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== DIAGNOSTIC_SOURCE) continue;

      // Extract package name from diagnostic message
      const match = diagnostic.message.match(/"([^"]+)"/);
      if (!match) continue;
      const depName = match[1];

      // Action: Install dependencies
      if (config.features.updateQuickFix) {
        const installAction = new vscode.CodeAction(
          `Install dependencies (npm install)`,
          vscode.CodeActionKind.QuickFix
        );
        installAction.diagnostics = [diagnostic];
        installAction.command = {
          command: COMMANDS.INSTALL_DEPS,
          title: 'Install dependencies',
          arguments: [document.uri],
        };
        actions.push(installAction);
      }

      // Action: Update to latest version (only if registry lookup is enabled)
      if (config.features.registryLookup && config.features.updateQuickFix) {
        const updateAction = new vscode.CodeAction(
          `Update "${depName}" to latest version`,
          vscode.CodeActionKind.QuickFix
        );
        updateAction.diagnostics = [diagnostic];
        updateAction.command = {
          command: 'extension.updateDependency',
          title: 'Update to latest',
          arguments: [document.uri, depName],
        };
        actions.push(updateAction);
      }
    }

    return actions;
  }
}
