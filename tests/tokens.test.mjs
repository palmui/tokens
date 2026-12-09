import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { flatten, validate, render, themeNames } from '../scripts/build-tokens.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const foundation = load('tokens/foundation.json');
const themes = Object.fromEntries(themeNames.map(name => [name, load(`tokens/themes/${name}.json`)]));
const { midnight, graphite } = themes;
const themeCount = themeNames.length;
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
const value = (theme,path) => flatten(theme).get(path).$value;
const resolvedColor = (theme, path) => {
  const color = value(theme, path);
  return color.startsWith('{') ? resolvedColor(theme, color.slice(1, -1)) : color;
};

test('contrast oracle detects low contrast and rejects ambiguous or invalid colors', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#123456', '#123456'), 1);
  assert.ok(contrast('#767676', '#ffffff') >= 4.5);
  assert.ok(contrast('#777777', '#ffffff') < 4.5);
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
  const scope = render().match(/\[data-palm-theme="ember"\] \{([^}]+)\}/)?.[1];
  assert.ok(scope, 'Missing Ember theme scope');
  assert.match(scope, /--palm-color-bg-canvas: #000000;/);
  assert.match(scope, /--palm-dialog-background: var\(--palm-color-bg-surface-raised\);/);
  assert.match(scope, /--palm-color-accent-default: #d63f00;/);
  assert.match(scope, /--palm-color-focus: #fc4c01;/);
});

test('Alternate palettes emit the appropriate browser color schemes', () => {
  const css = render();
  assert.ok(/\[data-palm-theme="slate"\] \{\s+color-scheme: dark;/.test(css), 'Missing Slate dark scheme');
  assert.ok(/\[data-palm-theme="carbon"\] \{\s+color-scheme: dark;/.test(css), 'Missing Carbon dark scheme');
  assert.ok(/\[data-palm-theme="smoke"\] \{\s+color-scheme: dark;/.test(css), 'Missing Smoke dark scheme');
  assert.ok(/\[data-palm-theme="porcelain"\] \{\s+color-scheme: light;/.test(css), 'Missing Porcelain light scheme');
  assert.ok(/\[data-palm-theme="paper"\] \{\s+color-scheme: light;/.test(css), 'Missing Paper light scheme');
  assert.ok(lightness(value(themes.porcelain, 'color.bg.backdrop')) < lightness(value(themes.porcelain, 'color.bg.canvas')));
});

test('Radius scopes rebind component aliases independently of theme scopes', () => {
  const css = render();
  for (const radius of ['soft', 'sharp', 'smooth', 'rounded']) {
    const scope = css.match(new RegExp(`\\[data-palm-radius="${radius}"\\] \\{([^}]+)\\}`))?.[1];
    assert.ok(scope, `Missing ${radius} radius scope`);
    assert.match(scope, /--palm-tabs-radius: var\(--palm-radius-control\)/);
    assert.match(scope, /--palm-tabs-pill-radius: var\(--palm-radius-control\)/);
    assert.match(scope, /--palm-select-popup-radius: var\(--palm-radius-popup\)/);
    assert.match(scope, /--palm-nav-menu-popup-radius: var\(--palm-radius-popup\)/);
  }
  assert.equal(foundation.radius.smooth.$value, '12px');
  assert.equal(foundation.radius.rounded.$value, '{radius.full}');
  assert.match(css.match(/\[data-palm-radius="rounded"\] \{([^}]+)\}/)[1], /--palm-radius-popup: var\(--palm-radius-smooth\)/);
});

test('DTCG syntax and alias dependency graph are valid in every theme',()=>{
  for(const theme of Object.values(themes)){
    const graph = new Map([...flatten(foundation),...flatten(theme),...flatten(components)]);
    validate(graph);
  }
});
test('Missing aliases, cycles, and type-mismatched references are rejected',()=>{
  assert.throws(()=>validate(new Map([['a',{$type:'color',$value:'{absent}'}]])),/Missing reference/);
  assert.throws(()=>validate(new Map([['a',{$type:'color',$value:'{b}'}],['b',{$type:'color',$value:'{a}'}]])),/Circular reference/);
  assert.throws(()=>validate(new Map([['a',{$type:'dimension',$value:'{b}'}],['b',{$type:'color',$value:'#ffffff'}]])),/Type mismatch/);
});
test('Component aliases resolve in the correct theme scope',()=>{
  const css=render();
  assert.match(css,/:root,\s*\[data-palm-theme="midnight"\]/);
  assert.match(css,/\[data-palm-theme="graphite"\]/);
  assert.match(css,/--palm-button-primary-background: var\(--palm-color-action-primary-background\)/);
  assert.match(css,/--palm-field-border: var\(--palm-color-border-field-filled\)/);
  assert.equal(css.split('--palm-select-background: var(--palm-color-bg-surface);').length-1,themeCount);
  assert.equal(css.split('--palm-select-option-selected-text: var(--palm-color-accent-text);').length-1,themeCount);
  assert.match(css,/--palm-color-accent-default: #bb90f5/);
  assert.match(css,/--palm-color-accent-default: #2b549b/);
});

test('Every component namespace is emitted for every theme',()=>{
  const css=render();
  for (const theme of Object.keys(themes)) {
    const scope=css.match(new RegExp(`\\[data-palm-theme="${theme}"\\] \\{([^}]+)\\}`))?.[1];
    assert.ok(scope, `Missing ${theme} theme scope`);
    for(const path of flatten(components).keys()){
      const declaration=`--palm-${path.replaceAll('.', '-')}:`;
      assert.equal(scope.split(declaration).length-1,1,`Missing ${theme} component token: ${path}`);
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
  const css=render();
  assert.ok(css.includes('--palm-color-bg-surface-inset: #262629;'));
  assert.ok(css.includes('--palm-color-bg-surface-hover: #242427;'));
  assert.equal(css.split('--palm-card-inset-background: var(--palm-color-bg-surface-inset);').length-1,themeCount);
  assert.equal(css.split('--palm-card-hover-background: var(--palm-color-bg-surface-hover);').length-1,themeCount);
});

test('Address card and Personal information hover states keep exact Midnight colors',()=>{
  assert.equal(value(midnight,'color.bg.surface-hover'),'#242427');
  assert.equal(value(midnight,'color.bg.row-hover'),'#2a2a2d');
  for(const theme of Object.values(themes)){
    assert.ok(contrast(value(theme,'color.text.primary'),value(theme,'color.bg.row-hover'))>=4.5);
  }
  const css=render();
  assert.ok(css.includes('--palm-color-bg-row-hover: #2a2a2d;'));
  assert.equal(css.split('--palm-list-row-hover-background: var(--palm-color-bg-row-hover);').length-1,themeCount);
});

test('Named blue, white, green, yellow and red palette roles resolve in every theme',()=>{
  const roles = ['blue','white','green','yellow','red'];
  const meanings = { info:'blue', success:'green', warning:'yellow', danger:'red' };
  for(const [name,theme] of Object.entries(themes)){
    const tokens=flatten(theme);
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
  const css=render();
  for(const role of roles) assert.equal(css.split('--palm-color-palette-'+role+': ').length-1,themeCount);
  for(const [meaning,hue] of Object.entries(meanings)){
    assert.equal(css.split('--palm-color-feedback-'+meaning+': var(--palm-color-palette-'+hue+');').length-1,themeCount);
  }
});

test('All six color tones resolve in every theme and meet WCAG AA on all component surfaces',()=>{
  const names = ['white','blue','accent','green','yellow','red'];
  const resolve = (all, path) => {
    const node = all.get(path);
    assert.ok(node, 'Missing token '+path);
    const raw = node.$value;
    return typeof raw === 'string' && /^\{[a-z0-9.-]+\}$/i.test(raw)
      ? resolve(all, raw.slice(1,-1)) : raw;
  };
  for(const [themeName,theme] of Object.entries(themes)){
    const all = new Map([...flatten(foundation),...flatten(theme),...flatten(components)]);
    validate(all);
    for(const name of names){
      const pick = slot => resolve(all, 'color.tone.'+name+'.'+slot);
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
