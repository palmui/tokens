// Copy into an isolated consumer after installing the packed tarball.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as api from '@palmui/tokens';

const [source, compiler = 'tsc'] = process.argv.slice(2);
const read = path => readFileSync(resolve(source, path));
const themes = ['midnight', 'graphite', 'ember', 'slate', 'carbon', 'smoke', 'porcelain', 'paper'];
const exports = {
  'palm.css': 'dist/palm.css',
  'resolved.json': 'dist/resolved.json',
  'foundation.json': 'tokens/foundation.json',
  'components.json': 'tokens/components.json',
  ...Object.fromEntries(themes.map(theme => [`themes/${theme}.json`, `tokens/themes/${theme}.json`])),
  'package.json': 'package.json',
};
assert.deepEqual(Object.keys(api).sort(), ['cssVariable', 'cssVariables', 'getToken', 'themeNames', 'tokenNames', 'tokenValues']);
assert.deepEqual(api.themeNames, themes);
for (const [entry, path] of Object.entries(exports)) {
  const specifier = `@palmui/tokens/${entry}`;
  const expected = read(path);
  assert.deepEqual(readFileSync(new URL(import.meta.resolve(specifier))), expected, entry);
  if (entry.endsWith('.json')) {
    const { default: value } = await import(specifier, { with: { type: 'json' } });
    assert.deepEqual(value, JSON.parse(expected), entry);
  }
}
const manifest = (await import('@palmui/tokens/package.json', { with: { type: 'json' } })).default;
for (const kind of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
  assert.deepEqual(Object.keys(manifest[kind] ?? {}), [], kind);
}
const resolved = JSON.parse(read('dist/resolved.json'));
assert.deepEqual(api.tokenValues, resolved);
assert.equal(api.getToken('midnight', 'color.bg.canvas'), '#0d0d0f');
assert.equal(api.cssVariable('color.bg.canvas'), '--palm-color-bg-canvas');

// Derive the declaration oracle from canonical source types, not generated d.ts.
const kinds = { color: 'string', dimension: 'string', duration: 'string', string: 'string', number: 'number', fontWeight: 'number', fontFamily: 'readonly string[]' };
const types = new Map();
function visit(group, prefix = '') {
  for (const [key, node] of Object.entries(group)) {
    if (key.startsWith('$')) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (!Object.hasOwn(node, '$value')) { visit(node, path); continue; }
    assert.ok(Object.hasOwn(kinds, node.$type), path);
    assert.ok(!types.has(path), path);
    types.set(path, kinds[node.$type]);
  }
}
for (const file of ['tokens/foundation.json', 'tokens/themes/midnight.json', 'tokens/components.json']) visit(JSON.parse(read(file)));
const names = [...types.keys()].sort();
assert.deepEqual([...api.tokenNames].sort(), names);
const literal = name => JSON.stringify(name);
const cssName = name => literal('--palm-' + name.split('.').join('-'));
const fixture = `
import { cssVariable, cssVariables, getToken, themeNames, tokenNames, tokenValues, type ThemeName, type TokenName, type TokenValues } from '@palmui/tokens';
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type ExpectedValues = {
${names.map(name => `  readonly ${literal(name)}: ${types.get(name)};`).join('\n')}
};
type ExpectedCss = {
${names.map(name => `  readonly ${literal(name)}: ${cssName(name)};`).join('\n')}
};
type Themes = Assert<Equal<ThemeName, ${themes.map(literal).join(' | ')}>>;
type ThemeTuple = Assert<Equal<typeof themeNames, readonly [${themes.map(literal).join(', ')}]>>;
type Names = Assert<Equal<TokenName, keyof ExpectedValues>>;
type NameArray = Assert<Equal<typeof tokenNames, readonly TokenName[]>>;
type Values = Assert<Equal<TokenValues, ExpectedValues>>;
type Css = Assert<Equal<typeof cssVariables, ExpectedCss>>;
type ValueMap = Assert<Equal<typeof tokenValues, Readonly<Record<ThemeName, TokenValues>>>>;
${names.map((name, i) => `type V${i} = Assert<Equal<ReturnType<typeof getToken<${literal(name)}>>, ExpectedValues[${literal(name)}]>>;\ntype C${i} = Assert<Equal<ReturnType<typeof cssVariable<${literal(name)}>>, ${cssName(name)}>>;`).join('\n')}
// @ts-expect-error unknown theme
getToken('not-a-theme', 'color.bg.canvas');
// @ts-expect-error unknown token
getToken('midnight', 'not-a-token');
// @ts-expect-error unknown CSS variable name
cssVariable('not-a-token');
// @ts-expect-error immutable map
tokenValues.midnight = tokenValues.paper;
// @ts-expect-error immutable value
tokenValues.midnight['color.bg.canvas'] = 'red';
// @ts-expect-error immutable font list
getToken('midnight', 'font.family.sans').push('other');
// @ts-expect-error immutable theme names
themeNames.push('paper');
// @ts-expect-error immutable token names
tokenNames.push('color.bg.canvas');
// @ts-expect-error immutable CSS names
cssVariables['color.bg.canvas'] = '--palm-color-bg-canvas';
`;
const fixturePath = new URL('./package-consumer.mts', import.meta.url);
writeFileSync(fixturePath, fixture);
for (const [module, moduleResolution] of [['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]) {
  execFileSync(compiler, ['--strict', '--noEmit', '--target', 'ES2022', '--module', module, '--moduleResolution', moduleResolution, 'package-consumer.mts'], { cwd: new URL('.', import.meta.url), stdio: 'inherit' });
  console.log(`TypeScript ${moduleResolution}: ${names.length} value and CSS return-type pairs, readonly and invalid-input contracts passed`);
}
console.log(`Installed package: ${Object.keys(exports).length} subpath exports, six root exports, dependency independence passed`);
