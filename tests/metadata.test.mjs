import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, renderMetadata } from '../scripts/build-tokens.mjs';
import { themeNames, tokenNames, cssVariables, tokenValues, cssVariable, getToken } from '../dist/index.js';

test('CSS name collisions are rejected', () => {
  const value = { $type: 'number', $value: 1 };
  assert.throws(() => validate(new Map([['a.b', value], ['a-b', value]])), /CSS variable collision/);
});

test('each of the eight themes implements the same complete token contract', () => {
  assert.equal(themeNames.length, 8);
  assert.equal(new Set(tokenNames).size, tokenNames.length);
  assert.equal(new Set(Object.values(cssVariables)).size, tokenNames.length);
  for (const theme of themeNames) {
    assert.deepEqual(Object.keys(tokenValues[theme]).sort(), [...tokenNames]);
    for (const name of tokenNames) {
      assert.equal(cssVariable(name), '--palm-' + name.replaceAll('.', '-'));
      assert.notEqual(getToken(theme, name), undefined);
    }
  }
});

test('metadata resolves aliases without mutating source and exposes immutable values', () => {
  assert.equal(getToken('midnight', 'color.bg.canvas'), '#0d0d0f');
  assert.equal(getToken('midnight', 'button.primary.background'), getToken('midnight', 'color.accent.default'));
  assert.ok(Object.isFrozen(tokenValues));
  assert.ok(Object.isFrozen(tokenValues.midnight));
  assert.ok(Object.isFrozen(getToken('midnight', 'font.family.sans')));
  assert.ok(Object.isFrozen(cssVariables));
  assert.ok(Object.isFrozen(themeNames));
});

test('unknown runtime keys cannot access inherited properties', () => {
  assert.throws(() => cssVariable('toString'), RangeError);
  assert.throws(() => getToken('__proto__', 'color.bg.canvas'), RangeError);
  assert.throws(() => getToken('midnight', 'missing'), RangeError);
});

test('generated metadata is deterministic and JSON matches the ESM contract', () => {
  const result = renderMetadata();
  assert.equal(readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8'), result.js);
  assert.equal(readFileSync(new URL('../dist/index.d.ts', import.meta.url), 'utf8'), result.declarations);
  assert.deepEqual(JSON.parse(readFileSync(new URL('../dist/resolved.json', import.meta.url), 'utf8')), tokenValues);
});
