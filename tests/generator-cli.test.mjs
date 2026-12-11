import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Exercise the same generator module used by npm build and the source tests,
// with a disposable checkout so imports cannot hide writes behind existing dist.
function withCheckout(t) {
  const root = mkdtempSync(join(tmpdir(), 'palm-tokens-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const entry of ['scripts', 'tokens']) {
    cpSync(fileURLToPath(new URL('../' + entry, import.meta.url)), join(root, entry), { recursive: true });
  }
  return root;
}

function run(root, args) {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('importing the generator does not create or overwrite build artifacts', t => {
  const root = withCheckout(t);
  const args = ['--input-type=module', '-e', "import { renderMetadata } from './scripts/build-tokens.mjs'; if (!renderMetadata().js) process.exitCode = 1;"];
  const entry = 'consumer.mjs';
  writeFileSync(join(root, entry), "import { renderMetadata } from './scripts/build-tokens.mjs'; if (!renderMetadata().js) process.exitCode = 1;\n");
  for (const invocation of [args, [entry]]) {
    assert.equal(run(root, invocation), '');
    assert.equal(existsSync(join(root, 'dist')), false, 'import must not build the package');
  }
  run(root, ['scripts/build-tokens.mjs']);
  const files = readdirSync(join(root, 'dist')).sort();
  const before = files.map(file => readFileSync(join(root, 'dist', file)));
  // Deliberately change a canonical input after the build. A subsequent import
  // must not implicitly rebuild, even if the existing artifacts are now stale.
  const path = join(root, 'tokens/themes/midnight.json');
  const source = JSON.parse(readFileSync(path, 'utf8'));
  source.color.bg.canvas.$value = '#123456';
  writeFileSync(path, JSON.stringify(source));
  for (const invocation of [args, [entry]]) {
    assert.equal(run(root, invocation), '');
    assert.deepEqual(readdirSync(join(root, 'dist')).sort(), files);
    assert.deepEqual(files.map(file => readFileSync(join(root, 'dist', file))), before);
  }
});

// The CLI must generate the distributable artifacts from an empty checkout.
test('running the generator creates the four distributable files with current source values', t => {
  const root = withCheckout(t);
  const path = join(root, 'tokens/themes/midnight.json');
  const source = JSON.parse(readFileSync(path, 'utf8'));
  source.color.bg.canvas.$value = '#123456';
  writeFileSync(path, JSON.stringify(source));
  run(root, ['scripts/build-tokens.mjs']);
  const dist = join(root, 'dist');
  assert.deepEqual(readdirSync(dist).sort(), ['index.d.ts', 'index.js', 'palm.css', 'resolved.json']);
  assert.equal(JSON.parse(readFileSync(join(dist, 'resolved.json'), 'utf8')).midnight['color.bg.canvas'], '#123456');
  assert.match(readFileSync(join(dist, 'palm.css'), 'utf8'), /--palm-color-bg-canvas: #123456;/);
  // Import the actual generated ESM in its package context.
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  run(root, ['--input-type=module', '-e', "import assert from 'node:assert/strict'; import { getToken } from './dist/index.js'; assert.equal(getToken('midnight', 'color.bg.canvas'), '#123456');"]);
});

test('running the generator again replaces stale artifacts in an existing output directory', t => {
  const root = withCheckout(t);
  run(root, ['scripts/build-tokens.mjs']);
  const path = join(root, 'tokens/themes/midnight.json');
  const source = JSON.parse(readFileSync(path, 'utf8'));
  source.color.bg.canvas.$value = '#123456';
  writeFileSync(path, JSON.stringify(source));
  run(root, ['scripts/build-tokens.mjs']);
  const dist = join(root, 'dist');
  assert.deepEqual(readdirSync(dist).sort(), ['index.d.ts', 'index.js', 'palm.css', 'resolved.json']);
  assert.equal(JSON.parse(readFileSync(join(dist, 'resolved.json'), 'utf8')).midnight['color.bg.canvas'], '#123456');
  assert.match(readFileSync(join(dist, 'palm.css'), 'utf8'), /--palm-color-bg-canvas: #123456;/);
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  run(root, ['--input-type=module', '-e', "import assert from 'node:assert/strict'; import { getToken } from './dist/index.js'; assert.equal(getToken('midnight', 'color.bg.canvas'), '#123456');"]);
});
