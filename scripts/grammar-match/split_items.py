"""Split HSK 2025 grammar cells into atomic items (SPEC-117, item 1).

One row per atomic grammar item, so each can be matched to the 2010 bank on its
own terms. `需要、该、应该、愿意、得` (id 152) becomes five rows:

    152.01 需要   152.02 该   152.03 应该   152.04 愿意   152.05 得

The item index is zero-padded to two digits so a list may grow past nine without
changing the sort order or the id shape.

Design notes that the spec argues for at length:

- Only `、` separates items. `，` `/` `+` all carry grammar inside one pattern.
- 14 cells use `、` inside a *description*; they are exempt and recorded as such.
- A digit glued to a CJK character is a homonym sense (`才4`), stripped into
  `sense_index`.
- A leading `P：` qualifier is stored in its own column, not repeated per item.

Usage:
    python3.10 scripts/grammar-match/split_items.py
    python3.10 scripts/grammar-match/split_items.py --out .../hsk-2025-grammar-items.csv
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    DATA_DIR,
    EXTRACTED_DIR,
    ITEMS,
    LEVELS,
    level_num,
    write_csv,
)
from corrections import Corrections  # noqa: E402

COLUMNS = [
    "id", "parent_id", "item_index", "item_count", "split_policy",
    "grammar_point", "source_grammar_point", "qualifier", "sense_index",
    "hsk_2025_level", "category_1", "category_2", "category_3", "examples",
    "parent_examples",
]

# Cells whose `、` belongs to a description rather than a list. Splitting them
# yields fragments (`代词或名词性短语作主语`), not grammar points.
EXEMPT: dict[str, str] = {
    "35": "sentence-component description: nouns/pronouns as subject",
    "36": "sentence-component description: nouns/pronouns/numerals as predicate",
    "37": "sentence-component description: verb/adjective phrases as predicate",
    "38": "sentence-component description: nouns/pronouns as object",
    "39": "sentence-component description: attributives",
    "40": "sentence-component description: adverbials (two lines)",
    "117": "sentence-component description: attributive clauses",
    "202": "sentence-component description: verbal/adjectival subjects",
    "135": "prose description: what 是…的 emphasises",
    "392": "prose description: logical relations between verb phrases",
    "69": "list ending in 表示法 — the tail applies to the whole list",
    "339": "list ending in 的表示法 — the tail applies to the whole list",
    "338": "、 inside quotation marks (用“大约、左右、前后”)",
    "388": "qualifier list before a + template (表示存在、具有：…)",
}

ITEM_SEPARATOR = "、"

# Cells whose `/` enumerates distinct complements rather than spelling
# alternatives of one word. Splitting `动词+上/下/进/出/过/回` gives six atomic
# complements; splitting `动词+来/去` (one directional pair) would not help.
# Curated because telling an enumeration from a synonym pair is semantic, not
# syntactic. Value = the slot label to drop from the first part (`动词+`).
SLASH_SPLIT: dict[str, str] = {
    "120": "动词",   # 简单趋向补语：上/下/进/出/过/回
}

# Cells whose grammar point is a bare type label rather than the point itself.
# The atomic points are named by the examples (`动补短语2` -> 漂亮极了、累坏了、
# 看不懂、写得完) or by an inner ①/② enumeration that `、` splitting cannot see
# (`疑问代词…：任指用法：①疑问代词+都…… ②疑问代词+疑问代词`). Value = the item
# texts in source order. A leading `P：` label still becomes the qualifier, so
# 156 keeps `疑问代词的非疑问用法` while 181 has none (its cell has no colon).
EXPLICIT_SPLIT: dict[str, list[str]] = {
    "156": ["疑问代词+都", "疑问代词+疑问代词"],
    "181": ["漂亮极了", "累坏了", "看不懂", "写得完"],
}
QUALIFIER_SEPARATOR = "："

# A digit (or digits) glued to the end of a CJK run is a homonym sense marker.
SENSE = re.compile(r"(?<=[\u4e00-\u9fff])([0-9]+)$")

# Characters that mean the cell is a template rather than a single lexical item.
# `宾语1+宾语2` must keep its slot numbers; `都1` must lose its sense marker.
TEMPLATE_MARKERS = "+：…“”（）()/"


def strip_sense(text: str) -> tuple[str, int | None]:
    """Split a trailing homonym sense off a bare lexical item.

    Only called for whole cells that are not templates: the same trailing digit
    is a sense marker on `都1` and a slot number on `宾语1+宾语2`.
    """
    if any(ch in text for ch in TEMPLATE_MARKERS):
        return text, None
    m = SENSE.search(text)
    if not m:
        return text, None
    return text[: m.start()].rstrip(), int(m.group(1))


def split_items(cell: str) -> list[tuple[str, int | None]]:
    """Split one cell into (item, sense_index) pairs.

    The caller is responsible for only passing cells that should be split.
    """
    qualifier, body = split_qualifier(cell)
    if not body:
        body = cell
    out: list[tuple[str, int | None]] = []
    for raw in body.split(ITEM_SEPARATOR):
        item = raw.strip()
        if not item:
            continue  # a trailing separator produces one of these
        sense: int | None = None
        m = SENSE.search(item)
        if m:
            sense = int(m.group(1))
            item = item[: m.start()].rstrip()
        out.append((item, sense))
    return out


def split_qualifier(cell: str) -> tuple[str, str]:
    """`专用名量词：本、个` -> ('专用名量词', '本、个')."""
    if QUALIFIER_SEPARATOR in cell:
        head, tail = cell.split(QUALIFIER_SEPARATOR, 1)
        return head.strip(), tail.strip()
    return "", cell


def policy_for(parent_id: str, cell: str) -> str:
    if ITEM_SEPARATOR not in cell:
        return "single"
    if parent_id in EXEMPT:
        return "exempt"
    return "split"


def make_id(parent_id: str, index: int, count: int) -> str:
    return parent_id if count == 1 else f"{parent_id}.{index:02d}"


def load_source(extracted_dir: Path) -> list[dict]:
    rows: list[dict] = []
    for level in LEVELS:
        path = extracted_dir / f"hsk-2025-grammar-level-{level}.csv"
        if not path.exists():
            raise SystemExit(f"missing input: {path}\nRun extract.py first.")
        with path.open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                row["_level"] = level
                rows.append(row)
    return rows


def build(rows: list[dict], corrections: Corrections) -> list[list]:
    out: list[list] = []
    for row in sorted(rows, key=lambda r: int(r["id"])):
        pid = str(row["id"])
        cell = corrections.apply("2025", pid, "grammar_point", row["grammar_point"])
        if not cell.strip():
            # Seven source rows leave 语法内容 blank and put the name in 细目
            # (陈述句, 祈使句, 名词性短语…). An item with no text is useless for a
            # lookup, so the label is used instead. `source_grammar_point` still
            # records the blank cell verbatim.
            cell = row["detail"].strip()
        qualifier, _body = split_qualifier(cell)
        policy = policy_for(pid, cell)
        # The examples cell carries corrections too: id 181 lists four phrases
        # separated by `、` on one line, and each phrase is its own example.
        examples = corrections.apply("2025", pid, "examples", row["examples"] or "")

        if pid in EXPLICIT_SPLIT:
            items = [(text, None) for text in EXPLICIT_SPLIT[pid]]
            count = len(items)
            policy = "split"
            qualifier, _ = split_qualifier(cell)
        elif pid in SLASH_SPLIT:
            # `简单趋向补语…：动词+上/下/进/出/过/回` -> six complements. The slot
            # label (动词+) describes the construction and is dropped from the
            # item; it survives in `source_grammar_point`.
            slot = SLASH_SPLIT[pid]
            body = cell.split("：", 1)[1] if "：" in cell else cell
            parts = [p.strip() for p in body.split("/") if p.strip()]
            if parts and parts[0].startswith(f"{slot}+"):
                parts[0] = parts[0][len(slot) + 1:].strip()
            items = [(p, None) for p in parts]
            count = len(items)
            qualifier, _ = split_qualifier(cell)
            policy = "split"
        elif policy == "split":
            items = split_items(cell)
            count = len(items)
        elif policy == "single":
            # A bare lexical item can carry a sense marker (`都1`, `再1`).
            # Exempt cells are descriptions and stay byte-identical.
            items = [strip_sense(cell)]
            count = 1
            qualifier = ""
        else:
            items = [(cell, None)]
            count = 1
            qualifier = ""

        if count == 1 and policy == "split":
            # A `、`-bearing cell that yields one item is a contradiction; keep
            # it visible rather than silently emitting a one-item "split".
            policy = "single"

        for index, (item, sense) in enumerate(items, start=1):
            out.append([
                make_id(pid, index, count),
                int(pid),
                index,
                count,
                policy,
                item,
                row["grammar_point"],
                qualifier if policy == "split" else "",
                "" if sense is None else sense,
                level_num(row["_level"]),
                row["category"],
                row["subcategory"],
                row["detail"],
                # `examples` is narrowed to the sentences that illustrate this
                # item by attribute_examples.py; `parent_examples` keeps the full
                # set so nothing is lost when a sentence illustrates none.
                examples,
                examples,
            ])
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--out", type=Path, default=ITEMS)
    ap.add_argument("--corrections", type=Path, default=DATA_DIR / "corrections.csv")
    args = ap.parse_args()

    rows = load_source(args.extracted_dir)
    corrections = Corrections(args.corrections)
    records = build(rows, corrections)

    write_csv(args.out, COLUMNS, records)

    from collections import Counter
    policy = Counter(r[4] for r in records)
    parents = Counter(r[1] for r in records)
    print(f"source rows: {len(rows)} -> item rows: {len(records)}")
    print(f"  parents: {len(parents)} | split: {policy['split']} items rows, "
          f"single: {policy['single']}, exempt: {policy['exempt']}")
    biggest = max(parents.values())
    print(f"  largest parent: {biggest} items")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
