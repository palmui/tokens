# Palm UI Tokens

Framework-independent, zero-runtime-dependency design tokens. All eight themes and the existing CSS contract are preserved from the original Palm UI workspace.

## Usage

```sh
npm install @palmui/tokens
```

```ts
import '@palmui/tokens/palm.css';
import { cssVariable, getToken, themeNames } from '@palmui/tokens';

cssVariable('color.bg.canvas'); // --palm-color-bg-canvas
getToken('midnight', 'color.bg.canvas'); // #0d0d0f
```

The example targets the npm package once published. Until then, install a pinned Git revision or use `npm pack` from a checkout.

Theme values in JavaScript are immutable, resolved source values (not computed DOM values). CSS uses aliases and supports nested theme scopes and consumer overrides. Themes: midnight, graphite, ember, slate, carbon, smoke, porcelain, paper. Set `data-palm-theme` on a theme root; use `data-palm-density="compact"` and `data-palm-radius="soft|sharp|smooth|rounded"` for orthogonal adjustments. Midnight is the default.

## Development

- `tokens/foundation.json`: shared primitive tokens.
- `tokens/themes/`: semantic palettes.
- `tokens/components.json`: component aliases.
- `npm run build`: compile CSS, typed ESM metadata, and resolved JSON into `dist/`.
- `npm test`: validate token graphs, themes, contrast, runtime exports and generated artifacts.
- `npm pack`: build an installable tarball. No external build dependencies.

Changes to token names or values must be deliberate. Tests of component markup and visual demonstrations belong to the styles, components and gallery repositories; the original workspace remains unchanged.

Package release and open-source license selection are pending.
