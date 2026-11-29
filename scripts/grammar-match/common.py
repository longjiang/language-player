"""Shared paths and helpers for the HSK grammar-match pipeline (SPEC-116).

The data lives in the backend repo (``zerotohero-python-server``), beside the
other HSK syllabus lists in ``data/dictionaries/``; the scripts live in this
monorepo. The backend repo is **inside** the monorepo directory but is itself a
separate git repository (gitignored by the monorepo, per AGENTS.md), so a
commit touching the data has to be made from inside it. Every path is
overrideable on the command line so nothing is bound to one machine.

    <monorepo>/scripts/grammar-match/common.py
    <monorepo>/zerotohero-python-server/data/grammar/
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

# scripts/grammar-match/common.py -> parents[2] is the monorepo root.
REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_REPO = REPO_ROOT / "zerotohero-python-server"
DATA_DIR = BACKEND_REPO / "data" / "grammar"

SOURCE_DIR = DATA_DIR / "source"
EXTRACTED_DIR = DATA_DIR / "extracted"

# SPEC-117 output: one row per atomic grammar item.
ITEMS = DATA_DIR / "hsk-2025-grammar-items.csv"

# SPEC-116 was superseded on 2026-11-29; its artifacts live in archive/ so the
# live directory holds only the items table. The old scripts still run, against
# these paths.
ARCHIVE_DIR = DATA_DIR / "archive"
MATCHED_DIR = ARCHIVE_DIR / "matched"
DELIVERABLE = ARCHIVE_DIR / "hsk-2025-grammar-matched.csv"
ADJUDICATIONS = ARCHIVE_DIR / "adjudications.csv"

# Shared by both approaches.
CORRECTIONS = DATA_DIR / "corrections.csv"

LEVELS = ("1", "2", "3", "4", "5", "6", "7-9")

# Placeholder marker used by normalize.py; shared so tests and callers agree.
PLACEHOLDER = "\u00a7"


def clean(text: str) -> str:
    """Collapse runs of spaces/tabs/full-width spaces and trim.

    Deliberately does NOT touch newlines: some source cells legitimately hold
    several sentences or an A/B dialogue.
    """
    return re.sub(r"[ \t\u3000]+", " ", text).strip()


def clean_refs(text: str) -> str:
    """Join a multi-line 2010 ``review`` cell with '; ' on one line."""
    parts = [clean(p) for p in re.split(r"\r\n|\r|\n", text)]
    return "; ".join(p for p in parts if p)


def level_num(level_field: str) -> int:
    """'HSK4' -> 4, 'HSK7-9' -> 7, '4' -> 4, '7-9' -> 7.

    The ``split('-')`` is load-bearing: ``int('HSK7-9')`` raises, and that bug
    was hit for real during the 2026-11-29 extraction.
    """
    s = str(level_field).replace("HSK", "").strip()
    return int(s.split("-")[0])


def level_slug(level_field: str) -> str:
    """'HSK4' -> '4', '7-9' -> '7-9'."""
    return str(level_field).replace("HSK", "").strip()


def read_csv(path: Path) -> list[list[str]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.reader(f))


def write_csv(path: Path, header: list[str], rows: list[list]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


def require(path: Path) -> Path:
    """Fail loudly rather than silently producing an empty artifact."""
    if not path.exists():
        raise SystemExit(
            f"missing input: {path}\n"
            "Run extract.py first, or pass --source-dir / --out-dir explicitly."
        )
    return path
