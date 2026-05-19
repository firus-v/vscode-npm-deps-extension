import * as vscode from 'vscode';
import { DIAGNOSTIC_SOURCE } from '../constants';
import { checkOnePackageJson, invalidateCache } from '../utils/files';
import { CheckResult } from '../types';

const diagnosticCollection = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);

/**
 * Update diagnostics for the given CheckResult.
 */
function setDiagnostics(result: CheckResult): void {
  const diagnostics: vscode.Diagnostic[] = [];

  for (const mismatch of result.mismatches) {
    const { dependency, installedVersion } = mismatch;
    const expected = dependency.versionRange;
    const actual = installedVersion ?? '<not installed>';
    const message = installedVersion === null
      ? `[npm-deps-checker] Package "${dependency.name}" is not installed (expected ${expected})`
      : `[npm-deps-checker] Package "${dependency.name}" version mismatch: expected ${expected}, installed ${actual}`;

    const diagnostic = new vscode.Diagnostic(
      new vscode.Range(0, 0, 0, 0), // will be fixed by getLineRange
      message,
      vscode.DiagnosticSeverity.Warning
    );
    diagnostic.source = DIAGNOSTIC_SOURCE;
    diagnostics.push(diagnostic);
  }

  const uri = vscode.Uri.file(result.packageJsonPath);
  diagnosticCollection.set(uri, diagnostics.length > 0 ? diagnostics : undefined);
}

/**
 * Find the range covering the version string for a dependency in package.json.
 * Example: "express": "^4.18.0" → highlights `"^4.18.0"` (the value part).
 */
function getLineRange(document: vscode.TextDocument, depName: string): vscode.Range | null {
  const text = document.getText();
  const lines = text.split('\n');

  const regex = new RegExp(`"${escapeRegex(depName)}"\\s*:`);

  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i])) {
      const line = lines[i];
      const colonIdx = line.indexOf(':', line.indexOf(`"${depName}"`));
      if (colonIdx < 0) continue;

      // Skip whitespace after colon
      let valueStart = colonIdx + 1;
      while (valueStart < line.length && (line[valueStart] === ' ' || line[valueStart] === '\t')) {
        valueStart++;
      }

      // Find end of version value — support quoted and unquoted
      if (valueStart >= line.length) continue;

      if (line[valueStart] === '"') {
        // Quoted string: find matching closing quote
        const closeQuote = line.indexOf('"', valueStart + 1);
        if (closeQuote < 0) continue;
        return new vscode.Range(i, valueStart, i, closeQuote + 1);
      }

      // Unquoted value (rare but possible): read until whitespace/comma/end
      let valueEnd = valueStart;
      while (valueEnd < line.length && !/[,\s]/.test(line[valueEnd])) {
        valueEnd++;
      }
      return new vscode.Range(i, valueStart, i, valueEnd);
    }
  }
  return null;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Refresh diagnostics for the given package.json document.
 */
export async function refreshDiagnosticsForDocument(document: vscode.TextDocument): Promise<void> {
  if (!document.fileName.endsWith('package.json')) return;

  const uri = document.uri;
  const result = await checkOnePackageJson(uri);

  // Recalculate diagnostics with line numbers
  const diagnostics: vscode.Diagnostic[] = [];
  for (const mismatch of result.mismatches) {
    const { dependency, installedVersion } = mismatch;
    const range = getLineRange(document, dependency.name) ?? new vscode.Range(0, 0, 0, 0);
    const expected = dependency.versionRange;
    const actual = installedVersion ?? '<not installed>';
    const message = installedVersion === null
      ? `[npm-deps-checker] Package "${dependency.name}" is not installed (expected ${expected})`
      : `[npm-deps-checker] Package "${dependency.name}" version mismatch: expected ${expected}, installed ${actual}`;

    const diagnostic = new vscode.Diagnostic(range, message, vscode.DiagnosticSeverity.Warning);
    diagnostic.source = DIAGNOSTIC_SOURCE;
    diagnostics.push(diagnostic);
  }

  diagnosticCollection.set(uri, diagnostics.length > 0 ? diagnostics : undefined);
}

/**
 * Run full check and set diagnostics for all open package.json editors.
 */
export async function runFullDiagnostics(): Promise<void> {
  invalidateCache();

  // Refresh diagnostics for currently open package.json documents
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.fileName.endsWith('package.json') && doc.uri.scheme === 'file') {
      await refreshDiagnosticsForDocument(doc);
    }
  }
}

export function getDiagnosticCollection(): vscode.DiagnosticCollection {
  return diagnosticCollection;
}
