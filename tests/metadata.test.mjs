import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, renderMetadata, readSources } from '../scripts/build-tokens.mjs';
import { themeNames, tokenNames, cssVariables, tokenValues, cssVariable, getToken } from '../dist/index.js';

test('CSS name collisions are rejected', () => {
  const value = { $type: 'number', $value: 1 };
  assert.throws(() => validate(new Map([['a.b', value], ['a-b', value]])), /CSS variable collision/);
});

test('each of the eight themes implements the same complete token contract', () => {
  assert.deepEqual(themeNames, ['midnight', 'graphite', 'ember', 'slate', 'carbon', 'smoke', 'porcelain', 'paper']);
  assert.equal(new Set(tokenNames).size, tokenNames.length);
  assert.equal(new Set(Object.values(cssVariables)).size, tokenNames.length);
  for (const theme of themeNames) {
    assert.deepEqual(Object.keys(tokenValues[theme]).sort(), [...tokenNames]);
    for (const name of tokenNames) {
      assert.equal(cssVariable(name), '--palm-' + name.replaceAll('.', '-'));
      assert.notEqual(tokenValues[theme][name], undefined);
      assert.deepEqual(getToken(theme, name), tokenValues[theme][name], theme + ': ' + name);
    }
  }
});

test('metadata resolves aliases without mutating source and exposes immutable values', () => {
  assert.equal(getToken('midnight', 'color.bg.canvas'), '#0d0d0f');
  assert.equal(cssVariable('color.bg.canvas'), '--palm-color-bg-canvas');
  assert.equal(getToken('ember', 'color.bg.canvas'), '#000000');
  assert.equal(getToken('ember', 'color.accent.default'), '#d63f00');
  assert.equal(getToken('midnight', 'button.primary.background'), getToken('midnight', 'color.accent.default'));
  assert.ok(Object.isFrozen(tokenValues));
  assert.ok(Object.isFrozen(cssVariables));
  assert.ok(Object.isFrozen(themeNames));
  assert.ok(Object.isFrozen(tokenNames));
  for (const theme of themeNames) {
    assert.ok(Object.isFrozen(tokenValues[theme]), theme);
    for (const name of tokenNames) {
      const value = getToken(theme, name);
      if (Array.isArray(value)) assert.ok(Object.isFrozen(value), `${theme}/${name}`);
    }
  }
  // Consumers must not be able to change shared metadata through public exports.
  const canvas = getToken('midnight', 'color.bg.canvas');
  const font = getToken('midnight', 'font.family.sans');
  const originalFont = [...font];
  assert.throws(() => { tokenValues.midnight = tokenValues.paper; }, TypeError);
  assert.throws(() => { tokenValues.midnight['color.bg.canvas'] = '#123456'; }, TypeError);
  assert.throws(() => { cssVariables['color.bg.canvas'] = '--different'; }, TypeError);
  assert.throws(() => themeNames.push('unknown'), TypeError);
  assert.throws(() => tokenNames.push('unknown'), TypeError);
  assert.throws(() => font.push('Unknown Font'), TypeError);
  assert.equal(getToken('midnight', 'color.bg.canvas'), canvas);
  assert.equal(cssVariable('color.bg.canvas'), '--palm-color-bg-canvas');
  assert.deepEqual(getToken('midnight', 'font.family.sans'), originalFont);
});

test('unknown runtime keys cannot access inherited properties', () => {
  // Both absent own keys and Object.prototype names must fail at each public lookup.
  for (const name of ['missing', 'toString', 'constructor', '__proto__']) {
    assert.throws(() => cssVariable(name), RangeError, `cssVariable(${name})`);
    assert.throws(() => getToken('midnight', name), RangeError, `getToken(midnight, ${name})`);
    assert.throws(() => getToken(name, 'color.bg.canvas'), RangeError, `getToken(${name}, color.bg.canvas)`);
  }
});

test('generated metadata is deterministic and JSON matches the ESM contract', () => {
  const source = readSources();
  const result = renderMetadata(source);
  assert.deepEqual(renderMetadata(structuredClone(source)), result);
  assert.equal(readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8'), result.js);
  assert.equal(readFileSync(new URL('../dist/index.d.ts', import.meta.url), 'utf8'), result.declarations);
  assert.deepEqual(JSON.parse(result.json), tokenValues);
  assert.deepEqual(JSON.parse(readFileSync(new URL('../dist/resolved.json', import.meta.url), 'utf8')), tokenValues);
});

test('metadata generation preserves caller-owned token sources', () => {
  const source = readSources();
  const original = structuredClone(source);
  renderMetadata(source);
  assert.deepEqual(source, original);
});
