import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { flatten, validate, render } from '../scripts/build-tokens.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const foundation = load('tokens/foundation.json');
// The supported theme list comes from the public README, not the generator.
const themeNames = ['midnight', 'graphite', 'ember', 'slate', 'carbon', 'smoke', 'porcelain', 'paper'];
const themes = Object.fromEntries(themeNames.map(name => [name, load(`tokens/themes/${name}.json`)]));
const { midnight, graphite } = themes;
const components = load('tokens/components.json');
const lightness = hex => {
  // Contrast of translucent colors depends on the backdrop; this oracle
  // accepts only opaque RGB rather than silently discarding the alpha byte.
  assert.match(hex, /^#[0-9a-f]{6}(?:ff)?$/i, 'Expected opaque RGB for contrast: ' + hex);
  const rgb = [1,3,5].map(offset => parseInt(hex.slice(offset, offset+2), 16)/255);
  const linear = rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2];
};
const contrast = (a,b) => { const x=lightness(a), y=lightness(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
// Read the canonical source independently of the compiler's flatten/resolver.
function sourceGraph(...groups) {
  const result = new Map();
  const pending = groups.map(group => ['', group]);
  while (pending.length) {
    const [prefix, group] = pending.pop();
    for (const [key, node] of Object.entries(group)) {
      if (key.startsWith('$')) continue;
      const path = prefix ? prefix + '.' + key : key;
      if (!Object.hasOwn(node, '$value')) {
        pending.push([path, node]);
        continue;
      }
      assert.ok(!result.has(path), 'Duplicate source path: ' + path);
      result.set(path, node);
    }
  }
  return result;
}
function resolveSource(graph, path) {
  const seen = new Set();
  for (;;) {
    assert.ok(!seen.has(path), 'Circular source reference: ' + path);
    seen.add(path);
    const node = graph.get(path);
    assert.ok(node, 'Missing source token: ' + path);
    const raw = node.$value;
    if (typeof raw !== 'string' || !raw.startsWith('{') || !raw.endsWith('}')) return raw;
    const target = raw.slice(1, -1);
    assert.equal(graph.get(target)?.$type, node.$type, 'Alias type: ' + path);
    path = target;
  }
}
const sourceByTheme = new Map(Object.values(themes).map(theme => [theme, sourceGraph(theme)]));
const value = (theme, path) => {
  const node = sourceByTheme.get(theme).get(path);
  assert.ok(node, 'Missing source token: ' + path);
  return node.$value;
};
const resolvedColor = (theme, path) => resolveSource(sourceByTheme.get(theme), path);

// The generated theme and radius rules are flat declarations. Inspect the
// selected rule, not global text occurrence counts shared by unrelated themes.
function scopeDeclarations(css, attribute, name) {
  const selector = `[data-palm-${attribute}="${name}"]`;
  const scopes = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(match =>
    match[1].split(',').some(part => part.trim() === selector));
  assert.equal(scopes.length, 1, 'Expected one scope: ' + selector);
  return declarationMap(scopes[0][2], selector);
}
function declarationMap(body, selector) {
  const result = new Map();
  for (const declaration of body.split(';')) {
    const text = declaration.trim();
    if (!text) continue;
    const colon = text.indexOf(':');
    assert.ok(colon > 0, 'Invalid declaration in ' + selector);
    const key = text.slice(0, colon).trim();
    assert.ok(!result.has(key), `Duplicate declaration ${selector}: ${key}`);
    result.set(key, text.slice(colon + 1).trim());
  }
  return result;
}
const cssName = path => '--palm-' + path.split('.').join('-');
function expectedDeclaration(node) {
  const raw = node.$value;
  if (typeof raw === 'string' && raw.startsWith('{') && raw.endsWith('}')) return `var(${cssName(raw.slice(1, -1))})`;
  if (Array.isArray(raw)) {
    // Canonical source font stacks contain named fonts and unquoted generic
    // or platform family keywords; the literal serialization test independently
    // exercises the distinction between quoted names and generic fallbacks.
    const keywords = new Set(['system-ui', 'sans-serif', 'serif', 'monospace', 'ui-monospace', '-apple-system', 'BlinkMacSystemFont']);
    return raw.map(name => keywords.has(name) ? name : JSON.stringify(name)).join(', ');
  }
  return node.$type === 'color' ? raw.toLowerCase() : String(raw);
}

test('contrast oracle detects low contrast and rejects ambiguous or invalid colors', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#123456', '#123456'), 1);
  assert.ok(contrast('#767676', '#ffffff') >= 4.5);
  assert.ok(contrast('#777777', '#ffffff') < 4.5);
  assert.ok(contrast('#949494', '#ffffff') >= 3);
  assert.ok(contrast('#959595', '#ffffff') < 3);
  assert.ok(Math.abs(contrast('#ff0000', '#000000') - 5.252) < 1e-12);
  assert.ok(Math.abs(contrast('#0000ff', '#000000') - 2.444) < 1e-12);
  assert.equal(contrast('#FFFFFF', '#123456'), contrast('#123456', '#FFFFFF'));
  assert.equal(contrast('#000000ff', '#ffffff'), 21);
  for (const invalid of ['#00000000', '#00000080', '#xyzxyz', '#12345', 'transparent']) {
    assert.throws(() => contrast(invalid, '#ffffff'), /Expected opaque RGB/);
  }
});

test('Graphite separates the canvas, preview, surfaces, and control states', () => {
  const background = name => lightness(resolvedColor(graphite, 'color.bg.' + name));
  for (const [lower, upper] of [
    ['canvas', 'preview'], ['preview', 'surface'], ['surface', 'surface-raised'],
    ['surface', 'surface-hover'], ['surface', 'row-hover'],
    ['surface-raised', 'control'], ['control', 'hover'], ['control', 'selected'],
  ]) {
    assert.ok(background(lower) < background(upper), `Graphite ${upper} should be lighter than ${lower}`);
  }
});

test('Ember emits an isolated palette with a black canvas and orange accent', () => {
  const scope = scopeDeclarations(render(), 'theme', 'ember');
  assert.equal(scope.get('--palm-color-bg-canvas'), '#000000');
  assert.equal(scope.get('--palm-dialog-background'), 'var(--palm-color-bg-surface-raised)');
  assert.equal(scope.get('--palm-color-accent-default'), '#d63f00');
  assert.equal(scope.get('--palm-color-focus'), '#fc4c01');
});

test('Alternate palettes emit the appropriate browser color schemes', () => {
  const css = render();
  const schemes = { midnight: 'dark', graphite: 'dark', ember: 'dark', slate: 'dark', carbon: 'dark', smoke: 'dark', porcelain: 'light', paper: 'light' };
  for (const [theme, scheme] of Object.entries(schemes)) {
    assert.equal(scopeDeclarations(css, 'theme', theme).get('color-scheme'), scheme, theme);
  }
  assert.ok(lightness(value(themes.porcelain, 'color.bg.backdrop')) < lightness(value(themes.porcelain, 'color.bg.canvas')));
});

test('Radius scopes rebind component aliases independently of theme scopes', () => {
  const css = render();
  const graph = sourceGraph(foundation, midnight, components);
  const roles = new Set(['radius.control', 'radius.card', 'radius.popup']);
  // Determine the complete set of dependent component aliases by following
  // the canonical source graph, not by using the compiler's radius filter.
  const dependent = new Map();
  for (const [componentPath, node] of sourceGraph(components)) {
    let path = componentPath;
    const visited = new Set();
    for (;;) {
      assert.ok(!visited.has(path), 'Circular source reference: ' + path);
      visited.add(path);
      const raw = graph.get(path)?.$value;
      if (typeof raw !== 'string' || !raw.startsWith('{') || !raw.endsWith('}')) break;
      path = raw.slice(1, -1);
      if (roles.has(path)) {
        dependent.set(cssName(componentPath), expectedDeclaration(node));
        break;
      }
    }
  }
  for (const radius of ['soft', 'sharp', 'smooth', 'rounded']) {
    const scope = scopeDeclarations(css, 'radius', radius);
    assert.deepEqual([...scope.keys()].sort(), [...roles].map(cssName).concat([...dependent.keys()]).sort(), radius + ': radius scopes must not override unrelated tokens');
    for (const [name, expected] of dependent) assert.equal(scope.get(name), expected, radius + ': ' + name);
    assert.equal(scope.get('--palm-tabs-radius'), 'var(--palm-radius-control)', radius);
    assert.equal(scope.get('--palm-tabs-pill-radius'), 'var(--palm-radius-control)', radius);
    assert.equal(scope.get('--palm-select-popup-radius'), 'var(--palm-radius-popup)', radius);
    assert.equal(scope.get('--palm-nav-menu-popup-radius'), 'var(--palm-radius-popup)', radius);
  }
  assert.equal(foundation.radius.smooth.$value, '12px');
  assert.equal(foundation.radius.rounded.$value, '{radius.full}');
  assert.equal(scopeDeclarations(css, 'radius', 'rounded').get('--palm-radius-popup'), 'var(--palm-radius-smooth)');
});

test('radius scopes rebind direct and transitive component aliases to the card radius', () => {
  const source = structuredClone({ foundation, ...themes, components });
  source.components['audit-card'] = {
    radius: { $type: 'dimension', $value: '{radius.card}' },
    nested: { $type: 'dimension', $value: '{audit-card.radius}' },
  };
  const css = render(source);
  for (const radius of ['soft', 'sharp', 'smooth', 'rounded']) {
    const scope = scopeDeclarations(css, 'radius', radius);
    assert.equal(scope.get('--palm-audit-card-radius'), 'var(--palm-radius-card)', radius);
    assert.equal(scope.get('--palm-audit-card-nested'), 'var(--palm-audit-card-radius)', radius);
  }
});

test('DTCG syntax and alias dependency graph are valid in every theme', () => {
  for (const [name, theme] of Object.entries(themes)) {
    const graph = sourceGraph(foundation, theme, components);
    for (const path of graph.keys()) resolveSource(graph, path);
    const actual = new Map([...flatten(foundation), ...flatten(theme), ...flatten(components)]);
    assert.deepEqual(actual, graph, name + ': compiler token inventory');
    validate(actual);
  }
});

test('Missing aliases, cycles, and type-mismatched references are rejected',()=>{
  assert.throws(()=>validate(new Map([['a',{$type:'color',$value:'{absent}'}]])),/Missing reference/);
  assert.throws(()=>validate(new Map([['a',{$type:'color',$value:'{b}'}],['b',{$type:'color',$value:'{a}'}]])),/Circular reference/);
  assert.throws(()=>validate(new Map([['a',{$type:'dimension',$value:'{b}'}],['b',{$type:'color',$value:'#ffffff'}]])),/Type mismatch/);
});
test('Component aliases resolve in the correct theme scope', () => {
  const css = render();
  assert.match(css, /:root,\s*\[data-palm-theme="midnight"\]/);
  for (const theme of themeNames) {
    const scope = scopeDeclarations(css, 'theme', theme);
    assert.equal(scope.get('--palm-button-primary-background'), 'var(--palm-color-action-primary-background)', theme);
    assert.equal(scope.get('--palm-field-border'), 'var(--palm-color-border-field-filled)', theme);
    assert.equal(scope.get('--palm-select-background'), 'var(--palm-color-bg-surface)', theme);
    assert.equal(scope.get('--palm-select-option-selected-text'), 'var(--palm-color-accent-text)', theme);
  }
  assert.equal(scopeDeclarations(css, 'theme', 'midnight').get('--palm-color-accent-default'), '#bb90f5');
  assert.equal(scopeDeclarations(css, 'theme', 'graphite').get('--palm-color-accent-default'), '#2b549b');
});

test('Every component namespace is emitted for every theme', () => {
  const css = render();
  const expected = sourceGraph(components);
  for (const theme of themeNames) {
    const scope = scopeDeclarations(css, 'theme', theme);
    for (const [path, node] of expected) {
      assert.equal(scope.get(cssName(path)), expectedDeclaration(node), `${theme}: component token ${path}`);
    }
  }
});

test('The root CSS scope preserves every foundation token', () => {
  const css = render();
  // The standalone root rule declares the shared foundation before the
  // separately scoped default theme and reduced-motion override.
  const rootScope = css.match(/^:root\s*\{([^{}]*)\}/m);
  assert.ok(rootScope, 'Missing standalone foundation root');
  const actual = declarationMap(rootScope[1], ':root foundation');
  const expected = sourceGraph(foundation);
  assert.deepEqual([...actual.keys()].sort(), ['color-scheme', ...[...expected.keys()].map(cssName)].sort());
  assert.equal(actual.get('color-scheme'), 'dark');
  for (const [path, node] of expected) {
    assert.equal(actual.get(cssName(path)), expectedDeclaration(node), 'Foundation: ' + path);
  }
});

test('Every theme emits its own semantic color values', () => {
  const css = render();
  for (const [theme, source] of Object.entries(themes)) {
    const scope = scopeDeclarations(css, 'theme', theme);
    const palette = sourceGraph(source);
    const componentPaths = [...sourceGraph(components).keys()];
    // Theme changes must not reset the independent density, radius or motion axes.
    const expected = ['color-scheme', ...[...palette.keys(), ...componentPaths].map(cssName)];
    assert.deepEqual([...scope.keys()].sort(), expected.sort(), `${theme}: unrelated tokens must not be overridden`);
    for (const [path, node] of palette) {
      assert.equal(scope.get(cssName(path)), expectedDeclaration(node), `${theme}: theme token ${path}`);
    }
  }
});

test('Exact Midnight inset and order-hover colors are theme tokens',()=>{
  assert.equal(value(midnight,'color.bg.surface-inset'),'#262629');
  assert.equal(value(midnight,'color.bg.surface-hover'),'#242427');
  for(const theme of Object.values(themes)){
    for(const key of ['color.bg.surface-inset','color.bg.surface-hover']) assert.match(value(theme,key),/^#[0-9a-f]{6}$/);
    assert.ok(contrast(value(theme,'color.text.secondary'),value(theme,'color.bg.surface-inset'))>=4.5);
  }
  const css = render();
  const scope = scopeDeclarations(css, 'theme', 'midnight');
  assert.equal(scope.get('--palm-color-bg-surface-inset'), '#262629');
  assert.equal(scope.get('--palm-color-bg-surface-hover'), '#242427');
  for (const theme of themeNames) {
    const declarations = scopeDeclarations(css, 'theme', theme);
    assert.equal(declarations.get('--palm-card-inset-background'), 'var(--palm-color-bg-surface-inset)', theme);
    assert.equal(declarations.get('--palm-card-hover-background'), 'var(--palm-color-bg-surface-hover)', theme);
  }
});

test('Address card and Personal information hover states keep exact Midnight colors',()=>{
  assert.equal(value(midnight,'color.bg.surface-hover'),'#242427');
  assert.equal(value(midnight,'color.bg.row-hover'),'#2a2a2d');
  for(const theme of Object.values(themes)){
    assert.ok(contrast(value(theme,'color.text.primary'),value(theme,'color.bg.row-hover'))>=4.5);
  }
  const css = render();
  assert.equal(scopeDeclarations(css, 'theme', 'midnight').get('--palm-color-bg-row-hover'), '#2a2a2d');
  for (const theme of themeNames) {
    assert.equal(scopeDeclarations(css, 'theme', theme).get('--palm-list-row-hover-background'), 'var(--palm-color-bg-row-hover)', theme);
  }
});

test('Named blue, white, green, yellow and red palette roles resolve in every theme',()=>{
  const roles = ['blue','white','green','yellow','red'];
  const meanings = { info:'blue', success:'green', warning:'yellow', danger:'red' };
  for(const [name,theme] of Object.entries(themes)){
    const tokens=sourceGraph(theme);
    for(const role of roles){
      const paletteValue=value(theme,'color.palette.'+role);
      assert.match(paletteValue,/^#[0-9a-f]{6}$/);
      if (role !== 'white') {
        const ratio=contrast(paletteValue,value(theme,'color.bg.surface'));
        assert.ok(ratio>=4.5,`${name}: palette.${role} on surface ${ratio.toFixed(2)}:1`);
      }
    }
    assert.equal(value(theme,'color.palette.white'),'#ffffff');
    for(const [meaning,hue] of Object.entries(meanings)){
      assert.equal(tokens.get('color.feedback.'+meaning).$value,'{color.palette.'+hue+'}');
      const ratio=contrast(value(theme,'color.palette.'+hue),value(theme,'color.feedback.'+meaning+'-soft'));
      assert.ok(ratio>=4.5,`${name}: ${meaning} status contrast ${ratio.toFixed(2)}:1`);
    }
  }
  assert.equal(value(midnight,'color.accent.default'),'#bb90f5');
  const css = render();
  for (const [theme, source] of Object.entries(themes)) {
    const scope = scopeDeclarations(css, 'theme', theme);
    for (const role of roles) assert.equal(scope.get('--palm-color-palette-' + role), value(source, 'color.palette.' + role), theme + '/' + role);
    for (const [meaning, hue] of Object.entries(meanings)) {
      assert.equal(scope.get('--palm-color-feedback-' + meaning), 'var(--palm-color-palette-' + hue + ')', theme + '/' + meaning);
    }
  }
});

test('All six color tones resolve in every theme and meet WCAG AA on all component surfaces',()=>{
  const names = ['white','blue','accent','green','yellow','red'];
  for(const [themeName,theme] of Object.entries(themes)){
    const all = sourceGraph(foundation, theme, components);
    for(const name of names){
      const pick = slot => resolveSource(all, 'color.tone.'+name+'.'+slot);
      const pairs = [
        ['on','fill'], ['on','hover'], ['text','soft'], ['body','soft']
      ];
      for(const [fg,bg] of pairs){
        const ratio = contrast(pick(fg),pick(bg));
        assert.ok(ratio >= 4.5,themeName+'.'+name+' '+fg+' on '+bg+': '+ratio.toFixed(2)+':1');
      }
      assert.equal(all.get('color.tone.'+name+'.body').$type,'color');
    }
  }
  for (const theme of Object.values(themes)) {
    assert.equal(theme.color.tone.accent.fill.$value,'{color.accent.default}');
    assert.equal(theme.color.tone.white.soft.$value,'{color.palette.white}');
  }
});

test('Built CSS matches the source token compiler',()=>{
  const built = readFileSync(join(root,'dist/palm.css'),'utf8');
  assert.equal(built,render());
});
test('Regular text and primary buttons meet 4.5:1 WCAG contrast',()=>{
  for(const [name,theme] of Object.entries(themes)){
    const pairs=[
      ['text.primary','bg.canvas'],
      ['text.secondary','bg.surface'],
      ['text.weak','bg.control'],
      ['accent.on','accent.default'],
      ['accent.on','accent.hover'],
      ['accent.text','accent.soft'],
      ['action.primary.foreground','action.primary.background'],
      ['action.primary.foreground','action.primary.hover'],
    ];
    for(const [fg,bg] of pairs){
      const actual=contrast(resolvedColor(theme,'color.'+fg),resolvedColor(theme,'color.'+bg));
      assert.ok(actual>=4.5,`${name}: ${fg} on ${bg} is only ${actual.toFixed(2)}:1`);
    }
  }
});
test('Control boundaries and focus cues meet 3:1 on their adjacent surfaces',()=>{
  const failures = [];
  for(const [name,theme] of Object.entries(themes)){
    const resolve = path => resolvedColor(theme, path);
    const check = (fg, bg) => {
      const ratio = contrast(resolve('color.' + fg), resolve('color.' + bg));
      if (ratio < 3) failures.push(`${name}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1`);
    };
    for (const [mark, track] of [['mark', 'track'], ['active-mark', 'active-fill']]) {
      check('selection.' + mark, 'selection.' + track);
    }
    const surroundings = ['canvas', 'preview', 'surface', 'surface-raised'];
    for (const [appearance, fill] of [['field', 'field-card'], ['field-filled', 'field-card'], ['field-page', 'field-page']]) {
      for (const state of ['', '-hover', '-focus']) {
        for (const surface of [...surroundings, fill]) check('border.' + appearance + state, 'bg.' + surface);
      }
    }
    for (const surface of [...surroundings, 'control', 'hover', 'selected', 'row-hover']) {
      check('focus', 'bg.' + surface);
      check('border.control', 'bg.' + surface);
    }
  }
  assert.deepEqual(failures, []);
});

test('Labels, icons with text, placeholders and feedback colors are legible across the seven common surfaces', () => {
  const failures = [];
  for (const [name, theme] of Object.entries(themes)) {
    const check = (fg, bg) => {
      const ratio = contrast(resolvedColor(theme, 'color.' + fg), resolvedColor(theme, 'color.' + bg));
      if (ratio < 4.5) failures.push(`${name}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1`);
    };
    for (const surface of ['canvas', 'preview', 'surface', 'surface-raised', 'control', 'row-hover', 'hover']) {
      for (const fg of ['text.primary', 'text.secondary', 'text.muted', 'accent.text', 'feedback.success', 'feedback.warning', 'feedback.danger', 'feedback.info']) {
        check(fg, 'bg.' + surface);
      }
    }
    for (const surface of ['field-page', 'field-card', 'field-borderless', 'field-borderless-hover', 'field-borderless-focus',
      'field-borderless-raised', 'field-borderless-raised-hover', 'field-borderless-raised-focus']) {
      check('text.field-placeholder', 'bg.' + surface);
    }
  }
  assert.deepEqual(failures, []);
});
