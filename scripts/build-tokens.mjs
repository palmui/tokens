import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
const pathPattern = /^[a-zA-Z0-9.-]+$/;
// CSS #RRGGBB and #RRGGBBAA (alpha=00 creates a transparent fill).
const colorPattern = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const dimensionPattern = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)$/;
const durationPattern = /^\d+(?:\.\d+)?(?:ms|s)$/;

export const flatten = (input, prefix = '', result = new Map()) => {
  for (const [key, value] of Object.entries(input)) {
    if (key.startsWith('$')) continue;
    if (!pathPattern.test(key)) throw new Error(`Invalid token key: ${key}`);
    const name = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && Object.hasOwn(value, '$value')) {
      if (result.has(name)) throw new Error(`Duplicate token: ${name}`);
      result.set(name, value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      flatten(value, name, result);
    } else {
      throw new Error(`Malformed token: ${name}`);
    }
  }
  return result;
};
export const variableName = path => `--palm-${path.replaceAll('.', '-')}`;
const refs = /^\{([a-zA-Z0-9.-]+)\}$/;
const genericFont = new Set(['system-ui', 'sans-serif', 'serif', 'monospace', 'ui-monospace', '-apple-system', 'BlinkMacSystemFont']);


// CSSOM string serialization: keep the name literal instead of interpreting
// source strings as CSS. NULL has no literal representation in CSS strings.
const cssString = value => '"' + value.replace(/[\u0000-\u001f\u007f"\\]/g, char => {
  if (char === '\0') return '\ufffd';
  if (char === '"' || char === '\\') return '\\' + char;
  return '\\' + char.charCodeAt(0).toString(16) + ' ';
}) + '"';

const toCSS = (node, path) => {
  const { $type: type, $value: value } = node;
  if (typeof value === 'string' && refs.test(value)) return `var(${variableName(value.match(refs)[1])})`;
  if (type === 'fontFamily') {
    if (!Array.isArray(value) || !value.length || value.some(v => typeof v !== 'string')) throw new Error(`Invalid font list: ${path}`);
    return value.map(v => genericFont.has(v) ? v : cssString(v)).join(', ');
  }
  if (type === 'color' && typeof value === 'string' && colorPattern.test(value)) return value.toLowerCase();
  if (type === 'dimension' && typeof value === 'string' && dimensionPattern.test(value)) return value;
  if (type === 'duration' && typeof value === 'string' && durationPattern.test(value)) return value;
  if (type === 'fontWeight' && Number.isInteger(value) && value >= 100 && value <= 900) return String(value);
  if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (type === 'string' && typeof value === 'string' && /^[a-z0-9().,\s-]+$/i.test(value)) return value;
  throw new Error(`Invalid ${type} token: ${path}`);
};

export const validate = tokens => {
  const visited = new Set(), active = new Set(), names = new Map();
  for (const path of tokens.keys()) {
    const name = variableName(path);
    if (names.has(name)) throw new Error(`CSS variable collision: ${names.get(name)} and ${path}`);
    names.set(name, path);
  }
  const visit = path => {
    if (active.has(path)) throw new Error(`Circular reference at ${path}`);
    if (visited.has(path)) return;
    const node = tokens.get(path);
    if (!node) throw new Error(`Missing token: ${path}`);
    active.add(path);
    const value = node.$value;
    if (typeof value === 'string' && refs.test(value)) {
      const targetPath = value.match(refs)[1];
      const target = tokens.get(targetPath);
      if (!target) throw new Error(`Missing reference: ${path} -> ${targetPath}`);
      if (node.$type !== target.$type) throw new Error(`Type mismatch: ${path} -> ${targetPath}`);
      visit(targetPath);
    }
    toCSS(node, path);
    active.delete(path);
    visited.add(path);
  };
  for (const path of tokens.keys()) visit(path);
};
const declarations = tokens => [...tokens].map(([path, node]) => `  ${variableName(path)}: ${toCSS(node, path)};`).join('\n');
const add = (...groups) => {
  const result = new Map();
  for (const group of groups) {
    for (const [path, node] of flatten(group)) {
      if (result.has(path)) throw new Error(`Duplicate token across groups: ${path}`);
      result.set(path, node);
    }
  }
  validate(result);
  return result;
};
export const themeNames = Object.freeze(['midnight', 'graphite', 'ember', 'slate', 'carbon', 'smoke', 'porcelain', 'paper']);
export const readSources = () => ({
  foundation: load('tokens/foundation.json'),
  ...Object.fromEntries(themeNames.map(name => [name, load(`tokens/themes/${name}.json`)])),
  components: load('tokens/components.json')
});
export const render = (source = readSources()) => {
  const base = add(source.foundation);
  const midnight = add(source.foundation, source.midnight, source.components);
  const alternateThemes = themeNames.slice(1).filter(name => source[name] !== undefined);
  const shared = declarations(base);
  const componentPaths = new Set(flatten(source.components).keys());
  const themeVars = tokens => declarations(new Map([...tokens].filter(([path]) => path.startsWith('color.') || componentPaths.has(path))));
  const alternateScopes = alternateThemes.map(name => {
    const theme = source[name];
    const scheme = theme.$extensions?.palm?.colorScheme ?? 'dark';
    if (scheme !== 'light' && scheme !== 'dark') throw new Error(`Invalid color scheme for ${name}: ${scheme}`);
    return `[data-palm-theme="${name}"] {
  color-scheme: ${scheme};
${themeVars(add(source.foundation, theme, source.components))}
}`;
  }).join('\n\n');
  // Custom properties resolve aliases where they are declared, before inheritance.
  // Rebind dependent component aliases at radius roots, including nested roots.
  const followsRadius = path => {
    const target = String(midnight.get(path)?.$value).match(refs)?.[1];
    return !!target && (target === 'radius.control' || target === 'radius.card' || target === 'radius.popup' || followsRadius(target));
  };
  const radiusVars = declarations(new Map([...midnight].filter(([path]) => componentPaths.has(path) && followsRadius(path))));
  return `/* Generated from tokens/*.json. Do not edit this file directly. */
:root {
  color-scheme: dark;
${shared}
}

:root,
[data-palm-theme="midnight"] {
  color-scheme: dark;
${themeVars(midnight)}
}

${alternateScopes}

[data-palm-density="compact"] {
  --palm-control-height: var(--palm-control-height-sm);
}
[data-palm-radius="soft"] {
  --palm-radius-control: ${toCSS(base.get('radius.control'), 'radius.control')};
  --palm-radius-card: ${toCSS(base.get('radius.card'), 'radius.card')};
  --palm-radius-popup: ${toCSS(base.get('radius.popup'), 'radius.popup')};
${radiusVars}
}
[data-palm-radius="sharp"] {
  --palm-radius-control: var(--palm-radius-xs);
  --palm-radius-card: var(--palm-radius-sm);
  --palm-radius-popup: var(--palm-radius-xs);
${radiusVars}
}
[data-palm-radius="smooth"] {
  --palm-radius-control: var(--palm-radius-smooth);
  --palm-radius-card: var(--palm-radius-xl);
  --palm-radius-popup: var(--palm-radius-smooth);
${radiusVars}
}
[data-palm-radius="rounded"] {
  --palm-radius-control: var(--palm-radius-rounded);
  --palm-radius-card: var(--palm-radius-xl);
  --palm-radius-popup: var(--palm-radius-smooth);
${radiusVars}
}
@media (prefers-reduced-motion: reduce) {
  :root { --palm-motion-duration-fast: 0ms; --palm-motion-duration-normal: 0ms; }
}
`;
};

/** Generate framework-independent, immutable runtime metadata and typed names. */
export function renderMetadata(source = readSources()) {
  const values = {};
  const types = new Map();
  const names = new Set();
  for (const theme of themeNames) {
    const graph = add(source.foundation, source[theme], source.components);
    const resolved = new Map();
    function resolveValue(path) {
      if (resolved.has(path)) return resolved.get(path);
      const node = graph.get(path);
      const raw = node.$value;
      const reference = typeof raw === 'string' ? raw.match(refs) : null;
      const value = reference ? resolveValue(reference[1]) : raw;
      resolved.set(path, value);
      return value;
    }
    for (const [path, node] of graph) {
      if (types.has(path) && types.get(path) !== node.$type) {
        throw new Error('Inconsistent theme token type: ' + path);
      }
      names.add(path);
      types.set(path, node.$type);
    }
    values[theme] = Object.fromEntries([...graph.keys()].sort().map(path => [path, resolveValue(path)]));
  }
  const tokenNames = [...names].sort();
  for (const theme of themeNames) {
    for (const name of tokenNames) {
      if (!Object.hasOwn(values[theme], name)) throw new Error('Missing theme token: ' + theme + '/' + name);
    }
  }
  const cssVariables = Object.fromEntries(tokenNames.map(name => [name, variableName(name)]));
  const js = [
    '// Generated from tokens/*.json. Do not edit.',
    'function freeze(value) { if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; }',
    'export const themeNames = freeze(' + JSON.stringify(themeNames) + ');',
    'export const tokenNames = freeze(' + JSON.stringify(tokenNames) + ');',
    'export const cssVariables = freeze(' + JSON.stringify(cssVariables, null, 2) + ');',
    'export const tokenValues = freeze(' + JSON.stringify(values, null, 2) + ');',
    'export function cssVariable(name) { if (!Object.hasOwn(cssVariables, name)) throw new RangeError("Unknown token: " + name); return cssVariables[name]; }',
    'export function getToken(theme, name) { if (!Object.hasOwn(tokenValues, theme)) throw new RangeError("Unknown theme: " + theme); if (!Object.hasOwn(cssVariables, name)) throw new RangeError("Unknown token: " + name); return tokenValues[theme][name]; }',
    '',
  ].join('\n');
  const declarations = [
    '// Generated from tokens/*.json. Do not edit.',
    'export declare const themeNames: readonly [' + themeNames.map(t => JSON.stringify(t)).join(', ') + '];',
    'export type ThemeName = typeof themeNames[number];',
    'export interface TokenValues {',
    ...tokenNames.map(name => '  readonly ' + JSON.stringify(name) + ': ' + (types.get(name) === 'fontFamily' ? 'readonly string[]' : ['number', 'fontWeight'].includes(types.get(name)) ? 'number' : 'string') + ';'),
    '}',
    'export type TokenName = keyof TokenValues;',
    'export declare const tokenNames: readonly TokenName[];',
    'export declare const cssVariables: {',
    ...tokenNames.map(name => '  readonly ' + JSON.stringify(name) + ': ' + JSON.stringify(cssVariables[name]) + ';'),
    '};',
    'export declare const tokenValues: Readonly<Record<ThemeName, TokenValues>>;',
    'export declare function cssVariable<Name extends TokenName>(name: Name): typeof cssVariables[Name];',
    'export declare function getToken<Name extends TokenName>(theme: ThemeName, name: Name): TokenValues[Name];',
    '',
  ].join('\n');
  return { js, declarations, json: JSON.stringify(values, null, 2) + '\n' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = readSources();
  const css = render(source);
  const metadata = renderMetadata(source);
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist/palm.css'), css);
  writeFileSync(join(root, 'dist/index.js'), metadata.js);
  writeFileSync(join(root, 'dist/index.d.ts'), metadata.declarations);
  writeFileSync(join(root, 'dist/resolved.json'), metadata.json);
  process.stdout.write(`Generated dist/palm.css (${css.length} characters)\n`);
}
