"""Extract per-level CSVs from the two raw HSK grammar syllabi (SPEC-116, item 0).

Inputs  (raw, verbatim, never edited):
    data/grammar/source/hsk-2025-grammar.csv
    data/grammar/source/hsk-2010-grammar.csv

Outputs (one file per level, per source):
    data/grammar/extracted/hsk-2025-grammar-level-{1..6,7-9}.csv
    data/grammar/extracted/hsk-2010-grammar-level-{1..6,7-9}.csv

The transformation is intentionally lossless except for whitespace
normalisation: values stay in Chinese, nothing is reordered, and multi-line
cells are preserved where they are real content.

Usage:
    python3.10 scripts/grammar-match/extract.py
    python3.10 scripts/grammar-match/extract.py --source-dir ... --out-dir ...
"""

from __future__ import annotations

import argparse
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    SOURCE_DIR,
    EXTRACTED_DIR,
    clean,
    clean_refs,
    level_slug,
    read_csv,
    require,
    write_csv,
)

HDR_2025 = ["id", "level", "category", "subcategory", "detail", "grammar_point", "examples"]
HDR_2010 = [
    "id", "level", "code", "structure", "pattern", "pinyin",
    "english", "review", "example", "example_translation", "url",
]

RAW_2025_HEADER = ["", "No.", "级别", "类别", "类别名称", "细目", "语法内容", "例句"]
RAW_2010_HEADER = [
    "id", "level", "code", "structure", "pattern", "pinyin",
    "english", "review", "example", "exampleTranslation", "url",
]

EXPECTED_2025 = {"HSK1": 70, "HSK2": 78, "HSK3": 96, "HSK4": 95,
                 "HSK5": 70, "HSK6": 50, "HSK7-9": 134}          # 593 total
EXPECTED_2010 = {"1": 59, "2": 61, "3": 78, "4": 171,
                 "5": 209, "6": 114, "7-9": 324}                  # 1016 total


def sentences(text: str) -> list[str]:
    """Split a 2025 ``例句`` cell on any line break, dropping blanks."""
    parts = (clean(p) for p in re.split(r"\r\n|\r|\n", text))
    return [p for p in parts if p]


def extract_2025(src: Path, out_dir: Path) -> Counter:
    rows = read_csv(src)
    if rows[0] != RAW_2025_HEADER:
        raise SystemExit(f"{src}: unexpected header {rows[0]!r}")

    by_level: dict[str, list[str]] = {}
    for r in rows[1:]:
        if len(r) != 8:
            raise SystemExit(f"{src}: row with {len(r)} columns: {r!r}")
        if not r[2].strip():
            continue  # level header row ("HSK1" in col 0, nothing else)
        by_level.setdefault(r[2].strip(), []).append(r)

    counts = Counter()
    for level, level_rows in by_level.items():
        out = []
        for r in level_rows:
            out.append([
                int(r[1]), level, clean(r[3]), clean(r[4]),
                clean(r[5]), clean(r[6]), "\n".join(sentences(r[7])),
            ])
        write_csv(out_dir / f"hsk-2025-grammar-level-{level_slug(level)}.csv", HDR_2025, out)
        counts[level] = len(out)
    return counts


def extract_2010(src: Path, out_dir: Path) -> Counter:
    rows = read_csv(src)
    if rows[0] != RAW_2010_HEADER:
        raise SystemExit(f"{src}: unexpected header {rows[0]!r}")

    by_level: dict[str, list[str]] = {}
    for r in rows[1:]:
        if len(r) != 11:
            raise SystemExit(f"{src}: row with {len(r)} columns: {r!r}")
        by_level.setdefault(r[1].strip(), []).append(r)

    counts = Counter()
    for level, level_rows in by_level.items():
        out = []
        for r in level_rows:
            out.append([
                int(r[0]), f"HSK{level_slug(level)}", r[2].strip(),
                clean(r[3]), clean(r[4]), clean(r[5]), clean(r[6]),
                clean_refs(r[7]), clean(r[8]), clean(r[9]), r[10].strip(),
            ])
        write_csv(out_dir / f"hsk-2010-grammar-level-{level_slug(level)}.csv", HDR_2010, out)
        counts[level] = len(out)
    return counts


def check(label: str, got: Counter, expected: dict[str, int]) -> None:
    problems = []
    for level, n in expected.items():
        if got[level] != n:
            problems.append(f"  level {level}: expected {n}, got {got[level]}")
    for level in got:
        if level not in expected:
            problems.append(f"  unexpected level {level!r}")
    if problems:
        print(f"FAIL {label}: row-count mismatch", file=sys.stderr)
        print("\n".join(problems), file=sys.stderr)
        raise SystemExit(1)
    print(f"OK {label}: {sum(got.values())} rows -> {len(got)} level files")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--source-dir", type=Path, default=SOURCE_DIR)
    ap.add_argument("--out-dir", type=Path, default=EXTRACTED_DIR)
    args = ap.parse_args()

    src_2025 = require(args.source_dir / "hsk-2025-grammar.csv")
    src_2010 = require(args.source_dir / "hsk-2010-grammar.csv")

    args.out_dir.mkdir(parents=True, exist_ok=True)

    counts_2025 = extract_2025(src_2025, args.out_dir)
    check("2025", counts_2025, EXPECTED_2025)

    counts_2010 = extract_2010(src_2010, args.out_dir)
    check("2010", counts_2010, EXPECTED_2010)

    print(f"wrote {len(counts_2025) + len(counts_2010)} files to {args.out_dir}")


if __name__ == "__main__":
    main()
