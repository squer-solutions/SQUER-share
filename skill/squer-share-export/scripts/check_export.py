#!/usr/bin/env python3
"""Checks files exported for SQUER Share before they are uploaded.

Usage: python3 check_export.py <folder or files...>
Prints FEHLER (must be fixed: the portal would not show the file as intended) and HINWEIS (check).
Exit code 1 if there is any FEHLER. Uses only the standard library.

The portal checks every upload again with the same rules (api/src/domain/inspectHtml.ts) and shows
the result as a report. Each message here carries the code of that report, so both stay in step:
the cases in tests/fixtures/inspect are run against this script and against the API.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

# Same hosts as ARTIFACT_CDNS in api/src/domain/content.ts (the CSP of the content host); a test compares them.
ALLOWED_HOSTS = {
    "cdnjs.cloudflare.com", "cdn.jsdelivr.net", "unpkg.com", "cdn.tailwindcss.com",
    "code.jquery.com", "fonts.googleapis.com", "fonts.gstatic.com",
}
EXTENSIONS = {"html", "htm", "pdf", "png", "jpg", "jpeg", "svg", "webp"}
NAME = re.compile(r"^(?P<base>[a-z0-9][a-z0-9-]*)\.(?P<lang>de|en)-(?P<device>desktop|mobile)\.(?P<ext>[a-z0-9]+)$")
MAX_BYTES = 25 * 1024 * 1024
MCP_MAX_BYTES = 8 * 1024 * 1024
FORBIDDEN = [
    (r"\bfetch\s*\(", "fetch() – Netzwerkzugriffe sind gesperrt; Daten in die Datei einbetten", "html_network_call"),
    (r"\bXMLHttpRequest\b", "XMLHttpRequest – Netzwerkzugriffe sind gesperrt", "html_network_call"),
    (r"\bnew\s+WebSocket\b", "WebSocket – Netzwerkzugriffe sind gesperrt", "html_network_call"),
    (r"\bEventSource\b", "EventSource – Netzwerkzugriffe sind gesperrt", "html_network_call"),
    (r"\bsendBeacon\b", "sendBeacon – Netzwerkzugriffe sind gesperrt", "html_network_call"),
    (r"\blocalStorage\b", "localStorage – in der Sandbox nicht verfügbar", "html_sandbox_storage"),
    (r"\bsessionStorage\b", "sessionStorage – in der Sandbox nicht verfügbar", "html_sandbox_storage"),
    (r"\bindexedDB\b", "indexedDB – in der Sandbox nicht verfügbar", "html_sandbox_storage"),
    (r"document\.cookie", "Cookies – in der Sandbox nicht verfügbar", "html_sandbox_storage"),
    (r"window\.claude", "window.claude – Claude-Funktionen gibt es im Portal nicht", "html_claude_api"),
    (r"api\.anthropic\.com", "Aufruf der Anthropic-API – gesperrt", "html_claude_api"),
]
URL_ATTR = re.compile(r"""<(script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']""", re.I)
CSS_IMPORT = re.compile(r"""@import\s+(?:url\()?["']?(https?://[^"')\s]+)""", re.I)
VERSIONED = re.compile(r"@\d|/\d+\.\d+(\.\d+)?(/|$)|[?&]v=\d")
FIXED_WIDTH = re.compile(r"(?<![-\w])(?:min-)?width\s*:\s*(\d{3,4})px")


class Report:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.notes: list[str] = []
        # (file, code) of every message: the codes of the report in the portal; export_* exist only here.
        self.codes: list[tuple[str, str]] = []

    def error(self, file: str, text: str, code: str) -> None:
        self.errors.append(f"FEHLER  {file}: {text}")
        self.codes.append((file, code))

    def note(self, file: str, text: str, code: str) -> None:
        self.notes.append(f"HINWEIS {file}: {text}")
        self.codes.append((file, code))


def host_of(url: str) -> str:
    match = re.match(r"^(?:https?:)?//([^/:?#]+)", url)
    return match.group(1).lower() if match else ""


def check_html(name: str, lang: str, device: str, text: str, report: Report) -> None:
    head = text.lstrip()[:200].lower()
    if not head.startswith("<!doctype html"):
        report.error(name, "beginnt nicht mit <!doctype html>", "html_no_doctype")
    match = re.search(r"<html\b[^>]*\blang\s*=\s*[\"']([a-zA-Z-]+)", text, re.I)
    if not match:
        report.error(name, f'<html lang="{lang}"> fehlt', "html_no_lang")
    elif match.group(1).lower().split("-")[0] != lang:
        report.error(name, f'lang="{match.group(1)}" passt nicht zur Fassung {lang}', "html_lang_mismatch")
    if not re.search(r"<meta\b[^>]*charset", text, re.I):
        report.error(name, '<meta charset="utf-8"> fehlt', "html_no_charset")
    if not re.search(r"<meta\b[^>]*name\s*=\s*[\"']viewport[\"'][^>]*width=device-width", text, re.I):
        report.error(name, '<meta name="viewport" content="width=device-width, initial-scale=1"> fehlt', "html_no_viewport")
    if not re.search(r"<title>\s*[^\s<]", text, re.I):
        report.error(name, "<title> fehlt oder ist leer", "html_no_title")
    for pattern, message, code in FORBIDDEN:
        if re.search(pattern, text):
            report.error(name, message, code)
    urls = [m.group(2) for m in URL_ATTR.finditer(text)] + [m.group(1) for m in CSS_IMPORT.finditer(text)]
    for url in urls:
        if url.startswith("data:") or not re.match(r"^(https?:)?//", url):
            if not url.startswith("data:") and not url.startswith("#"):
                report.error(name, f"verweist auf eine Datei, die es im Portal nicht gibt: {url} (einbetten)", "html_relative_ref")
            continue
        host = host_of(url)
        if host not in ALLOWED_HOSTS:
            report.error(name, f"Host nicht erlaubt: {host} ({url})", "html_host_not_allowed")
        elif host not in {"fonts.googleapis.com", "fonts.gstatic.com"} and not VERSIONED.search(url):
            report.note(name, f"URL ohne exakte Version: {url}", "html_unversioned_url")
    if re.search(r"<form\b[^>]*\baction\s*=", text, re.I):
        report.note(name, "Formular mit action – im Portal wird nichts abgesendet", "html_form_action")
    if re.search(r"<iframe\b[^>]*\bsrc\s*=\s*[\"']https?:", text, re.I):
        report.error(name, "eingebettete fremde Seite (<iframe>) wird im Portal blockiert; Vorschaubild mit Link verwenden", "html_foreign_iframe")
    if re.search(r"<img\b[^>]*\bsrc\s*=\s*[\"']https?:", text, re.I):
        report.note(name, "externe Bilder können verschwinden; besser als data:-URI einbetten", "html_external_images")
    if device == "mobile":
        wide = sorted({int(m.group(1)) for m in FIXED_WIDTH.finditer(text) if int(m.group(1)) > 430})
        if wide:
            report.note(name, f"feste Breiten über 430 px in der Handy-Fassung: {', '.join(map(str, wide))} px", "html_fixed_width")


def check(paths: list[Path]) -> Report:
    report = Report()
    files = [file for path in paths for file in (sorted(path.iterdir()) if path.is_dir() else [path]) if file.is_file()]
    found: dict[str, set[str]] = {}
    for file in files:
        if file.name.startswith("."):
            continue
        match = NAME.match(file.name)
        if not match:
            report.error(file.name, "Name passt nicht zu <kurzname>.<de|en>-<desktop|mobile>.<endung>", "export_name")
            continue
        ext = match.group("ext")
        if ext not in EXTENSIONS:
            report.error(file.name, f"Dateityp .{ext} nicht erlaubt (HTML, PDF, PNG, JPG, SVG, WebP)", "export_type")
            continue
        found.setdefault(match.group("base"), set()).add(f"{match.group('lang')}-{match.group('device')}")
        size = file.stat().st_size
        if size == 0:
            report.error(file.name, "Datei ist leer", "export_empty")
        if size > MAX_BYTES:
            report.error(file.name, f"{size / 1048576:.1f} MB, höchstens 25 MB", "export_too_large")
        elif size > MCP_MAX_BYTES:
            report.note(file.name, f"{size / 1048576:.1f} MB: über den Connector höchstens 8 MB, sonst in der Verwaltung hochladen", "export_connector_limit")
        if ext in {"html", "htm"}:
            text = file.read_text(encoding="utf-8", errors="replace")
            check_html(file.name, match.group("lang"), match.group("device"), text, report)
    if not found:
        report.error("(Ordner)", "keine Dateien gefunden", "export_no_files")
    if len(found) > 1:
        report.error("(Ordner)", f"mehrere Kurznamen: {', '.join(sorted(found))}; ein Export je Artefakt", "export_several_names")
    for base, variants in found.items():
        missing = sorted({"de-desktop", "de-mobile", "en-desktop", "en-mobile"} - variants)
        if missing:
            report.note(base, f"keine Datei für {', '.join(missing)} – nur in Ordnung, wenn so gewollt", "export_missing_versions")
    return report


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 2
    report = check([Path(arg) for arg in argv[1:]])
    for line in report.errors + report.notes:
        print(line)
    print(f"{len(report.errors)} Fehler, {len(report.notes)} Hinweise")
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
