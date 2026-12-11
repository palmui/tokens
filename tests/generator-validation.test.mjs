import test from 'node:test';
import assert from 'node:assert/strict';
import { flatten, validate, render, renderMetadata, readSources, themeNames } from '../scripts/build-tokens.mjs';

const token = ($type, $value) => ({ $type, $value });

test('flatten rejects token keys outside the supported path format', () => {
  for (const key of ['bad key', '']) {
    assert.throws(() => flatten({ [key]: token('number', 1) }), /Invalid token key/, JSON.stringify(key));
  }
});

test('flatten rejects duplicate paths expressed as flat and nested names', () => {
  assert.throws(() => flatten({ 'a.b': token('number', 1), a: { b: token('number', 2) } }), /Duplicate token/);
});

test('flatten rejects a scalar or array in place of a token or group', () => {
  for (const invalid of [42, null, ['value']]) {
    assert.throws(() => flatten({ example: invalid }), /Malformed token/);
  }
});

test('validate rejects empty or malformed font family lists', () => {
  for (const invalid of [[], 'sans-serif', [42], ['Example', 42]]) {
    assert.throws(() => validate(new Map([['example', token('fontFamily', invalid)]])), /Invalid font list/);
  }
  assert.doesNotThrow(() => validate(new Map([['example', token('fontFamily', ['Example', 'sans-serif'])]])));
});

const literalCases = [
  ['color', ['#xyzxyz', 'x#112233', '#112233x', '#12345', '#1234567'], ['#11223300', '#ABCDEF']],
  ['dimension', ['12', 'x12px', '12pxx', '--1px', 'px', '1.px', '1.2.3rem', '.px'], ['-.5rem', '.25rem', '0px', '1.25em']],
  ['duration', ['-1ms', '1msx', 'ms', '1.ms', '1.2.3s'], ['0ms', '0.5s', '0.125s', '12.75ms']],
  ['fontWeight', [99, 901, 400.5], [100, 900]],
  ['number', [NaN, Infinity, '1', '#112233', '12px', '1ms'], [-0.5]],
  ['string', [1, 500, '!ease', 'ease!', ''], ['ease-in-out', 'Ease-In-Out']],
];
for (const [type, invalid, valid] of literalCases) {
  test(`validate enforces the supported ${type} literal format`, () => {
    for (const value of invalid) {
      assert.throws(() => validate(new Map([['example', token(type, value)]])), /Invalid .* token/, String(value));
    }
    for (const value of valid) {
      assert.doesNotThrow(() => validate(new Map([['example', token(type, value)]])), String(value));
    }
  });
}

test('renderMetadata rejects a path defined in more than one source group', () => {
  const source = readSources();
  source.components.radius = { xs: token('dimension', '4px') };
  assert.throws(() => renderMetadata(source), /Duplicate token across groups/);
});

test('render rejects a theme with an unsupported color scheme', () => {
  const source = readSources();
  source.graphite.$extensions = { palm: { colorScheme: 'sepia' } };
  assert.throws(() => render(source), /Invalid color scheme/);
});

test('renderMetadata rejects inconsistent token types across themes', () => {
  const source = readSources();
  for (const theme of themeNames) source[theme].example = token('number', 1);
  source.graphite.example = token('dimension', '1px');
  assert.throws(() => renderMetadata(source), /Inconsistent theme token type/);
});

test('renderMetadata rejects a token missing from one supported theme', () => {
  const source = readSources();
  for (const theme of themeNames) source[theme].example = token('number', 1);
  delete source.graphite.example;
  assert.throws(() => renderMetadata(source), /Missing theme token/);
});

test('render rejects an explicitly empty color scheme instead of defaulting it', () => {
  const source = readSources();
  source.graphite.$extensions = { palm: { colorScheme: '' } };
  assert.throws(() => render(source), /Invalid color scheme for graphite/);
});

test('renderMetadata rejects an invalid literal before generating public values', () => {
  const source = readSources();
  source.foundation.font.weight.regular.$value = 99;
  assert.throws(() => renderMetadata(source), /Invalid fontWeight token: font\.weight\.regular/);
});

test('alias references must occupy the entire value and name a target', () => {
  const target = token('string', 'ease-in-out');
  for (const value of ['prefix{target}', '{target}suffix', '{}']) {
    assert.throws(() => validate(new Map([['target', target], ['alias', token('string', value)]])), undefined, value);
  }
  assert.doesNotThrow(() => validate(new Map([['target', target], ['alias', token('string', '{target}')]])));
});

test('validate rejects token types outside the supported literal types', () => {
  assert.throws(() => validate(new Map([['example', token('unsupported', '1')]])), /Invalid unsupported token/);
});

test('scalar CSS literal types reject string-like arrays without coercion', () => {
  for (const [type, value] of [['color', '#112233'], ['dimension', '12px'], ['duration', '1ms']]) {
    assert.throws(() => validate(new Map([['example', token(type, [value])]])), undefined, type);
  }
});

test('render preserves an explicitly supplied subset of alternate themes', () => {
  const source = readSources();
  delete source.paper;
  const css = render(source);
  assert.doesNotMatch(css, /\[data-palm-theme="paper"\]/);
  for (const name of themeNames.filter(name => name !== 'paper')) {
    assert.ok(css.includes(`[data-palm-theme="${name}"] {`), name);
  }
  assert.match(css, /\[data-palm-theme="graphite"\] \{\s+color-scheme: dark;/);
});

test('render uses the existing dark default when scheme extension metadata is absent', () => {
  for (const extensions of [undefined, {}, { palm: {} }]) {
    const source = readSources();
    if (extensions === undefined) delete source.graphite.$extensions;
    else source.graphite.$extensions = extensions;
    assert.match(render(source), /\[data-palm-theme="graphite"\] \{\s+color-scheme: dark;/);
  }
});
