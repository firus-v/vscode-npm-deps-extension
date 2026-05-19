import * as vscode from 'vscode';
import { DIAGNOSTIC_SOURCE, COMMANDS } from '../constants';
import { installDependenciesCommand } from '../commands/install';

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

    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== DIAGNOSTIC_SOURCE) continue;

      // Extract package name from diagnostic message
      const match = diagnostic.message.match(/"([^"]+)"/);
      if (!match) continue;
      const depName = match[1];

      const action = new vscode.CodeAction(
        `Install dependencies (npm install)`,
        vscode.CodeActionKind.QuickFix
      );
      action.diagnostics = [diagnostic];
      action.command = {
        command: COMMANDS.INSTALL_DEPS,
        title: 'Install dependencies',
        arguments: [document.uri],
      };
      actions.push(action);
    }

    return actions;
  }
}
