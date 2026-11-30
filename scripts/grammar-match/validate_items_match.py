"""Validate the item-level matching table (SPEC-118).

Usage:
    python3.10 scripts/grammar-match/validate_items_match.py
    python3.10 scripts/grammar-match/validate_items_match.py --check-rerun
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

from common import DATA_DIR, EXTRACTED_DIR, ITEMS  # noqa: E402
from match import load_2010, word_compatible  # noqa: E402
from merge import normalize_code  # noqa: E402
from match_items import (  # noqa: E402
    ITEM_ADJUDICATIONS,
    ITEM_COLUMNS,
    ITEM_MATCHED,
    PAYLOAD_COLUMNS,
    PROVENANCE_COLUMNS,
)

COLUMNS = ITEM_COLUMNS + PAYLOAD_COLUMNS + PROVENANCE_COLUMNS
REVIEW_CODE = re.compile(r"^([0-9][0-9\-]*(?:\.[0-9A-Za-z]+)+)")
ID_SHAPE = re.compile(r"^[0-9]+(\.[0-9]{2})?$")
STATUSES = {"matched", "needs_review", "unmatched"}


def load(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--items", type=Path, default=ITEMS)
    ap.add_argument("--matched", type=Path, default=ITEM_MATCHED)
    ap.add_argument("--adjudications", type=Path, default=ITEM_ADJUDICATIONS)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--threshold", type=float, default=0.85)
    ap.add_argument("--check-rerun", action="store_true")
    ap.add_argument("--allow-pending", action="store_true",
                    help="report undecided below-threshold items instead of failing; "
                         "the acceptance gate is the strict mode")
    args = ap.parse_args()

    for path in (args.items, args.matched):
        if not path.exists():
            raise SystemExit(f"missing {path}")

    items = load(args.items)
    rows = load(args.matched)
    decisions = {d["id"]: d for d in load(args.adjudications)} if args.adjudications.exists() else {}

    bank: dict[str, list[dict]] = defaultdict(list)
    for r in load_2010(args.extracted_dir):
        bank[r["code"]].append(r)
    # The word rule applies to the ITEM (id like "152.03"), not to its parent
    # 2025 row, so the items table is the source of truth here.
    item_by_id = {r["id"]: r for r in items}

    checks: list[tuple[str, bool, str]] = []
    failures: list[str] = []

    # 1/2. shape, row count, ids match the items table exactly and in order
    header = list(rows[0].keys()) if rows else []
    same_count = len(rows) == len(items)
    same_ids = [r["id"] for r in rows] == [r["id"] for r in items]
    same_shape = header == COLUMNS
    if not same_count:
        failures.append(f"{len(rows)} rows vs {len(items)} items")
    if not same_ids:
        failures.append("ids differ from the items table (count or order)")
    if not same_shape:
        failures.append(f"columns differ: {len(header)} vs {len(COLUMNS)}")
    checks.append(("1 shape/rows", same_count and same_shape and same_ids,
                   f"{len(rows)} rows, {len(header)} columns"))

    # 1b. item columns byte-identical to source
    # `title` is derived in this table, not copied from the items table, so it
    # is excluded from the byte-identical comparison and checked by criterion 14.
    keys = [k for k in ITEM_COLUMNS if k != "title"]
    drift = [r["id"] for r, it in zip(rows, items)
             if any(r[k] != it[k] for k in keys)]
    checks.append(("2 item columns intact", not drift, f"{len(drift)} drifted"))

    # 3. codes exist and payload comes from that code
    code_ok = True
    for r in rows:
        code = r["2010_code"]
        if not code:
            continue
        cands = bank.get(code)
        if not cands:
            code_ok = False
            failures.append(f"{r['id']}: unknown code {code!r}")
            continue
        if not any(r["2010_structure"] == c["structure"] for c in cands):
            code_ok = False
            failures.append(f"{r['id']}: 2010_structure not a row of {code}")
    checks.append(("3 codes valid", code_ok, f"{len(bank)} codes in bank"))

    # 4. word rule holds against some row of the code
    word_ok = True
    manual_n = 0
    for r in rows:
        code = r["2010_code"]
        if not code:
            continue
        if r["match_source"] == "manual":
            # The reviewer chose by meaning; a manual match is allowed to name a
            # row whose wording the string rule would refuse.
            manual_n += 1
            continue
        item = item_by_id.get(r["id"])
        # Automatic matches must satisfy the strict rule. A decision may rely on
        # the item's examples, which is how correlative-pair members match.
        allow_evidence = r["match_source"] == "adjudicated"
        if item is None or not any(
            word_compatible(item, c, evidence=allow_evidence)
            for c in bank.get(code, [])
        ):
            word_ok = False
            failures.append(f"{r['id']}: word rule violated for {code}")
    checks.append(("4 word rule", word_ok,
                   f"checked every matched row; {manual_n} manual matches exempt by design"))

    # 5/6. provenance consistency
    prov_ok = True
    for r in rows:
        status, source = r["scorer_status"], r["match_source"]
        code = r["2010_code"]
        if status not in STATUSES:
            prov_ok = False
            failures.append(f"{r['id']}: bad scorer_status {status!r}")
        # `matched` means the scorer cleared the bar. The pairing may still be
        # an override (source=adjudicated) when the scorer's choice was the wrong
        # sense of a single character, so only the score is constrained here.
        if status == "matched" and float(r["scorer_score"]) < args.threshold:
            prov_ok = False
            failures.append(f"{r['id']}: matched but score {r['scorer_score']}")
        if source == "adjudicated":
            d = decisions.get(r["id"])
            if d is None:
                prov_ok = False
                failures.append(f"{r['id']}: adjudicated without a decision")
            elif (d["chosen_code"] or "") != code:
                prov_ok = False
                failures.append(f"{r['id']}: code {code!r} != decision {d['chosen_code']!r}")
            elif not r["confidence"]:
                prov_ok = False
                failures.append(f"{r['id']}: adjudicated without a confidence")
        elif source == "auto":
            if r["confidence"] or r["rationale"]:
                prov_ok = False
                failures.append(f"{r['id']}: auto row carries adjudication fields")
            if r["id"] in decisions:
                prov_ok = False
                failures.append(f"{r['id']}: auto row has a decision")
        elif source == "manual":
            if not r["confidence"]:
                prov_ok = False
                failures.append(f"{r['id']}: manual match without a confidence")
        elif source != "unmatched":
            prov_ok = False
            failures.append(f"{r['id']}: unknown match_source {source!r}")
    checks.append(("5/6 provenance", prov_ok,
                   f"{sum(1 for r in rows if r['match_source'] == 'adjudicated')} adjudicated"))

    # 7. adjudications cover exactly the below-threshold items
    # A reviewer-supplied manual match IS the decision, so it needs no
    # adjudication row of its own (the ones introduced with the 156/181 splits
    # have none, and fabricating a `none` next to them would contradict the row).
    manual = {r["id"] for r in rows if r["match_source"] == "manual"}
    below = {r["id"] for r in rows if r["scorer_status"] != "matched"} - manual
    missing = below - set(decisions)
    # Decisions above the threshold are deliberate overrides: a single-character
    # item whose automatic match is the wrong sense (`上` -> `(在) N 上`) is
    # corrected by decision rather than by lowering the bar for every item.
    overrides = set(decisions) - below
    if missing and args.allow_pending:
        print(f"pending review: {len(missing)} below-threshold items have no decision\n")
    elif missing:
        failures.append(f"{len(missing)} below-threshold items have no decision")
    coverage_ok = not missing or args.allow_pending
    checks.append(("7 adjudication coverage", coverage_ok,
                   f"{len(below)} below threshold, {len(decisions)} decisions, "
                   f"{len(overrides)} overrides"
                   + (f", {len(missing)} pending" if missing and args.allow_pending else "")))

    # 8. every row either has a code or is unmatched
    recon = sum(1 for r in rows if r["2010_code"])
    orphan = [r["id"] for r in rows if not r["2010_code"] and r["match_source"] == "auto"]
    checks.append(("8 reconciliation", not orphan,
                   f"{recon} matched, {len(rows) - recon} unmatched"))

    # 9. 2010_review is verbatim; dangling references are reported, not fatal
    review_ok = True
    refs = 0
    dangling: set[str] = set()
    for r in rows:
        code = r["2010_code"]
        if not code:
            if r["2010_review"]:
                review_ok = False
                failures.append(f"{r['id']}: unmatched row carries a review")
            continue
        cands = bank.get(code, [])
        if not any(r["2010_review"] == c["review"] for c in cands):
            review_ok = False
            failures.append(f"{r['id']}: 2010_review is not the matched row's review")
            continue
        for segment in (r["2010_review"] or "").split(";"):
            m = REVIEW_CODE.match(segment.strip())
            if not m:
                continue
            ref = normalize_code(m.group(1))
            if ref.count(".") == 1 and not ref.startswith("7-9"):
                continue  # section-level reference
            refs += 1
            if ref not in bank:
                # Upstream data, not ours: `2.16.3` is referenced by the bank's
                # own row 365 but no 2.16 section exists in the 2010 file.
                dangling.add(ref)
    checks.append(("9 2010_review", review_ok,
                   f"{refs} full codes referenced, {len(dangling)} dangling upstream"
                   + (f" ({', '.join(sorted(dangling))})" if dangling else "")))

    # 12. canonical title (spec criterion 12). Criterion 10 — the item-level
    # gold set and its calibration — is a process requirement this script cannot
    # check; it is recorded as deferred in the spec.
    title_ok = True
    for r in rows:
        expected = r["grammar_point"].strip()
        for key in ("qualifier", "category_3", "category_2", "category_1"):
            label = (r.get(key) or "").strip()
            if label and label != expected:
                expected = f"{label} {r['grammar_point']}".strip()
                break
        if r["title"] != expected:
            title_ok = False
            failures.append(f"{r['id']}: title {r['title']!r} != {expected!r}")
    checks.append(("12 canonical title", title_ok,
                   f"{sum(1 for r in rows if r['title'] != r['grammar_point'])} titles carry a label"))

    # 11. determinism
    if args.check_rerun:
        before = args.matched.read_bytes()
        subprocess.run([sys.executable, str(Path(__file__).parent / "match_items.py")],
                       check=True, capture_output=True)
        after = args.matched.read_bytes()
        checks.append(("11 byte-identical re-run", before == after,
                       "unchanged" if before == after else "OUTPUT CHANGED"))

    print(f"{'check':<26}{'result':<8}detail")
    print("-" * 82)
    for name, ok, detail in checks:
        print(f"{name:<26}{'OK' if ok else 'FAIL':<8}{detail}")

    statuses = Counter(r["scorer_status"] for r in rows)
    print(f"\nscorer_status: {dict(statuses)}")
    print(f"match_source:  {dict(Counter(r['match_source'] for r in rows))}")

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
