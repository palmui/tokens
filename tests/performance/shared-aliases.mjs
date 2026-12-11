// Comparative diagnostic; no machine-dependent acceptance threshold is implied.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, platform, arch } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentPath = fileURLToPath(new URL('../../scripts/build-tokens.mjs', import.meta.url));
const [baselineArg, candidateArg = currentPath] = process.argv.slice(2);
if (!baselineArg) throw new Error('Usage: node tests/performance/shared-aliases.mjs BASELINE_MODULE [CANDIDATE_MODULE]');
const baselinePath = resolve(baselineArg);
const candidatePath = resolve(candidateArg);
const baseline = await import(pathToFileURL(baselinePath));
const candidate = await import(pathToFileURL(candidatePath));
const { readSources } = await import(pathToFileURL(currentPath));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const token = $value => ({ $type: 'number', $value });
const samples = 7;
const stat = values => ({ median: [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)], min: Math.min(...values), max: Math.max(...values), samples: values });
function measure(fn, repetitions) {
  const start = performance.now();
  for (let i = 0; i < repetitions; i++) fn();
  return (performance.now() - start) / repetitions;
}
function compare(a, b, repetitions) {
  // Two untimed warmup batches and alternating order reduce first-run and order bias.
  for (let i = 0; i < 2; i++) { measure(a, repetitions); measure(b, repetitions); }
  const av = [], bv = [];
  for (let i = 0; i < samples; i++) {
    if (i % 2 === 0) { av.push(measure(a, repetitions)); bv.push(measure(b, repetitions)); }
    else { bv.push(measure(b, repetitions)); av.push(measure(a, repetitions)); }
  }
  const as = stat(av), bs = stat(bv);
  return { repetitions, baselineMs: as, candidateMs: bs, ratio: bs.median / as.median };
}
const results = [];
for (const [depth, leaves] of [[16, 64], [64, 256]]) {
  // One independent numeric root, a shared chain and a fan-out of aliases.
  const graph = new Map([['auditPerf.root', token(2)]]);
  for (let i = 0; i < depth; i++) graph.set('auditPerf.chain' + i, token(`{auditPerf.${i ? 'chain' + (i - 1) : 'root'}}`));
  for (let i = 0; i < leaves; i++) graph.set('auditPerf.leaf' + i, token(`{auditPerf.chain${depth - 1}}`));
  const source = readSources();
  assert.ok(!Object.hasOwn(source.foundation, 'auditPerf'));
  source.foundation.auditPerf = Object.fromEntries([...graph].map(([key, value]) => [key.slice('auditPerf.'.length), value]));
  const graphBefore = structuredClone(graph), sourceBefore = structuredClone(source);
  const validate = mod => () => mod.validate(graph);
  validate(baseline)(); validate(candidate)();
  const expected = baseline.renderMetadata(source), actual = candidate.renderMetadata(source);
  // Output equivalence is required for a like-for-like benchmark; the fixture
  // also has an independent literal oracle for every alias in all eight themes.
  assert.deepEqual(actual, expected);
  for (const result of [expected, actual]) {
    const values = JSON.parse(result.json);
    assert.deepEqual(Object.keys(values).sort(), ['carbon', 'ember', 'graphite', 'midnight', 'paper', 'porcelain', 'slate', 'smoke']);
    for (const theme of Object.values(values)) for (const key of graph.keys()) assert.equal(theme[key], 2, key);
  }
  const validation = compare(validate(baseline), validate(candidate), 15);
  const metadata = compare(() => baseline.renderMetadata(source), () => candidate.renderMetadata(source), 3);
  assert.deepEqual(graph, graphBefore);
  assert.deepEqual(source, sourceBefore);
  results.push({ depth, leaves, nodes: graph.size, validation, metadata });
}
console.log(JSON.stringify({ node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model, baselineSha256: hash(baselinePath), candidateSha256: hash(candidatePath), warmupBatches: 2, pairedSamples: samples, results }, null, 2));
