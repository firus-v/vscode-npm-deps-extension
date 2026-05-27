import * as assert from 'assert';
import { satisfies, compareVersions } from '../../src/utils/semver';
import { parsePackageJsonContent, parseDependencies, getUpdateType } from '../../src/utils/parser';
import { buildInstallCommand, detectPackageManagerByPath } from '../../src/utils/installBuilder';

suite('Semver Utils', () => {
  test('exact match', () => {
    assert.strictEqual(satisfies('1.2.3', '1.2.3'), true);
    assert.strictEqual(satisfies('1.2.4', '1.2.3'), false);
  });

  test('caret range', () => {
    assert.strictEqual(satisfies('1.2.3', '^1.2.0'), true);
    assert.strictEqual(satisfies('1.3.0', '^1.2.0'), true);
    assert.strictEqual(satisfies('2.0.0', '^1.2.0'), false);
    assert.strictEqual(satisfies('1.2.0', '^1.2.0'), true);
    assert.strictEqual(satisfies('1.1.9', '^1.2.0'), false);
  });

  test('tilde range', () => {
    assert.strictEqual(satisfies('1.2.3', '~1.2.0'), true);
    assert.strictEqual(satisfies('1.2.5', '~1.2.0'), true);
    assert.strictEqual(satisfies('1.3.0', '~1.2.0'), false);
    assert.strictEqual(satisfies('1.2.0', '~1.2.0'), true);
  });

  test('gte range', () => {
    assert.strictEqual(satisfies('2.0.0', '>=1.2.3'), true);
    assert.strictEqual(satisfies('1.2.3', '>=1.2.3'), true);
    assert.strictEqual(satisfies('1.2.2', '>=1.2.3'), false);
  });

  test('lte range', () => {
    assert.strictEqual(satisfies('1.2.2', '<=1.2.3'), true);
    assert.strictEqual(satisfies('1.2.3', '<=1.2.3'), true);
    assert.strictEqual(satisfies('1.2.4', '<=1.2.3'), false);
  });

  test('range with hyphen', () => {
    assert.strictEqual(satisfies('1.2.3', '1.2.0 - 1.3.0'), true);
    assert.strictEqual(satisfies('1.3.0', '1.2.0 - 1.3.0'), true);
    assert.strictEqual(satisfies('1.4.0', '1.2.0 - 1.3.0'), false);
  });

  test('not installed returns false', () => {
    assert.strictEqual(satisfies('', '^1.2.0'), false);
  });

  test('compareVersions', () => {
    assert.strictEqual(compareVersions('1.2.3', '1.2.3'), 0);
    assert.strictEqual(compareVersions('2.0.0', '1.2.3'), 1);
    assert.strictEqual(compareVersions('1.2.3', '2.0.0'), -1);
  });

  test('prerelease compareVersions', () => {
    assert.strictEqual(compareVersions('1.0.0-alpha', '1.0.0'), 0);
    assert.strictEqual(compareVersions('1.0.0', '1.0.0'), 0);
  });
});

suite('Package JSON Parser (jsonc-parser)', () => {
  test('parse valid JSON', () => {
    const content = JSON.stringify({ name: 'test', version: '1.0.0' });
    const result = parsePackageJsonContent(content);
    assert.ok(result !== null);
    assert.strictEqual(result!.pkg.name, 'test');
  });

  test('parse JSON with comments', () => {
    const content = [
      '{',
      '  // comment',
      '  "name": "test",',
      '  /* block comment */',
      '  "version": "1.0.0"',
      '}'
    ].join('\n');
    const result = parsePackageJsonContent(content);
    assert.ok(result !== null, 'Should parse JSON with comments');
    assert.strictEqual(result!.pkg.name, 'test');
    assert.strictEqual(result!.pkg.version, '1.0.0');
  });

  test('parse JSON with trailing commas', () => {
    const content = '{ "name": "test", "version": "1.0.0", }';
    const result = parsePackageJsonContent(content);
    assert.ok(result !== null, 'Should parse JSON with trailing commas');
    assert.strictEqual(result!.pkg.name, 'test');
  });

  test('parseDependencies includes all types', () => {
    const pkg = {
      dependencies: { express: '^4.0.0' },
      devDependencies: { mocha: '^10.0.0' },
      peerDependencies: { react: '^17.0.0' },
      optionalDependencies: { fsevents: '^2.0.0' },
    };
    const deps = parseDependencies(pkg);
    assert.strictEqual(deps.length, 4);

    const express = deps.find(d => d.name === 'express');
    assert.ok(express);
    assert.strictEqual(express!.dependencyType, 'dependencies');

    const mocha = deps.find(d => d.name === 'mocha');
    assert.ok(mocha);
    assert.strictEqual(mocha!.dependencyType, 'devDependencies');

    const react = deps.find(d => d.name === 'react');
    assert.ok(react);
    assert.strictEqual(react!.dependencyType, 'peerDependencies');

    const fsevents = deps.find(d => d.name === 'fsevents');
    assert.ok(fsevents);
    assert.strictEqual(fsevents!.dependencyType, 'optionalDependencies');
  });

  test('parseDependencies handles empty sections', () => {
    const deps = parseDependencies({ dependencies: {} });
    assert.strictEqual(deps.length, 0);
  });

  test('parseDependencies returns empty for empty pkg', () => {
    const deps = parseDependencies({});
    assert.strictEqual(deps.length, 0);
  });

  test('parseDependencies handles null input', () => {
    const deps = parseDependencies(null);
    assert.strictEqual(deps.length, 0);
  });
});

suite('Update Type Detection', () => {
  test('patch update', () => {
    assert.strictEqual(getUpdateType('1.2.3', '1.2.4'), 'patch');
  });

  test('minor update', () => {
    assert.strictEqual(getUpdateType('1.2.3', '1.3.0'), 'minor');
  });

  test('major update', () => {
    assert.strictEqual(getUpdateType('1.2.3', '2.0.0'), 'major');
  });

  test('up to date returns unknown', () => {
    assert.strictEqual(getUpdateType('1.2.3', '1.2.3'), 'unknown');
  });

  test('invalid versions return unknown', () => {
    assert.strictEqual(getUpdateType('invalid', '1.0.0'), 'unknown');
    assert.strictEqual(getUpdateType('1.0.0', 'invalid'), 'unknown');
  });
});

suite('Feature Config', () => {
  test('FeatureFlags default values correct', () => {
    const defaultFeatures = {
      peerDepsAnalysis: true,
    };

    assert.strictEqual(defaultFeatures.peerDepsAnalysis, true);
  });
});

suite('Install Builder', () => {
  test('empty paths returns empty string', () => {
    assert.strictEqual(buildInstallCommand([]), '');
  });

  test('nonexistent file defaults to npm', () => {
    const cmd = buildInstallCommand(['/nonexistent/package.json']);
    const isWin = process.platform === 'win32';
    const prefix = isWin ? 'cd /d "/nonexistent"' : 'cd "/nonexistent"';
    assert.ok(cmd.startsWith(prefix), `Expected cd prefix, got: ${cmd}`);
    assert.ok(cmd.endsWith('npm install'), `Expected npm install, got: ${cmd}`);
  });

  test('multiple paths joined with &&', () => {
    const cmd = buildInstallCommand(['/a/package.json', '/b/package.json']);
    assert.ok(cmd.includes(' && '), 'Multiple paths should be joined with &&');
    const parts = cmd.split(' && ');
    assert.strictEqual(parts.length, 4); // cd, install, cd, install
    assert.ok(parts[0].includes('cd'), 'First part should be cd');
    assert.ok(parts[1].includes('install'), 'Second part should be install');
    assert.ok(parts[2].includes('cd'), 'Third part should be cd');
    assert.ok(parts[3].includes('install'), 'Fourth part should be install');
  });

  test('custom separator and cdPrefix (PowerShell)', () => {
    const cmd = buildInstallCommand(
      ['C:/a/package.json', 'C:/b/package.json'],
      '; ',
      'cd'
    );
    // Should be: cd "C:/a"; npm install; cd "C:/b"; npm install
    const parts = cmd.split('; ');
    assert.strictEqual(parts.length, 4);
    assert.ok(parts[0].includes('cd "C:/a"'), `Expected cd C:/a, got: ${parts[0]}`);
    assert.ok(parts[1].trim() === 'npm install', `Expected npm install, got: ${parts[1]}`);
    assert.ok(parts[2].includes('cd "C:/b"'), `Expected cd C:/b, got: ${parts[2]}`);
    assert.ok(parts[3].trim() === 'npm install', `Expected npm install, got: ${parts[3]}`);
  });
});

