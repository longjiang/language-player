"""Apply adjudications, resolve `review`, and emit the merged deliverable (SPEC-116, item 4).

Pipeline position: after `match.py` (automatic scoring) and `adjudicate.py`
(the committed decisions), this produces:

    data/grammar/hsk-2025-grammar-matched.csv          the 15-column deliverable
    data/grammar/matched/hsk-2025-grammar-level-N-matched.csv
                                                      per level, + provenance cols

Two things happen here that cannot happen earlier:

1. **Adjudications override the scorer** for every row that fell below the
   acceptance threshold. `adjudications.csv` is an input, so the run is
   deterministic despite an LLM in the loop.
2. **`review` is resolved** from 2010 codes to 2025 ids. This is a second pass
   because the code -> id map only exists once every row has a final match.

Usage:
    python3.10 scripts/grammar-match/merge.py
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (  # noqa: E402
    ADJUDICATIONS,
    CORRECTIONS,
    DELIVERABLE,
    EXTRACTED_DIR,
    LEVELS,
    MATCHED_DIR,
    level_num,
    write_csv,
)
from corrections import Corrections  # noqa: E402
from match import (  # noqa: E402
    MATCHED,
    OUTPUT_COLUMNS,
    CandidateIndex,
    load_2010,
    load_2025,
    score_pair,
    select,
    status_for,
    variants_for_2025,
    word_compatible,
)

# Appended after the 15 core columns so existing consumers keep their order.
# They exist so an adjudication can be reviewed inline, next to the row it
# describes, instead of by joining against adjudications.csv.
PROVENANCE_COLUMNS = ["scorer_score", "scorer_status", "match_source",
                      "confidence", "rationale"]

THRESHOLD_MATCHED = 0.85
THRESHOLD_REVIEW = 0.70

REVIEW_CODE = re.compile(r"^([0-9][0-9\-]*(?:\.[0-9A-Za-z]+)+)")


def cell(value: str) -> str:
    """Normalise line endings inside a cell.

    Source cells (notably 2010 `example_translation`) can carry `\r\n` from
    the original CSV. A deliverable should contain no carriage returns at all,
    so quoted embedded newlines are normalised to `\n` here.
    """
    return value.replace("\r\n", "\n").replace("\r", "\n")


def _best_row_for(row25: dict, candidates: list[dict]) -> tuple[dict | None, float]:
    """The most similar row of a code that still satisfies the word rule."""
    best, best_score = None, -1.0
    for cand in candidates:
        if not word_compatible(row25, cand):
            continue
        score = max((score_pair(v25, v10)
                     for v25 in variants_for_2025(row25)
                     for v10 in cand["_variants"]), default=0.0)
        if score > best_score:
            best, best_score = cand, score
    return best, best_score


def normalize_code(raw: str) -> str:
    """Pad section numbers so `4.2.4` matches the bank's `4.02.4`."""
    code = raw.strip()
    parts = code.split(".")
    if len(parts) == 3:
        level, section, item = parts
        if len(section) == 1:
            section = section.zfill(2)
        return f"{level}.{section}.{item}"
    if len(parts) == 2:
        level, section = parts
        if len(section) == 1 and not level.startswith("7-9"):
            section = section.zfill(2)
        return f"{level}.{section}"
    return code


def parse_review(text: str) -> tuple[list[str], list[str]]:
    """Split a 2010 `review` cell into (codes, unresolved free text)."""
    codes: list[str] = []
    free: list[str] = []
    for segment in text.split(";"):
        segment = segment.strip()
        if not segment:
            continue
        m = REVIEW_CODE.match(segment)
        if m:
            codes.append(normalize_code(m.group(1)))
        else:
            free.append(segment)
    return codes, free


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--extracted-dir", type=Path, default=EXTRACTED_DIR)
    ap.add_argument("--matched-dir", type=Path, default=MATCHED_DIR)
    ap.add_argument("--deliverable", type=Path, default=DELIVERABLE)
    ap.add_argument("--adjudications", type=Path, default=ADJUDICATIONS)
    ap.add_argument("--corrections", type=Path, default=CORRECTIONS)
    args = ap.parse_args()

    corrections = Corrections(args.corrections)
    rows25 = load_2025(args.extracted_dir)
    rows10 = load_2010(args.extracted_dir)
    index = CandidateIndex(rows10)
    # A code spans several rows (e.g. 2.14.2 has three). Pick the row whose
    # words actually line up with the 2025 cell -- taking the first row of the
    # code attached an example describing a different pattern.
    by_code: dict[str, list[dict]] = defaultdict(list)
    for row in rows10:
        by_code[row["code"]].append(row)

    # 1. Automatic decisions.
    auto: dict[int, tuple[float, dict | None, str]] = {}
    for row in rows25:
        score, row10 = select(row, index)
        auto[int(row["id"])] = (score, row10, status_for(score, THRESHOLD_MATCHED, THRESHOLD_REVIEW))

    # 2. Adjudications for the below-threshold tail.
    decisions: dict[int, dict] = {}
    if args.adjudications.exists():
        with args.adjudications.open(newline="", encoding="utf-8") as f:
            for d in csv.DictReader(f):
                decisions[int(d["id"])] = d
    else:
        print(f"warning: no {args.adjudications}; using automatic decisions only", file=sys.stderr)

    final: dict[int, tuple[dict | None, float, str, str]] = {}
    bad_chosen: list[tuple[int, str, str]] = []
    for row in rows25:
        rid = int(row["id"])
        score, row10, status = auto[rid]
        if status == MATCHED:
            final[rid] = (row10, score, status, "auto")
            continue
        d = decisions.get(rid)
        if d is None:
            final[rid] = (None, score, "unmatched", "unmatched")
            continue
        chosen = (d.get("chosen_code") or "").strip()
        if chosen:
            if chosen not in by_code:
                raise SystemExit(f"adjudication for {rid} names unknown code {chosen!r}")
            # `status` stays the scorer's verdict; `source` records that a
            # decision produced the final pairing. Overwriting status with
            # "adjudicated" duplicated match_source and lost the scorer's view.
            row10, best = _best_row_for(row, by_code[chosen])
            if row10 is None:
                bad_chosen.append((rid, row["grammar_point"], chosen))
                final[rid] = (None, float(score), status, "adjudicated")
            else:
                final[rid] = (row10, best, status, "adjudicated")
        else:
            final[rid] = (None, float(score), status, "adjudicated")

    if bad_chosen:
        print(f"\nERROR: {len(bad_chosen)} adjudications violate the word rule "
              "(no row of the chosen code contains the 2025 words):", file=sys.stderr)
        for rid, gp, code in bad_chosen:
            print(f"  id {rid}: {gp!r} -> {code}", file=sys.stderr)
        print("\nRevise adjudications.csv so every chosen code satisfies the rule, "
              "or set it to none.", file=sys.stderr)
        raise SystemExit(1)

    # 3. code -> [2025 ids] for review resolution.
    code_to_ids: dict[str, list[int]] = defaultdict(list)
    for rid, (row10, _score, _status, _src) in final.items():
        if row10 is not None:
            code_to_ids[row10["code"]].append(rid)
    for ids in code_to_ids.values():
        ids.sort()

    unresolved: Counter[str] = Counter()

    def resolve(text: str) -> list[int]:
        codes, free = parse_review(text)
        out: set[int] = set()
        for code in codes:
            ids = code_to_ids.get(code)
            if ids:
                out.update(ids)
            else:
                unresolved[code] += 1
        for item in free:
            unresolved[f"(no code) {item}"] += 1
        return sorted(out)

    # 4. Emit.
    header = OUTPUT_COLUMNS + PROVENANCE_COLUMNS
    merged: list[list] = []
    emitted: set[tuple[str, str]] = set()
    per_level: dict[str, list[list]] = defaultdict(list)

    for row in sorted(rows25, key=lambda r: int(r["id"])):
        rid = int(row["id"])
        row10, score, status, source = final[rid]
        emitted.add(("2025", str(rid)))
        if row10 is not None:
            emitted.add(("2010", str(row10["id"])))
        review = resolve(row10["review"]) if row10 is not None else []
        review_cell = "[" + ",".join(str(i) for i in review) + "]"

        record = [
            rid,
            level_num(row["_level"]),
            level_num(row10["_level"]) if row10 is not None else "",
            cell(row["category"]), cell(row["subcategory"]), cell(row["detail"]),
            cell(row["grammar_point"]),
            cell(corrections.apply("2025", str(rid), "examples", row["examples"])),
            row10["code"] if row10 is not None else "",
            cell(row10["pattern"]) if row10 is not None else "",
            cell(corrections.apply("2010", str(row10["id"]), "english",
                                   row10["english"])) if row10 is not None else "",
            review_cell,
            cell(row10["example"]) if row10 is not None else "",
            cell(corrections.apply("2010", str(row10["id"]), "example_translation",
                                   row10["example_translation"])) if row10 is not None else "",
            cell(row10["url"]) if row10 is not None else "",
        ]
        decision = decisions.get(rid) or {}
        # `confidence` stays empty for automatic matches: match_source already
        # says where the pairing came from, and inventing "high" for the scorer
        # would misrepresent it as an adjudicated decision.
        provenance = [
            round(score, 4),
            status,
            source,
            (decision.get("confidence") or "") if source == "adjudicated" else "",
            (decision.get("rationale") or "") if source == "adjudicated" else "",
        ]
        merged.append(record + provenance)
        per_level[row["_level"]].append(record + provenance)

    write_csv(args.deliverable, header, merged)

    args.matched_dir.mkdir(parents=True, exist_ok=True)
    for level in LEVELS:
        write_csv(args.matched_dir / f"hsk-2025-grammar-level-{level}-matched.csv",
                  header, per_level[level])

    # 5. Report to stdout.
    statuses = Counter(r[2] for r in final.values())
    print(f"rows: {len(merged)}")
    print(f"  matched (auto):       {statuses['matched']}")
    print(f"  matched (adjudicated): {sum(1 for r in final.values() if r[3] == 'adjudicated' and r[0] is not None)}")
    print(f"  unmatched:            {sum(1 for r in final.values() if r[0] is None)}")
    print(f"  reused 2010 codes:    {sum(1 for ids in code_to_ids.values() if len(ids) > 1)}")
    print(f"  unresolved review refs: {len(unresolved)} distinct")
    with_review = sum(1 for r in merged if r[11] != "[]")
    print(f"  rows with resolved review: {with_review}")
    print(f"  columns: {len(header)} ({len(OUTPUT_COLUMNS)} core + "
          f"{len(PROVENANCE_COLUMNS)} provenance)")
    corr_report = corrections.report(emitted)
    cr_path = args.matched_dir / "corrections-applied.csv"
    with cr_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["year", "key", "field", "original",
                                          "corrected", "note", "fires", "status"],
                           lineterminator="\n")
        w.writeheader()
        w.writerows(corr_report)

    print(f"  corrections applied:  {corrections.used_count()} "
          f"({len(corrections)} defined, {sum(1 for c in corr_report if c['status'] == 'applied')} distinct)")
    unused = corrections.unused(emitted)
    skipped = corrections.not_applicable(emitted)
    if skipped:
        print(f"  corrections not applicable (row not in output): {len(skipped)}")
        for s_ in skipped:
            print(f"    {s_['year']} {s_['key']}: {s_['original']!r}")
    if unused:
        print("\nERROR: corrections that never fired:", file=sys.stderr)
        for u in unused:
            print(f"  {u['year']} {u['key']} {u['field']}: {u['original']!r}", file=sys.stderr)
        raise SystemExit(1)

    print(f"\nwrote {args.deliverable}")
    print(f"wrote {len(LEVELS)} per-level files to {args.matched_dir}")


if __name__ == "__main__":
    main()
