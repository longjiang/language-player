"""Validate the HSK 2025 items table against SPEC-117's criteria.

Usage:
    python3.10 scripts/grammar-match/validate_items.py
    python3.10 scripts/grammar-match/validate_items.py --check-rerun
"""

from __future__ import annotations

import argparse
import csv
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import DATA_DIR, EXTRACTED_DIR, LEVELS, level_num  # noqa: E402
from corrections import Corrections  # noqa: E402
from split_items import COLUMNS, ITEMS, EXEMPT, TEMPLATE_MARKERS  # noqa: E402
from attribute_examples import ATTRIBUTIONS  # noqa: E402

ID_SPLIT = re.compile(r"^[0-9]+\.[0-9]{2}$")
ID_PLAIN = re.compile(r"^[0-9]+$")
SENSE_LEFT = re.compile(r"[\u4e00-\u9fff][0-9]")


def load(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--items", type=Path, default=ITEMS)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--check-rerun", action="store_true")
    ap.add_argument("--allow-unreviewed", action="store_true",
                    help="report attribution rows still flagged low confidence "
                         "instead of failing; strict mode is the acceptance gate")
    args = ap.parse_args()

    if not args.items.exists():
        raise SystemExit(f"missing {args.items}; run split_items.py first")

    raw = args.items.read_bytes()
    rows = load(args.items)
    checks: list[tuple[str, bool, str]] = []
    failures: list[str] = []

    header = list(rows[0].keys()) if rows else []
    checks.append(("1 columns", header == COLUMNS, f"{len(header)} columns"))

    # Source parents. The `examples` cell may carry a committed correction (181's
    # four phrases were crammed onto one 、-separated line), and `parent_examples`
    # stores the corrected text, so criterion 9 must compare like with like.
    corrections = Corrections(DATA_DIR / "corrections.csv")
    source: dict[str, dict] = {}
    for level in LEVELS:
        for r in load(args.extracted_dir / f"hsk-2025-grammar-level-{level}.csv"):
            r["examples"] = corrections.apply("2025", r["id"], "examples", r["examples"] or "")
            source[r["id"]] = r

    # 1. id shape and uniqueness
    ids = [r["id"] for r in rows]
    dupes = [i for i, n in Counter(ids).items() if n > 1]
    bad_shape = [r["id"] for r in rows
                 if not (ID_SPLIT.match(r["id"]) or ID_PLAIN.match(r["id"]))]
    ok1 = not dupes and not bad_shape
    if dupes:
        failures.append(f"duplicate ids: {dupes[:5]}")
    if bad_shape:
        failures.append(f"bad id shapes: {bad_shape[:5]}")
    checks.append(("1 ids unique/shaped", ok1,
                   f"{len(ids)} ids, {sum(1 for i in ids if '.' in i)} split form"))

    # 2/3. parent groups contiguous, indexed from 1, counts agree
    groups: dict[str, list[dict]] = defaultdict(list)
    order_ok = True
    prev = -1
    for r in rows:
        pid = int(r["parent_id"])
        if pid < prev:
            order_ok = False
        prev = pid
        groups[r["parent_id"]].append(r)
    ok2 = order_ok and all(pid in source for pid in groups)
    if not order_ok:
        failures.append("rows are not sorted by parent_id")
    missing_parents = [p for p in groups if p not in source]
    if missing_parents:
        failures.append(f"unknown parents: {missing_parents[:5]}")
    checks.append(("2 parents valid", ok2, f"{len(groups)} parent groups"))

    count_ok = True
    index_ok = True
    for pid, members in groups.items():
        if len(members) != int(members[0]["item_count"]):
            count_ok = False
            failures.append(f"parent {pid}: item_count {members[0]['item_count']} "
                            f"!= {len(members)} rows")
        if [int(m["item_index"]) for m in members] != list(range(1, len(members) + 1)):
            index_ok = False
            failures.append(f"parent {pid}: item_index is not 1..N")
    checks.append(("3 item_count", count_ok, "matches row count per parent"))
    checks.append(("3b item_index", index_ok, "contiguous from 1"))

    # 4. policy invariants
    pol_ok = True
    for r in rows:
        policy = r["split_policy"]
        if policy == "single":
            if r["item_count"] != "1" or r["id"] != r["parent_id"]:
                pol_ok = False
                failures.append(f"{r['id']}: single but count {r['item_count']} id {r['id']}")
        elif policy == "exempt":
            if r["item_count"] != "1":
                pol_ok = False
                failures.append(f"{r['id']}: exempt with item_count {r['item_count']}")
            if r["grammar_point"] != r["source_grammar_point"]:
                pol_ok = False
                failures.append(f"{r['id']}: exempt row was altered")
        elif policy != "split":
            pol_ok = False
            failures.append(f"{r['id']}: unknown split_policy {policy!r}")
    counts = Counter(r["split_policy"] for r in rows)
    checks.append(("4 policy invariants", pol_ok,
                   f"split {counts['split']}, single {counts['single']}, exempt {counts['exempt']}"))

    # 5. split parents produced >=2 items and no item retains 、
    split_ok = True
    for pid, members in groups.items():
        policy = members[0]["split_policy"]
        if policy == "split" and len(members) < 2:
            split_ok = False
            failures.append(f"parent {pid}: split into {len(members)} item(s)")
    # Exempt cells keep their `、` by definition; only split rows must be clean.
    leftovers = [r["id"] for r in rows
                 if "、" in r["grammar_point"] and r["split_policy"] == "split"]
    if leftovers:
        split_ok = False
        failures.append(f"items still containing 、: {leftovers[:5]}")
    checks.append(("5 split completeness", split_ok, "no 、 survives in an item"))

    # 6. no sense digit left on a bare lexical item. A digit inside a template
    # (`宾语1+宾语2`) or a label (`主谓句1：…`) is a slot/numbering marker, not a
    # sense, so those cells are out of scope for this check.
    sense_left = [r["id"] for r in rows
                  if not any(ch in r["grammar_point"] for ch in TEMPLATE_MARKERS)
                  and SENSE_LEFT.search(r["grammar_point"])]
    checks.append(("6 sense digits", not sense_left,
                   f"{sum(1 for r in rows if r['sense_index'])} items carry a sense_index, "
                   f"{len(sense_left)} bare items still end in a digit"))

    # 7. qualifier rules
    qual_ok = True
    for r in rows:
        q = r["qualifier"]
        if "：" in q:
            qual_ok = False
            failures.append(f"{r['id']}: qualifier contains a colon")
        if r["split_policy"] == "split":
            has_colon = "：" in r["source_grammar_point"]
            if bool(q) != has_colon:
                qual_ok = False
                failures.append(f"{r['id']}: qualifier {q!r} vs source colon={has_colon}")
        elif q:
            qual_ok = False
            failures.append(f"{r['id']}: {r['split_policy']} row carries a qualifier")
    checks.append(("7 qualifier", qual_ok, f"{sum(1 for r in rows if r['qualifier'])} qualified"))

    # 8. every parent present exactly once
    parents_ok = set(groups) == set(source)
    if not parents_ok:
        failures.append(f"parent set differs: missing {len(set(source) - set(groups))}, "
                        f"extra {len(set(groups) - set(source))}")
    checks.append(("8 all parents", parents_ok, f"{len(groups)} of {len(source)}"))

    # 9. parent_examples preserves the source; item examples may be empty once
    #    sentences are attributed (an item can have no example of its own)
    src_by_id = {r["id"]: r for r in source.values()}
    lost = [r["id"] for r in rows
            if (r["parent_examples"] or "") != (src_by_id[r["parent_id"]]["examples"] or "")]
    empty = sum(1 for r in rows if not (r["examples"] or "").strip())
    checks.append(("9 examples", not lost,
                   f"{empty} items have no attributed example; {len(lost)} lost parent text"))

    # 10. reconciliation
    split_parents = sum(1 for pid, m in groups.items() if m[0]["split_policy"] == "split")
    split_items = sum(len(m) for m in groups.values() if m[0]["split_policy"] == "split")
    expected = len(source) - split_parents + split_items
    per_level = Counter(r["hsk_2025_level"] for r in rows)
    checks.append(("10 reconciliation", len(rows) == expected,
                   f"{len(source)} - {split_parents} + {split_items} = {expected}"))

    # Items per parent: a one-item parent owns its whole example block, so it
    # needs no decision row (criterion 16 pins that); only split parents, whose
    # sentences must be assigned to members, are covered by criterion 13.
    sizes: dict[str, int] = defaultdict(int)
    for r in rows:
        sizes[r["parent_id"]] += 1

    # 12-15. example attribution
    attr_ok = True
    unreviewed = 0
    attrs: list[dict] = []
    if ATTRIBUTIONS.exists():
        with ATTRIBUTIONS.open(newline="", encoding="utf-8") as f:
            attrs = list(csv.DictReader(f))
        unreviewed = sum(1 for a in attrs if a["confidence"] == "low")

        by_parent: dict[str, list[dict]] = defaultdict(list)
        for a in attrs:
            by_parent[a["parent_id"]].append(a)
        groups_by_parent: dict[str, list[dict]] = defaultdict(list)
        for r in rows:
            groups_by_parent[r["parent_id"]].append(r)

        def parent_sentences(pid: str) -> list[str]:
            members = groups_by_parent.get(pid) or []
            if not members:
                return []
            return [x for x in (members[0]["parent_examples"] or "").split("\n") if x.strip()]

        # 14. every decision names real items and a real sentence of that parent
        for a in attrs:
            members = groups_by_parent.get(a["parent_id"], [])
            if not members:
                attr_ok = False
                failures.append(f"attribution for unknown parent {a['parent_id']}")
                continue
            if a["sentence"] not in parent_sentences(a["parent_id"]):
                attr_ok = False
                failures.append(f"parent {a['parent_id']}: unknown sentence {a['sentence'][:20]!r}")
            valid = {m["id"] for m in members}
            for i in (a["item_ids"] or "").split(";"):
                if i and i not in valid:
                    attr_ok = False
                    failures.append(f"parent {a['parent_id']}: {i} is not its item")

        # 12/15. every sentence of a split parent is decided, once, in order
        for pid, members in groups_by_parent.items():
            if len(members) < 2:
                continue
            want = parent_sentences(pid)
            got = [a["sentence"] for a in by_parent.get(pid, [])]
            if want != got:
                attr_ok = False
                failures.append(f"parent {pid}: {len(got)} decisions vs {len(want)} sentences")

        # 13. examples are a subset of parent_examples, in source order, and
        #     only where a decision says so
        decided_for: dict[str, set[str]] = defaultdict(set)
        for a in attrs:
            for i in (a["item_ids"] or "").split(";"):
                if i:
                    decided_for[i].add(a["sentence"])
        for r in rows:
            # A one-item parent keeps every sentence without a decision; that
            # state is asserted by criterion 16 instead.
            if sizes[r["parent_id"]] == 1:
                continue
            want = [x for x in (r["parent_examples"] or "").split("\n") if x.strip()]
            order = {x: i for i, x in enumerate(want)}
            seq = [x for x in (r["examples"] or "").split("\n") if x]
            for x in seq:
                if x not in order:
                    attr_ok = False
                    failures.append(f"{r['id']}: example not in parent_examples: {x[:20]!r}")
            idxs = [order[x] for x in seq if x in order]
            if idxs != sorted(idxs):
                attr_ok = False
                failures.append(f"{r['id']}: examples out of source order")
            if set(seq) != decided_for.get(r["id"], set()):
                attr_ok = False
                failures.append(f"{r['id']}: examples disagree with the decisions")

    if unreviewed and args.allow_unreviewed:
        print(f"pending review: {unreviewed} attribution rows still low confidence\n")
    elif unreviewed:
        attr_ok = False
        failures.append(f"{unreviewed} attribution rows still low confidence (unreviewed)")
    # 16. a parent with one item owns every sentence; attribution must not
    #     silently drop them (that bug emptied 476 items)
    owned_ok = True
    for r in rows:
        if sizes[r["parent_id"]] != 1:
            continue
        if (r["examples"] or "") != (r["parent_examples"] or ""):
            owned_ok = False
            failures.append(f"{r['id']}: single-item parent lost sentences")
    checks.append(("16 single-item examples", owned_ok,
                   f"{sum(1 for r in rows if sizes[r['parent_id']] == 1)} single-item parents"))

    checks.append(("12-15 attribution", attr_ok,
                   f"{len(attrs)} rows, {unreviewed} unreviewed"))

    # 11. determinism. The table is produced by two deterministic steps, so the
    #     replay must run both: split_items.py alone writes the split rows with
    #     empty `examples` and would silently corrupt the committed table. The
    #     committed bytes are restored afterwards whatever the outcome, so this
    #     check can never leave a half-generated file behind.
    if args.check_rerun:
        before = raw
        try:
            subprocess.run([sys.executable, str(Path(__file__).parent / "split_items.py")],
                           check=True, capture_output=True)
            subprocess.run([sys.executable, str(Path(__file__).parent / "attribute_examples.py"),
                            "--apply"], check=True, capture_output=True)
            after = args.items.read_bytes()
        finally:
            args.items.write_bytes(before)
        checks.append(("11 byte-identical re-run", before == after,
                       "unchanged" if before == after else "OUTPUT CHANGED"))

    print(f"{'check':<26}{'result':<8}detail")
    print("-" * 78)
    for name, ok, detail in checks:
        print(f"{name:<26}{'OK' if ok else 'FAIL':<8}{detail}")
    print("\nper level (items):", dict(sorted(per_level.items(), key=lambda kv: int(kv[0]))))
    print("exempt parents:", len(EXEMPT))

    if failures:
        print("\nfailures:", file=sys.stderr)
        for f in failures[:20]:
            print("  " + f, file=sys.stderr)
        raise SystemExit(1)
    if not all(ok for _n, ok, _d in checks):
        raise SystemExit(1)
    print("\nall acceptance criteria pass")


if __name__ == "__main__":
    main()
