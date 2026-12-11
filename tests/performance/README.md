# Shared alias performance diagnostics

Compare a trusted, pinned baseline generator with the current checkout under the same runtime and workload:

```sh
node tests/performance/shared-aliases.mjs /path/to/baseline/scripts/build-tokens.mjs
```

An optional second module path enables a separate diagnostic candidate (e.g. an isolated mutation). Both modules receive the current checkout's explicit source fixture. The script compares a shared chain plus fan-out at 81 and 321 nodes, including metadata across all eight themes. It verifies literal resolved values, matching generated outputs and preservation of caller-owned inputs before reporting paired median/min/max and raw milliseconds per operation. Two warmup batches, seven alternating-order paired batches; run without competing workloads. Record the module hashes, Node/OS/CPU and raw samples. No runtime dependencies or generated artifacts are added.

This is deliberately outside `npm test`: no stable machine-independent timing budget has been approved. A ratio is diagnostic evidence, not an automatic acceptance decision. Compare multiple runs and explain noise before setting an agreed budget.
