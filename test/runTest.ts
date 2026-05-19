import * as path from 'path';
import * as cp from 'child_process';
import * as fs from 'fs';

/**
 * Run the extension test using @vscode/test-electron.
 */
async function main(): Promise<void> {
  try {
    const { runTests } = await import('@vscode/test-electron');

    // The test suite directory
    const extensionDevelopmentPath = path.resolve(__dirname, '..', '..');
    const extensionTestsPath = path.resolve(__dirname, 'suite', 'index');

    await runTests({
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: ['--disable-extensions'],
    });
  } catch (err) {
    console.error('Failed to run tests:', err);
    process.exit(1);
  }
}

main();
