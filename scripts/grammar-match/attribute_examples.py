"""Attribute HSK 2025 example sentences to items (SPEC-117 revision 2).

Each split parent has a set of example sentences and several items. This tool
proposes, records and applies sentence → item attributions:

    --list [--parent 152]     print parents with numbered sentences
    --expand FILE             expand index-based decisions into the committed CSV
    --apply                   rebuild the items table with attributed examples
    --check                   verify the attribution coverage rules

The committed input is `data/grammar/example-attributions.csv`
(parent_id, sentence, item_ids, confidence, rationale). Substring matching is
only a starting point: affixes never appear literally (`小—` is illustrated by
`小高`) and 114 sentences contain several item strings, so every parent is
reviewed rather than trusted to the proposal.
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import DATA_DIR, ITEMS, write_csv  # noqa: E402
from split_items import COLUMNS as ITEM_COLUMNS  # noqa: E402

ATTRIBUTIONS = DATA_DIR / "example-attributions.csv"
ATTRIBUTION_COLUMNS = ["parent_id", "sentence", "item_ids", "confidence", "rationale"]


def load_items() -> list[dict]:
    with ITEMS.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def groups(items: list[dict]) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        out[it["parent_id"]].append(it)
    return dict(out)


def sentences(row: dict) -> list[str]:
    """The parent's full sentence list.

    `parent_examples` is never narrowed by --apply, whereas `examples` is (for a
    split parent it holds only the sentences attributed to that item). Reading
    `examples` here made --check report "decided vs sentences" mismatches after an
    --apply, and could reorder an item on a second --apply.
    """
    text = row.get("parent_examples") or row.get("examples") or ""
    return [s for s in text.split("\n") if s.strip()]


def probe(item: dict) -> str:
    """Search form of an item: the affix dash is not part of the word."""
    return item["grammar_point"].replace("—", "")


def propose(members: list[dict], sentence: str) -> list[str]:
    return [m["id"] for m in members if probe(m) and probe(m) in sentence]


def do_list(items: list[dict], only: str | None) -> None:
    for pid, members in sorted(groups(items).items(), key=lambda kv: int(kv[0])):
        if len(members) < 2:
            continue
        if only and pid != only:
            continue
        print(f"# parent {pid} | " + " ".join(f"{m['id']}={m['grammar_point']}" for m in members))
        for i, s in enumerate(sentences(members[0]), start=1):
            guess = propose(members, s)
            print(f"{i}\t{s}\t[{','.join(guess) or '-'}]")


def do_expand(path: Path, items: list[dict]) -> None:
    """Expand `parent_id,index,item_ids,confidence,rationale` into the CSV."""
    by_parent = groups(items)
    out = []
    seen: dict[str, set[int]] = defaultdict(set)
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            pid = row["parent_id"].strip()
            idx = int(row["index"])
            members = by_parent.get(pid)
            if not members:
                raise SystemExit(f"unknown parent {pid}")
            sents = sentences(members[0])
            if not 1 <= idx <= len(sents):
                raise SystemExit(f"parent {pid}: index {idx} out of range 1..{len(sents)}")
            if idx in seen[pid]:
                raise SystemExit(f"parent {pid}: index {idx} appears twice")
            seen[pid].add(idx)
            ids = [x for x in (row.get("item_ids") or "").replace(",", ";").split(";") if x.strip()]
            valid = {m["id"] for m in members}
            for i in ids:
                if i not in valid:
                    raise SystemExit(f"parent {pid}: {i} is not an item of that parent")
            out.append({
                "parent_id": pid,
                "sentence": sents[idx - 1],
                "item_ids": ";".join(ids),
                "confidence": (row.get("confidence") or "high").strip(),
                "rationale": (row.get("rationale") or "").strip(),
            })

    # Coverage: every sentence of every split parent must be decided.
    missing = []
    for pid, members in by_parent.items():
        if len(members) < 2:
            continue
        total = len(sentences(members[0]))
        gaps = set(range(1, total + 1)) - seen[pid]
        if gaps:
            missing.append((pid, sorted(gaps)))
    if missing:
        print(f"REFUSED: {len(missing)} parents have undecided sentences", file=sys.stderr)
        for pid, gaps in missing[:10]:
            print(f"  parent {pid}: {gaps[:8]}", file=sys.stderr)
        raise SystemExit(1)

    out.sort(key=lambda r: (int(r["parent_id"]), sentences(by_parent[r["parent_id"]][0]).index(r["sentence"])))
    with ATTRIBUTIONS.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=ATTRIBUTION_COLUMNS, lineterminator="\n")
        w.writeheader()
        w.writerows(out)
    attributed = sum(1 for r in out if r["item_ids"])
    print(f"wrote {ATTRIBUTIONS.name}: {len(out)} sentences, {attributed} attributed, "
          f"{len(out) - attributed} illustrating none")


def do_apply(items: list[dict]) -> None:
    """Rewrite `examples` on every item from the committed attributions.

    `parent_examples` is never touched, so the operation is idempotent: running
    it twice produces the same table.
    """
    if not ATTRIBUTIONS.exists():
        raise SystemExit(f"missing {ATTRIBUTIONS}; run --expand first")
    with ATTRIBUTIONS.open(newline="", encoding="utf-8") as f:
        attributions = list(csv.DictReader(f))

    # parent -> sentence order, so an item's sentences keep the source order
    order: dict[str, dict[str, int]] = defaultdict(dict)
    for pid, members in groups(items).items():
        for idx, s in enumerate(sentences(members[0])):
            order[pid][s] = idx

    per_item: dict[str, list[str]] = defaultdict(list)
    for row in attributions:
        for i in row["item_ids"].split(";"):
            if i.strip():
                per_item[i.strip()].append(row["sentence"])

    sizes = {pid: len(m) for pid, m in groups(items).items()}
    rows, empty, owned = [], 0, 0
    for it in items:
        if sizes[it["parent_id"]] == 1:
            # A parent with a single item needs no attribution: every sentence
            # belongs to its only item. Setting these from `per_item` (which only
            # covers split parents) silently emptied them.
            mine = sentences(it)
            owned += 1
        else:
            mine = per_item.get(it["id"], [])
        mine.sort(key=lambda s: order[it["parent_id"]].get(s, 0))
        if not mine:
            empty += 1
        record = dict(it)
        record["examples"] = "\n".join(mine)
        rows.append([record[c] for c in ITEM_COLUMNS])

    write_csv(ITEMS, ITEM_COLUMNS, rows)
    print(f"applied: {len(rows)} items, {len(rows) - empty} with examples, {empty} empty")
    print(f"  {owned} single-item parents keep their full sentence set")


def do_check(items: list[dict]) -> None:
    if not ATTRIBUTIONS.exists():
        raise SystemExit(f"missing {ATTRIBUTIONS}")
    with ATTRIBUTIONS.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    by_parent = groups(items)

    problems = []
    decided: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        decided[r["parent_id"]].append(r["sentence"])
    for pid, members in by_parent.items():
        if len(members) < 2:
            continue
        want = sentences(members[0])
        got = decided.get(pid, [])
        if want != got:
            problems.append(f"parent {pid}: {len(got)} decided vs {len(want)} sentences")

    attributed = sum(1 for r in rows if r["item_ids"])
    print(f"attributions: {len(rows)} sentences, {attributed} attributed, "
          f"{len(rows) - attributed} illustrating none")
    if problems:
        for p in problems[:10]:
            print("  " + p, file=sys.stderr)
        raise SystemExit(1)
    print("OK: every sentence of every split parent is decided, in order")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--list", action="store_true")
    g.add_argument("--expand", type=Path)
    g.add_argument("--check", action="store_true")
    g.add_argument("--apply", action="store_true",
                   help="rewrite the items table's examples from the attributions")
    ap.add_argument("--parent")
    args = ap.parse_args()

    items = load_items()
    if args.list:
        do_list(items, args.parent)
    elif args.expand:
        do_expand(args.expand, items)
    elif args.apply:
        do_apply(items)
    else:
        do_check(items)


if __name__ == "__main__":
    main()
