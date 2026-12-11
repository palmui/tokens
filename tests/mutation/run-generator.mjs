import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../', import.meta.url));
const baseline = process.env.PALM_BASE_DTS_SHA;
const compiler = process.env.PALM_TSC;
if (!/^[a-f0-9]{64}$/.test(baseline ?? '') || !compiler) {
  throw new Error('Provide the trusted clean-build declaration SHA256 and pinned TypeScript executable.');
}
function run(args, cwd) {
  const child = spawnSync(process.execPath, args, { cwd, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exitCode = child.status ?? 1;
  return child.status === 0;
}
function check(root) {
  const tests = readdirSync(join(root, 'tests')).filter(name => name.endsWith('.test.mjs')).sort();
  if (!run(['scripts/build-tokens.mjs'], root) || !run(['--test', '--test-concurrency=1', ...tests.map(name => 'tests/' + name)], root)) return;
  // Recompile the independent consumer only when the declarations differ.
  const declaration = readFileSync(join(root, 'dist', 'index.d.ts'));
  if (createHash('sha256').update(declaration).digest('hex') !== baseline) {
    const consumer = mkdtempSync(join(tmpdir(), 'palm-tokens-mutation-consumer-'));
    try {
      const installed = join(consumer, 'node_modules', '@palmui', 'tokens');
      mkdirSync(installed, { recursive: true });
      for (const entry of ['package.json', 'dist', 'tokens']) {
        cpSync(join(root, entry), join(installed, entry), { recursive: true });
      }
      cpSync(join(root, 'tests', 'package-contracts.mjs'), join(consumer, 'package-contracts.mjs'));
      writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}\n');
      run(['package-contracts.mjs', root, compiler], consumer);
    } finally {
      rmSync(consumer, { recursive: true, force: true });
    }
  }
}
// Stryker can run multiple commands in the same instrumented sandbox.
// Copy its instrumented source and inherit the active-mutant environment,
// but never build or delete dist in that shared sandbox.
const work = mkdtempSync(join(tmpdir(), 'palm-tokens-mutant-'));
try {
  for (const entry of ['scripts', 'tokens', 'tests', 'package.json']) {
    cpSync(join(source, entry), join(work, entry), { recursive: true });
  }
  check(work);
} finally {
  rmSync(work, { recursive: true, force: true });
}
