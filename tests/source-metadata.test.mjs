import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeNames, tokenNames, cssVariables, tokenValues, getToken, cssVariable } from '../dist/index.js';

const load = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const supportedThemes = ['midnight', 'graphite', 'ember', 'slate', 'carbon', 'smoke', 'porcelain', 'paper'];

// The token JSON is the independent source of truth; do not use the compiler's
// flatten, validate, alias resolver, renderer or generated maps as expectations.
function sourceValues(theme) {
  const nodes = new Map();
  const queue = ['tokens/foundation.json', `tokens/themes/${theme}.json`, 'tokens/components.json']
    .map(path => ['', load(path)]);
  while (queue.length) {
    const [parent, group] = queue.shift();
    for (const [key, node] of Object.entries(group)) {
      if (key.startsWith('$')) continue;
      const path = parent ? `${parent}.${key}` : key;
      if (!Object.hasOwn(node, '$value')) {
        queue.push([path, node]);
        continue;
      }
      assert.ok(!nodes.has(path), `Duplicate source path: ${theme}/${path}`);
      nodes.set(path, node.$value);
    }
  }
  const resolved = {};
  for (const path of nodes.keys()) {
    let target = path;
    const visited = new Set();
    for (;;) {
      assert.ok(nodes.has(target), `Missing source target: ${theme}/${target}`);
      assert.ok(!visited.has(target), `Cyclic source alias: ${theme}/${target}`);
      visited.add(target);
      const value = nodes.get(target);
      if (typeof value !== 'string' || !value.startsWith('{') || !value.endsWith('}')) {
        resolved[path] = value;
        break;
      }
      target = value.slice(1, -1);
    }
  }
  return resolved;
}

test('public metadata preserves independently resolved source values in every theme', () => {
  assert.deepEqual(themeNames, supportedThemes);
  const json = load('dist/resolved.json');
  assert.deepEqual(Object.keys(json).sort(), [...supportedThemes].sort());
  assert.deepEqual(Object.keys(tokenValues).sort(), [...supportedThemes].sort());
  for (const theme of supportedThemes) {
    const expected = sourceValues(theme);
    const paths = Object.keys(expected).sort();
    assert.deepEqual([...tokenNames].sort(), paths, theme);
    assert.deepEqual(Object.keys(cssVariables).sort(), paths, theme);
    assert.deepEqual(json[theme], expected, `${theme}: resolved.json`);
    assert.deepEqual(tokenValues[theme], expected, `${theme}: ESM values`);
    for (const path of paths) {
      assert.deepEqual(getToken(theme, path), expected[path], `${theme}/${path}`);
      assert.equal(cssVariable(path), '--palm-' + path.split('.').join('-'), path);
    }
  }
});
