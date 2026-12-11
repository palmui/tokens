import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const baseline = process.env.PALM_BASE_DTS_SHA;
const compiler = process.env.PALM_TSC;
if (!/^[a-f0-9]{64}$/.test(baseline ?? '') || !compiler) {
  throw new Error('Provide the trusted clean-build declaration SHA256 and pinned TypeScript executable.');
}
function run(args, cwd = root) {
  const child = spawnSync(process.execPath, args, { cwd, stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exitCode = child.status ?? 1;
  return child.status === 0;
}
// Each mutation must generate its own artifacts. Never test stale dist files
// left by a previous build or a write-removal mutant.
rmSync(join(root, 'dist'), { recursive: true, force: true });
const tests = readdirSync(join(root, 'tests')).filter(name => name.endsWith('.test.mjs')).sort();
if (!run(['scripts/build-tokens.mjs']) || !run(['--test', '--test-concurrency=1', ...tests.map(name => 'tests/' + name)])) {
  process.exit(process.exitCode ?? 1);
}
// Only recompile the independent consumer if declarations differ from the
// clean baseline. The package manifest and TS fixture are not mutation targets.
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
