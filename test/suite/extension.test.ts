import * as assert from 'assert';
import { satisfies, compareVersions } from '../../src/utils/semver';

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
});
