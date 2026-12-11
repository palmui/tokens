"""Exercise the published CSS contract in a real browser, without compiler helpers."""
import argparse
import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
# Expected values from the reviewed canonical theme sources, not generated metadata.
THEMES = {
    "midnight": ("dark", "#0d0d0f", "#bb90f5", "#252529", "#d1acff"),
    "graphite": ("dark", "#191919", "#2b549b", "#303030", "#6d9afb"),
    "ember": ("dark", "#000000", "#fafafa", "#262626", "#fc4c01"),
    "slate": ("dark", "#14191e", "#8bd6bd", "#2d3842", "#9fe2d4"),
    "carbon": ("dark", "#0a0a0a", "#e5e5e5", "#232323", "#b3b3b3"),
    "smoke": ("dark", "#131313", "#ffffff", "#171717", "#739bf2"),
    "porcelain": ("light", "#ffffff", "#18181b", "#ffffff", "#52525b"),
    "paper": ("light", "#e9efec", "#28574b", "#f8fbf9", "#28574b"),
}
RADII = {"soft": ("9px", "18px", "9px"), "sharp": ("4px", "6px", "4px"),
         "smooth": ("12px", "18px", "12px"), "rounded": ("999px", "18px", "12px")}


def rgb(hex_color):
    return "rgb({}, {}, {})".format(*(int(hex_color[i:i+2], 16) for i in (1, 3, 5)))


def probe(key, attrs="", content=""):
    return f'<section id="{key}" {attrs}><div class="canvas"></div><div class="button"></div><div class="dialog"></div>{content}</section>'


def load(page, css, html):
    page.set_content(html)
    page.add_style_tag(content=css + "\n" + """
.canvas { background-color: var(--palm-color-bg-canvas); outline-color: var(--palm-color-focus); }
.button { background-color: var(--palm-button-primary-background); height: var(--palm-control-height); border-radius: var(--palm-tooltip-radius); }
.dialog { background-color: var(--palm-dialog-background); border-radius: var(--palm-radius-card); transition-property: opacity; transition-duration: var(--palm-dialog-motion-duration); }
""")


def check(page, key, theme, radius="soft", compact=False, reduced=False, overrides=None):
    actual = page.locator("#" + key).evaluate("""el => {
      const s = getComputedStyle(el);
      const canvas = getComputedStyle(el.querySelector(':scope > .canvas'));
      const button = getComputedStyle(el.querySelector(':scope > .button'));
      const dialog = getComputedStyle(el.querySelector(':scope > .dialog'));
      const value = name => s.getPropertyValue('--palm-' + name).trim();
      return {scheme: s.colorScheme, canvas: canvas.backgroundColor,
        focus: canvas.outlineColor, button: button.backgroundColor, dialog: dialog.backgroundColor,
        height: button.height, control: value('radius-control'), card: dialog.borderTopLeftRadius,
        popup: value('radius-popup'), tooltip: button.borderTopLeftRadius,
        tabs: value('tabs-radius'), select: value('select-popup-radius'),
        fast: value('motion-duration-fast'), normal: value('motion-duration-normal'),
        duration: dialog.transitionDuration};
    }""")
    scheme, canvas, button, dialog, focus = THEMES[theme]
    control, card, popup = RADII[radius]
    expected = dict(scheme=scheme, canvas=rgb(canvas), focus=rgb(focus), button=rgb(button),
                    dialog=rgb(dialog), height="36px" if compact else "44px", control=control,
                    card=card, popup=popup, tooltip=control, tabs=control, select=popup,
                    fast="0ms" if reduced else "120ms", normal="0ms" if reduced else "180ms",
                    duration="0s" if reduced else "0.18s")
    expected.update(overrides or {})
    if actual != expected:
        differences = {k: (expected[k], actual[k]) for k in expected if actual[k] != expected[k]}
        raise AssertionError(f"{key} theme={theme} radius={radius} compact={compact} reduced={reduced}: {differences}")


def default_and_root_themes(page, css):
    load(page, css, probe("root"))
    check(page, "root", "midnight")
    for theme in THEMES:
        page.locator("html").evaluate("(el, theme) => el.dataset.palmTheme = theme", theme)
        check(page, "root", theme)
    page.locator("html").evaluate("el => delete el.dataset.palmTheme")
    check(page, "root", "midnight")


def nested_themes(page, css):
    html = "".join(probe("outer-" + outer, f'data-palm-theme="{outer}"',
        "".join(probe(f"nested-{outer}-{inner}", f'data-palm-theme="{inner}"') for inner in THEMES))
        for outer in THEMES)
    load(page, css, html)
    for outer in THEMES:
        check(page, "outer-" + outer, outer)
        for inner in THEMES:
            check(page, f"nested-{outer}-{inner}", inner)


def orthogonal_axes(page, css):
    html = "".join(
        probe(f"same-{theme}-{radius}", f'data-palm-theme="{theme}" data-palm-radius="{radius}" data-palm-density="compact"') +
        probe(f"radius-parent-{theme}-{radius}", f'data-palm-radius="{radius}" data-palm-density="compact"',
              probe(f"radius-first-{theme}-{radius}", f'data-palm-theme="{theme}"')) +
        probe(f"theme-parent-{theme}-{radius}", f'data-palm-theme="{theme}"',
              probe(f"theme-first-{theme}-{radius}", f'data-palm-radius="{radius}" data-palm-density="compact"'))
        for theme in THEMES for radius in RADII)
    load(page, css, html)
    for theme in THEMES:
        for radius in RADII:
            for order in ("same", "radius-first", "theme-first"):
                check(page, f"{order}-{theme}-{radius}", theme, radius, compact=True)
            check(page, f"radius-parent-{theme}-{radius}", "midnight", radius, compact=True)
            check(page, f"theme-parent-{theme}-{radius}", theme)


def nested_radius_and_removal(page, css):
    load(page, css, probe("outer", 'data-palm-theme="paper" data-palm-density="compact" data-palm-radius="rounded"',
                         probe("inner", 'data-palm-theme="ember" data-palm-radius="sharp"')))
    check(page, "outer", "paper", "rounded", compact=True)
    check(page, "inner", "ember", "sharp", compact=True)
    page.locator("#inner").evaluate("el => delete el.dataset.palmRadius")
    check(page, "inner", "ember", "rounded", compact=True)
    page.locator("#outer").evaluate("el => delete el.dataset.palmDensity")
    check(page, "inner", "ember", "rounded")
    page.locator("#inner").evaluate("el => delete el.dataset.palmTheme")
    check(page, "inner", "paper", "rounded")


def local_theme_override(page, css):
    load(page, css, probe("outer", 'data-palm-theme="graphite" style="--palm-color-accent-default: #123456"',
                         probe("child") + probe("nested", 'data-palm-theme="paper"')) +
                    probe("sibling", 'data-palm-theme="graphite"'))
    override = {"button": rgb("#123456")}
    check(page, "outer", "graphite", overrides=override)
    check(page, "child", "graphite", overrides=override)
    check(page, "nested", "paper")
    check(page, "sibling", "graphite")
    page.locator("#outer").evaluate("el => el.style.removeProperty('--palm-color-accent-default')")
    check(page, "child", "graphite")


def reduced_motion(page, css):
    page.emulate_media(reduced_motion="reduce")
    load(page, css, probe("root", content="".join(probe(theme, f'data-palm-theme="{theme}"') for theme in THEMES)))
    check(page, "root", "midnight", reduced=True)
    for theme in THEMES:
        check(page, theme, theme, reduced=True)
    page.emulate_media(reduced_motion="no-preference")
    check(page, "root", "midnight")
    for theme in THEMES:
        check(page, theme, theme)


def literal_font_names(page, css):
    # Compare computed values to an independently written CSS reference, using
    # hexadecimal escapes for the reference rather than the generator's format.
    names = ['A"B', 'C\\D', '"Quoted"', 'Ångström 字体', 'A\nB', 'C\rD', 'E\fF', 'G\tH', 'I\x7fJ', 'K\0L', 'serif']
    reference = r'"A\22 B", "C\5c D", "\22 Quoted\22 ", "Ångström 字体", "A\a B", "C\d D", "E\c F", "G\9 H", "I\7f J", "K�L", serif'
    generated = subprocess.run(['node', '--input-type=module', '-e', """
      import { render, readSources } from './scripts/build-tokens.mjs';
      const source = readSources();
      source.foundation.font.family.sans.$value = JSON.parse(process.argv[1]);
      process.stdout.write(render(source));
    """, json.dumps(names)], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    page.set_content('<div id="actual"></div><div id="expected"></div>')
    page.add_style_tag(content=generated + '\n#actual { font-family: var(--palm-font-family-sans); }')
    result = page.evaluate("""reference => {
      const expected = document.getElementById('expected');
      expected.style.fontFamily = reference;
      return { supported: CSS.supports('font-family', reference),
        expected: getComputedStyle(expected).fontFamily,
        actual: getComputedStyle(document.getElementById('actual')).fontFamily };
    }""", reference)
    assert result['supported'], 'Independent CSS reference must parse'
    assert result['expected'] != 'serif', result
    assert result['actual'] == result['expected'], result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["chromium", "firefox", "webkit"], required=True)
    parser.add_argument("--executable-path", help="Optional local browser executable")
    args = parser.parse_args()
    css = (ROOT / "dist/palm.css").read_text(encoding="utf-8")
    cases = (default_and_root_themes, nested_themes, orthogonal_axes, nested_radius_and_removal, local_theme_override, reduced_motion, literal_font_names)
    results = []
    with sync_playwright() as pw:
        options = {"executable_path": args.executable_path} if args.executable_path else {}
        browser = getattr(pw, args.browser).launch(**options)
        print(f"ENGINE {args.browser} {browser.version}", flush=True)
        for case in cases:
            page = browser.new_page(reduced_motion="no-preference")
            try:
                case(page, css)
                result = dict(case=case.__name__, status="passed")
            except Exception as error:
                result = dict(case=case.__name__, status="failed", detail=str(error))
            finally:
                page.close()
            results.append(result)
            print(json.dumps(result), flush=True)
        browser.close()
    passed = sum(r["status"] == "passed" for r in results)
    print(f"RESULT {passed}/{len(results)} passed", flush=True)
    return int(passed != len(results))


if __name__ == "__main__":
    raise SystemExit(main())
