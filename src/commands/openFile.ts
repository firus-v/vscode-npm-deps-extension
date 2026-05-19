import * as vscode from 'vscode';

/**
 * Open a file in the editor. Used when user clicks "Open file" in notification.
 */
export function openDiagnosticFileCommand(uri?: vscode.Uri): void {
  if (!uri) return;

  vscode.window.showTextDocument(uri, { preview: true, preserveFocus: false });
}
