# Computed CSS contracts

The fixture exercises built `dist/palm.css` in a real browser, independently of compiler helpers and generated metadata. Expected theme colors and axis values are reviewed literals from the canonical sources. No component styles or JavaScript adapters are loaded.

From the package root, build with `npm run build`, then use Python with Playwright 1.57.0 and the matching installed engine:

```sh
python -m playwright install chromium firefox webkit
python tests/browser/contracts.py --browser chromium
python tests/browser/contracts.py --browser firefox
python tests/browser/contracts.py --browser webkit
```

For an already installed local browser, supply `--executable-path`. Report the actual engine version printed by the runner. CI runs all three engines on `test-audit` without publishing a package. Seven named contract groups cover default/root themes, nested themes, independent axes, removal of nested scope attributes, same-scope CSS overrides, reduced-motion changes, and literal font family serialization. The font fixture renders a synthetic source and compares computed font-family with an independent hexadecimal-escape reference. These are computed-style checks, not whole-component, real-device Safari, or full accessibility acceptance. Reduced motion is checked for the existing fast/normal duration roles only; no new policy for emphasis is imposed. The synthetic dialog transition changes opacity only, so palette and radius assertions measure the cascade rather than transitional intermediate values.
