import test from 'node:test';
import assert from 'node:assert/strict';
import { render, renderMetadata, readSources } from '../scripts/build-tokens.mjs';

// Observe the CSS consumer contract, not the compiler's internal formatter.
function declaration(css, name) {
  const match = css.match(new RegExp(`^\\s*--palm-${name}\\s*:\\s*([^;]+);`, 'm'));
  assert.ok(match, `Missing CSS declaration: ${name}`);
  return match[1].trim();
}

test('CSS font family preserves a quoted named font and a generic fallback', () => {
  const source = readSources();
  source.foundation.font.family.sans.$value = ['123 Font', 'sans-serif', 'serif'];
  assert.equal(declaration(render(source), 'font-family-sans'), '"123 Font", sans-serif, serif');
});

test('CSS emits numeric font weights without units', () => {
  const source = readSources();
  source.foundation.font.weight.regular.$value = 500;
  assert.equal(declaration(render(source), 'font-weight-regular'), '500');
});

test('CSS emits fractional numbers without units', () => {
  const source = readSources();
  source.foundation.font.leading.body.$value = 1.25;
  assert.equal(declaration(render(source), 'font-leading-body'), '1.25');
});

test('CSS preserves the accepted easing expression', () => {
  const source = readSources();
  source.foundation.motion.easing.standard.$value = 'cubic-bezier(0.1, 0.2, 0.3, 1)';
  assert.equal(declaration(render(source), 'motion-easing-standard'), 'cubic-bezier(0.1, 0.2, 0.3, 1)');
});

test('font-family list entries are literal names rather than alias references', () => {
  const source = readSources();
  source.foundation.font.family.sans.$value = ['{font.family.mono}'];
  assert.equal(declaration(render(source), 'font-family-sans'), '"{font.family.mono}"');
  const values = JSON.parse(renderMetadata(source).json);
  for (const theme of Object.values(values)) {
    assert.deepEqual(theme['font.family.sans'], ['{font.family.mono}']);
  }
});

test('CSS font family preserves literal quotation marks and backslashes', () => {
  const source = readSources();
  const names = ['A"B', 'C\\D', '"Quoted"', 'Ångström 字体', 'serif'];
  source.foundation.font.family.sans.$value = names;
  assert.equal(declaration(render(source), 'font-family-sans'), String.raw`"A\"B", "C\\D", "\"Quoted\"", "Ångström 字体", serif`);
  for (const theme of Object.values(JSON.parse(renderMetadata(source).json))) {
    assert.deepEqual(theme['font.family.sans'], names);
  }
});

test('CSS font family represents control characters with CSS code point escapes', () => {
  const source = readSources();
  const names = ['A\nB', 'C\rD', 'E\fF', 'G\tH', 'I\u007fJ', 'K\0L', 'serif'];
  source.foundation.font.family.sans.$value = names;
  assert.equal(declaration(render(source), 'font-family-sans'), String.raw`"A\a B", "C\d D", "E\c F", "G\9 H", "I\7f J", "K�L", serif`);
  for (const theme of Object.values(JSON.parse(renderMetadata(source).json))) {
    assert.deepEqual(theme['font.family.sans'], names);
  }
});
