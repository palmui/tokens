import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const source = fileURLToPath(new URL('../../', import.meta.url));

test('concurrent mutation commands leave shared input and output untouched', async t => {
  const shared = mkdtempSync(join(tmpdir(), 'palm-mutation-isolation-'));
  t.after(() => rmSync(shared, { recursive: true, force: true }));
  for (const entry of ['scripts', 'tokens', 'tests', 'package.json']) {
    cpSync(join(source, entry), join(shared, entry), { recursive: true });
  }
  const dist = join(shared, 'dist');
  mkdirSync(dist);
  const sentinel = 'caller-owned artifact\n';
  writeFileSync(join(dist, 'sentinel.txt'), sentinel);
  // Stryker command workers can share an instrumented source directory.
  // Running clean inputs concurrently must never remove another invocation's files.
  const results = await Promise.allSettled(Array.from({ length: 3 }, () =>
    exec(process.execPath, ['tests/mutation/run-generator.mjs'], { cwd: shared, maxBuffer: 1024 * 1024 })
  ));
  assert.deepEqual(readdirSync(dist), ['sentinel.txt'], 'runner must not write or clear shared dist');
  assert.equal(readFileSync(join(dist, 'sentinel.txt'), 'utf8'), sentinel);
  for (const result of results) {
    assert.equal(result.status, 'fulfilled', result.reason?.message);
  }
});
