"""Tests of skill/squer-share-export/scripts/check_export.py. Run: python3 -I scripts/test_check_export.py"""
import importlib.util
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("check_export", ROOT / "skill/squer-share-export/scripts/check_export.py")
assert spec and spec.loader
check_export = importlib.util.module_from_spec(spec)
sys.modules["check_export"] = check_export
spec.loader.exec_module(check_export)


def page(lang: str, extra: str = "") -> str:
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Pitch</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdn.tailwindcss.com/3.4.17"></script></head><body>{extra}</body></html>"""


class CheckExport(unittest.TestCase):
    def run_on(self, files: dict) -> "check_export.Report":
        with tempfile.TemporaryDirectory() as folder:
            for name, text in files.items():
                (Path(folder) / name).write_text(text, encoding="utf-8")
            return check_export.check([Path(folder)])

    def test_complete_export_passes(self):
        report = self.run_on({f"pitch.{l}-{d}.html": page(l) for l in ("de", "en") for d in ("desktop", "mobile")})
        self.assertEqual(report.errors, [])
        self.assertEqual(report.notes, [])

    def test_breaks_of_the_sandbox_are_errors(self):
        bad = page("de", "<script>fetch('/x'); localStorage.setItem('a','b'); window.claude.complete('x')</script>"
                         '<iframe src="https://www.youtube.com/embed/x"></iframe><script src="https://evil.example/x.js"></script><link href="styles.css" rel="stylesheet">')
        report = self.run_on({"pitch.de-desktop.html": bad})
        text = "\n".join(report.errors)
        for word in ("fetch()", "localStorage", "window.claude", "evil.example", "styles.css", "<iframe>"):
            self.assertIn(word, text)

    def test_names_language_and_document(self):
        report = self.run_on({"Pitch final.html": page("de"), "pitch.en-desktop.html": page("de"),
                              "pitch.de-mobile.html": "<html><body>x</body></html>"})
        text = "\n".join(report.errors)
        self.assertIn("Name passt nicht", text)
        self.assertIn('lang="de" passt nicht zur Fassung en', text)
        self.assertIn("doctype", text)
        self.assertIn("viewport", text)

    def test_notes_for_missing_versions_unversioned_urls_and_wide_mobile(self):
        mobile = page("de", '<script src="https://unpkg.com/lucide"></script><style>.x{width: 960px}</style>')
        report = self.run_on({"pitch.de-mobile.html": mobile})
        self.assertEqual(report.errors, [])
        text = "\n".join(report.notes)
        self.assertIn("ohne exakte Version", text)
        self.assertIn("960", text)
        self.assertIn("de-desktop, en-desktop, en-mobile", text)

    def test_empty_title_is_an_error(self):
        report = self.run_on({"pitch.de-desktop.html": page("de").replace("<title>Pitch</title>", "<title> </title>")})
        self.assertIn(("pitch.de-desktop.html", "html_no_title"), report.codes)

    def test_every_message_carries_a_code(self):
        report = self.run_on({"Pitch final.html": page("de"), "pitch.de-mobile.html": "<html><body>x</body></html>"})
        self.assertEqual(len(report.codes), len(report.errors) + len(report.notes))
        self.assertIn(("Pitch final.html", "export_name"), report.codes)


class SharedWithThePortal(unittest.TestCase):
    """The portal inspects every upload with the same rules (api/src/domain/inspectHtml.ts)."""

    def test_shared_cases_give_the_expected_codes(self):
        folder = ROOT / "tests/fixtures/inspect"
        expected = json.loads((folder / "expected.json").read_text(encoding="utf-8"))
        api_only = set(expected["apiOnly"])
        self.assertGreater(len(expected["cases"]), 5)
        for case in expected["cases"]:
            lang, device = case["variant"].split("-")
            report = check_export.Report()
            text = (folder / case["file"]).read_text(encoding="utf-8")
            check_export.check_html(case["file"], lang, device, text, report)
            with self.subTest(file=case["file"], variant=case["variant"]):
                self.assertEqual({code for _, code in report.codes}, set(case["codes"]) - api_only)

    def test_allowed_hosts_are_those_of_the_content_host(self):
        source = (ROOT / "api/src/domain/content.ts").read_text(encoding="utf-8")
        block = re.search(r"export const ARTIFACT_CDNS = \[(.*?)\];", source, re.S)
        assert block
        hosts = set(re.findall(r"'https://([^']+)'", block.group(1)))
        self.assertEqual(hosts, check_export.ALLOWED_HOSTS)


if __name__ == "__main__":
    unittest.main()
