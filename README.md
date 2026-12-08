# Palm UI Tokens

Framework-independent design tokens for eight themes, with CSS custom properties, typed JavaScript values and JSON exports. No runtime dependencies.

## Use

This README describes the 0.1.0 source package. Registry availability is not assumed. With Node.js 20.19+, run `npm pack` in a trusted, pinned checkout and install the generated archive:

```sh
npm install /path/to/palmui-tokens-0.1.0.tgz
```

In a CSS-aware application:

```ts
import '@palmui/tokens/palm.css';
import { cssVariable, getToken } from '@palmui/tokens';

cssVariable('color.bg.canvas'); // --palm-color-bg-canvas
getToken('midnight', 'color.bg.canvas'); // #0d0d0f
```

```html
<section data-palm-theme="paper" data-palm-density="compact" data-palm-radius="smooth">
  <!-- Your content -->
</section>
```

Themes: midnight (default), graphite, ember, slate, carbon, smoke, porcelain, paper. Density and radius are independent; compact density uses `data-palm-density="compact"`. Radius values: soft, sharp, smooth, rounded. Nested theme scopes and CSS overrides are supported.

## Public API

| Export | Meaning |
| --- | --- |
| `themeNames` | Readonly tuple of supported theme names. |
| `tokenNames` | Readonly array of token paths. |
| `cssVariables` | Readonly map of token paths to CSS variable names. |
| `tokenValues` | Readonly map of themes to resolved token values. |
| `cssVariable(name)` | Returns the CSS variable name for a typed token path; unknown paths throw RangeError. |
| `getToken(theme, name)` | Returns the typed resolved source value; unknown themes or paths throw RangeError. |

Type exports: `ThemeName`, `TokenName` and `TokenValues`. Both functions preserve the selected token's return type. JavaScript values are immutable source values, not computed DOM values.

Other package entry points: `palm.css`, `resolved.json`, `foundation.json`, `components.json`, and `themes/<name>.json` (under `@palmui/tokens/`).

Use with [Palm UI Styles](https://github.com/palmui/styles) or independently. [Explore themes](https://palmui.github.io/).

License: UNLICENSED; no open-source license is assigned.
