"""Committed corrections to source typos (SPEC-116).

The raw syllabi stay verbatim — they are third-party data and are not ours to
edit. Corrections are applied at the output stage from `corrections.csv`, so
every change is explicit, reviewable and reversible.

Each entry names `year`, `key` (2010 code or 2025 id), `field`, the exact
`original` substring, the `corrected` text, and a short `note`.

A correction that never fires is a bug: it means the source changed under us or
the substring was mistyped. `unused()` reports that, and merge.py fails on it.
"""

from __future__ import annotations

import csv
from collections import Counter
from pathlib import Path

FIELDS = [
    "year", "key", "field", "original", "corrected", "note",
]


class Corrections:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.items: list[dict] = []
        self._used: Counter = Counter()
        if not path.exists():
            return
        with path.open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if not row.get("original"):
                    continue
                self.items.append({
                    "year": row["year"].strip(),
                    "key": row["key"].strip(),
                    "field": row["field"].strip(),
                    "original": row["original"],
                    "corrected": row["corrected"],
                    "note": (row.get("note") or "").strip(),
                })

    def __len__(self) -> int:
        return len(self.items)

    def apply(self, year: str, key: str, field: str, value: str) -> str:
        """Replace every matching typo in one cell; counts each hit."""
        if not value:
            return value
        for item in self.items:
            if (item["year"] == year and item["key"] == key
                    and item["field"] == field and item["original"] in value):
                value = value.replace(item["original"], item["corrected"])
                self._used[(item["year"], item["key"], item["field"], item["original"])] += 1
        return value

    def used_count(self) -> int:
        return sum(self._used.values())

    def unused(self, emitted: set[tuple[str, str]] | None = None) -> list[dict]:
        """Corrections that did not fire.

        `emitted` is the set of `(year, key)` pairs that actually reach the
        output. A correction for a row that was never emitted cannot fire and is
        harmless; a correction for an emitted row that does not fire means the
        source text changed or the substring is wrong — that is a real failure.
        """
        out = []
        for item in self.items:
            key = (item["year"], item["key"])
            fired = self._used[(item["year"], item["key"], item["field"], item["original"])]
            if fired:
                continue
            if emitted is None or key in emitted:
                out.append(item)
        return out

    def report(self, emitted: set[tuple[str, str]]) -> list[dict]:
        """One row per correction with how many times it actually fired."""
        out = []
        for item in self.items:
            key = (item["year"], item["key"])
            fires = self._used[(item["year"], item["key"], item["field"], item["original"])]
            if fires:
                status = "applied"
            elif key in emitted:
                status = "FAILED"
            else:
                status = "not_applicable"
            out.append({**item, "fires": fires, "status": status})
        return out

    def not_applicable(self, emitted: set[tuple[str, str]]) -> list[dict]:
        """Corrections whose target row never reached the output."""
        out = []
        for item in self.items:
            key = (item["year"], item["key"])
            fired = self._used[(item["year"], item["key"], item["field"], item["original"])]
            if not fired and key not in emitted:
                out.append(item)
        return out
