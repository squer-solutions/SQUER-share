#!/usr/bin/env python3
"""Prüft relative Links in allen Markdown-Dateien des Repositorys.

Fehler (Exit-Code 1):
  - Linkziel existiert nicht im Repository
  - absoluter lokaler Pfad (z. B. /Users/..., /private/tmp/...) als Linkziel
Externe Links (http, https, mailto) und reine Anker werden nicht geprüft.

Aufruf:  python3 scripts/check-doc-links.py
"""
from __future__ import annotations

import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {"node_modules", ".git", "dist", ".venv", "fixtures-local", "playwright-report", "test-results"}
LINK_RE = re.compile(r"(?<!\!)\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\)|!\[[^\]]*\]\(<?([^)\s>]+)>?\)")
FENCE_RE = re.compile(r"^\s*(```|~~~)")


def markdown_files() -> list[Path]:
    return sorted(p for p in ROOT.rglob("*.md") if not SKIP_DIRS.intersection(p.relative_to(ROOT).parts))


def links(path: Path) -> list[tuple[int, str]]:
    out: list[tuple[int, str]] = []
    fenced = False
    for no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if FENCE_RE.match(line):
            fenced = not fenced
            continue
        if fenced:
            continue
        line = re.sub(r"`[^`]*`", "", line)
        for m in LINK_RE.finditer(line):
            out.append((no, m.group(1) or m.group(2)))
    return out


def main() -> int:
    errors: list[str] = []
    total = 0
    for md in markdown_files():
        for no, target in links(md):
            if re.match(r"^(https?:|mailto:|#)", target):
                continue
            total += 1
            rel = f"{md.relative_to(ROOT)}:{no}"
            path = unquote(target.split("#", 1)[0])
            if path.startswith("/"):
                errors.append(f"{rel}: absoluter lokaler Pfad {target}")
                continue
            resolved = (md.parent / path).resolve()
            if not resolved.exists():
                errors.append(f"{rel}: Ziel fehlt {target}")
            elif ROOT not in resolved.parents and resolved != ROOT:
                errors.append(f"{rel}: Ziel außerhalb des Repositorys {target}")
    for e in errors:
        print(e)
    print(f"Geprüfte Links: {total}, Fehler: {len(errors)}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
