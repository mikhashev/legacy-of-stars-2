"""`tools/i18n/scan_ui.py` (L2, the static half) on small trees built for the purpose.

Each kind of literal text must be found, and what is not text must not be.  The real
interface is not judged here: `python tools/i18n/scan_ui.py` is a command of its own.
"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("los_i18n_scan_ui", ROOT / "tools" / "i18n" / "scan_ui.py")
scan_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(scan_module)

CLEAN = '''import { t } from "../i18n";

export function Panel({ year, open }: { year: number; open: boolean }) {
  const label = t("panel.title");
  return (
    <section className="panel wide" data-testid="region-status" title={t("panel.title")} aria-label={label}>
      <h2>{t("panel.year", { year })}</h2>
      <p class="sep"> · — 12 % ({year}) &middot; &#183;</p>
      <input type="text" placeholder={open ? t("panel.open") : t("panel.closed")} />
      {open && <b>{t("panel.open")}</b>}
      {" "}
      {`${year}`}
    </section>
  );
}
'''


def scan(files: dict):
    """`(exit code, finding lines)` for a tree holding `files` under web/src/."""
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        for name, source in files.items():
            path = root / "web" / "src" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(source, encoding="utf-8", newline="\n")
        code, lines, _summary = scan_module.scan(root)
        return code, lines


def component(body: str) -> str:
    return f'export function C({{ a, b }}: {{ a: boolean; b: string }}) {{\n  return (\n{body}\n  );\n}}\n'


class ScanUiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Without node or the parser the tool says so and exits 2; then there is nothing to test.
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "web" / "src" / "ui" / "Clean.tsx"
            path.parent.mkdir(parents=True)
            path.write_text(CLEAN, encoding="utf-8", newline="\n")
            code, _lines, summary = scan_module.scan(Path(folder))
        if code == scan_module.CANNOT_RUN:
            raise unittest.SkipTest(f"the scan cannot run here: {summary}")

    def findings(self, body: str):
        code, lines = scan({"ui/Thing.tsx": component(body)})
        self.assertIn(code, (scan_module.OK, scan_module.FOUND))
        self.assertEqual(code == scan_module.FOUND, bool(lines))
        return lines

    def assertFinds(self, body: str, *needles: str):
        lines = self.findings(body)
        self.assertEqual(len(lines), 1, lines)
        for needle in needles:
            self.assertIn(needle, lines[0])

    def test_a_clean_file_passes(self):
        code, lines = scan({"ui/Clean.tsx": CLEAN})
        self.assertEqual((code, lines), (scan_module.OK, []))

    def test_text_between_tags_is_found(self):
        self.assertFinds("    <p>\n      Nothing yet.\n    </p>", "ui/Thing.tsx:4:", "text in JSX", "Nothing yet.")

    def test_cyrillic_text_is_found_on_its_own_line(self):
        # The lines above hold Cyrillic too: a parser that counted bytes would report a later line.
        body = "    <div>\n      {/* заметка: этот комментарий длинный и кириллический */}\n      <p>Пока ничего</p>\n    </div>"
        self.assertFinds(body, "ui/Thing.tsx:5:", "text in JSX", "Пока ничего")

    def test_a_title_literal_is_found(self):
        self.assertFinds('    <section title="Program status" />', "ui/Thing.tsx:3:", "title is a literal", "Program status")

    def test_an_aria_label_in_a_template_literal_is_found(self):
        self.assertFinds("    <button aria-label={`Close ${b}`} />", "aria-label is a literal", "Close")

    def test_a_placeholder_in_a_conditional_is_found(self):
        lines = self.findings('    <input placeholder={a ? "Seed (optional)" : t("start.seed")} />')
        self.assertEqual(len(lines), 1, lines)
        self.assertIn("placeholder is a literal", lines[0])
        self.assertIn("Seed (optional)", lines[0])

    def test_a_fallback_after_a_logical_operator_is_found(self):
        self.assertFinds('    <img alt={b || "Star map"} />', "alt is a literal", "Star map")
        self.assertFinds('    <img alt={b ?? "Star map"} />', "alt is a literal", "Star map")
        self.assertFinds('    <img alt={"Map of " + b} />', "alt is a literal", "Map of")

    def test_a_string_literal_child_is_found(self):
        self.assertFinds('    <p>{"All action points spent."}</p>', "string literal as a JSX child", "All action points spent.")
        self.assertFinds('    <p>{a ? "full" : t("map.reduced")}</p>', "string literal as a JSX child", "full")
        self.assertFinds('    <p>{a && "reduced"}</p>', "string literal as a JSX child", "reduced")
        self.assertFinds("    <p>{`Generation ${b}`}</p>", "string literal as a JSX child", "Generation")

    def test_what_is_not_text_is_not_found(self):
        for body in (
            '    <p className="note warm" id="x" key="k" role="status" data-kind="reply-window">{t("a.b")}</p>',
            '    <p>{t(a ? "key.one" : "key.two")}</p>',
            '    <p>{a === true && b !== "en" ? t("x") : null}</p>',
            '    <p> · — 12 / 34 % &middot; &hellip; {"·"} {" — "} {`${b}: ${b}`}</p>',
            '    <a href="https://example.org/page" type="button" title={t("a.title")} aria-label={b}>{b}</a>',
            '    <input type="text" value="draft" name="seed" placeholder={t("start.seed")} />',
        ):
            self.assertEqual(self.findings(body), [], body)

    def test_the_ignore_comment_needs_a_reason(self):
        ignored_above = '    <div>\n      {/* i18n-ignore: the telescope printout is shown as recorded */}\n      <pre>6EQUJ5 at Big Ear</pre>\n    </div>'
        ignored_same_line = ('    <div>\n      <pre title="Big Ear">{b}</pre> '
                             '{/* i18n-ignore: a proper name, the same in every language */}\n    </div>')
        self.assertEqual(self.findings(ignored_above), [])
        self.assertEqual(self.findings(ignored_same_line), [])
        without_reason = '    <div>\n      {/* i18n-ignore: */}\n      <pre>6EQUJ5 at Big Ear</pre>\n    </div>'
        lines = self.findings(without_reason)
        self.assertEqual(len(lines), 1, lines)
        self.assertIn("gives no reason", lines[0])
        too_far = '    <div>\n      {/* i18n-ignore: two lines above is too far */}\n      <b />\n      <pre>6EQUJ5 at Big Ear</pre>\n    </div>'
        self.assertEqual(len(self.findings(too_far)), 1)

    def test_the_summary_counts_the_exemptions(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "web" / "src" / "ui" / "A.tsx"
            path.parent.mkdir(parents=True)
            body = "    <div>\n      <pre>Big Ear</pre> {/* i18n-ignore: a proper name */}\n    </div>"
            path.write_text(component(body), encoding="utf-8", newline="\n")
            code, lines, summary = scan_module.scan(Path(folder))
        self.assertEqual((code, lines), (scan_module.OK, []))
        self.assertIn("1 i18n-ignore line(s) used", summary)

    def test_app_and_main_are_scanned_and_other_layers_are_not(self):
        code, lines = scan({
            "ui/Clean.tsx": CLEAN,
            "app.tsx": component("    <p>Loading</p>"),
            "main.tsx": component('    <p title="Legacy of Stars" />'),
            "scene/Label.tsx": component("    <p>not the interface's file</p>"),
        })
        self.assertEqual(code, scan_module.FOUND)
        self.assertEqual(sorted(line.split(":")[0] for line in lines), ["web/src/app.tsx", "web/src/main.tsx"])

    def test_a_file_that_does_not_parse_fails_the_scan(self):
        code, lines = scan({"ui/Broken.tsx": "export function C() { return <p>; }\n"})
        self.assertEqual(code, scan_module.FOUND)
        self.assertTrue(any("does not parse" in line for line in lines), lines)

    def test_a_tree_without_interface_files_cannot_pass(self):
        with tempfile.TemporaryDirectory() as folder:
            code, lines, summary = scan_module.scan(Path(folder))
        self.assertEqual(code, scan_module.CANNOT_RUN)
        self.assertIn("no .tsx file", summary)


if __name__ == "__main__":
    unittest.main()
