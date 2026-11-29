"""Generate the QA report for the merged HSK grammar dataset (SPEC-116, item 5).

Writes into `data/grammar/matched/`:

    hsk-2025-grammar-matched-report.csv   one row per 2025 row + provenance
    hsk-2025-grammar-matched-unmatched.csv  the genuine gaps
    QA.md                                 the human-readable summary

Nothing here changes the deliverable; it only reports on it.

Usage:
    python3.10 scripts/grammar-match/qa_report.py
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
)
from merge import normalize_code  # noqa: E402

# Source typos are corrected from corrections.csv (an input), not hardcoded here.


def load(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--deliverable", type=Path, default=DELIVERABLE)
    ap.add_argument("--adjudications", type=Path, default=ADJUDICATIONS)
    ap.add_argument("--out-dir", type=Path, default=MATCHED_DIR)
    args = ap.parse_args()

    for path in (args.deliverable, args.adjudications):
        if not path.exists():
            raise SystemExit(f"missing {path}; run merge.py first")

    rows = load(args.deliverable)
    decisions = {d["id"]: d for d in load(args.adjudications)}

    # Per-level matched counts.
    per_level: dict[str, Counter] = defaultdict(Counter)
    for r in rows:
        per_level[r["hsk_2025_level"]]["total"] += 1
        if r["2010_code"]:
            per_level[r["hsk_2025_level"]]["matched"] += 1
        else:
            per_level[r["hsk_2025_level"]]["unmatched"] += 1

    # Reuse: one 2010 code attached to several 2025 rows.
    by_code: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        code = r["2010_code"]
        if code:
            by_code[code].append(r["id"])
    reused = {c: ids for c, ids in by_code.items() if len(ids) > 1}

    # Confidence distribution of adjudicated rows.
    conf = Counter(d["confidence"] for d in decisions.values())
    adjudicated_code = {i for i, d in decisions.items() if d["chosen_code"]}

    # Unresolved `review` references: codes mentioned by a matched 2010 row that
    # no 2025 row matched, plus the free-text entries that carry no code at all.
    unresolved: Counter[str] = Counter()
    bank = {}
    for level in LEVELS:
        for r in load(EXTRACTED_DIR / f"hsk-2010-grammar-level-{level}.csv"):
            bank.setdefault(r["code"], r)
    for code in by_code:
        src = bank.get(code)
        if not src:
            continue
        for segment in (src["review"] or "").split(";"):
            segment = segment.strip()
            if not segment:
                continue
            m = re.match(r"^([0-9][0-9\-]*(?:\.[0-9A-Za-z]+)+)", segment)
            if not m:
                unresolved[f"(no code) {segment}"] += 1
                continue
            ref = normalize_code(m.group(1))
            if ref.count(".") == 1 and not ref.startswith("7-9"):
                unresolved[f"(section) {m.group(1)}"] += 1
            elif ref not in bank:
                unresolved[m.group(1)] += 1

    # Corrections: prefer the artifact merge.py writes, which records how many
    # times each fix actually fired. Guessing from output text is unreliable.
    corrections = []
    applied_path = args.out_dir / "corrections-applied.csv"
    if applied_path.exists():
        with applied_path.open(newline="", encoding="utf-8") as f:
            corrections = [c for c in csv.DictReader(f) if c.get("original")]
        for c in corrections:
            c["applied"] = c["status"] == "applied"
    elif CORRECTIONS.exists():
        with CORRECTIONS.open(newline="", encoding="utf-8") as f:
            corrections = [c for c in csv.DictReader(f) if c.get("original")]
        for c in corrections:
            c["applied"] = False

    # Report CSV.
    report_path = args.out_dir / "hsk-2025-grammar-matched-report.csv"
    unmatched_path = args.out_dir / "hsk-2025-grammar-matched-unmatched.csv"
    args.out_dir.mkdir(parents=True, exist_ok=True)

    header = ["id", "hsk_2025_level", "grammar_point", "category_1",
              "2010_code", "match_source", "confidence",
              "rationale", "2010_review"]
    out = []
    unmatched = []
    for r in rows:
        d = decisions.get(r["id"], {})
        code = r["2010_code"]
        status = "auto" if (code and r["id"] not in decisions) else (
            "adjudicated" if code else "unmatched")
        rec = {
            "id": r["id"],
            "hsk_2025_level": r["hsk_2025_level"],
            "grammar_point": r["grammar_point"],
            "category_1": r["category_1"],
            "2010_code": code,
            "match_source": status,
            "confidence": d.get("confidence", "auto"),
            "rationale": d.get("rationale", ""),
            "2010_review": r["2010_review"],
        }
        out.append(rec)
        if not code:
            unmatched.append(rec)

    for path, records in ((report_path, out), (unmatched_path, unmatched)):
        with path.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=header, lineterminator="\n")
            w.writeheader()
            w.writerows(records)

    # Markdown summary.
    total = len(rows)
    matched = total - len(unmatched)
    lines = []
    lines.append("# HSK 2025 Grammar Match — QA Report\n")
    lines.append(f"Generated by `scripts/grammar-match/qa_report.py`. "
                 f"Deliverable: `data/grammar/hsk-2025-grammar-matched.csv`.\n")
    lines.append("## Totals\n")
    lines.append(f"| metric | value |\n|---|---|\n"
                 f"| rows | {total} |\n"
                 f"| matched | {matched} |\n"
                 f"| — automatic (score ≥ 0.85) | {matched - len(adjudicated_code)} |\n"
                 f"| — adjudicated | {len(adjudicated_code)} |\n"
                 f"| unmatched | {len(unmatched)} |\n"
                 f"| 2010 codes reused | {len(reused)} |\n")
    lines.append("\n## Per level\n")
    lines.append("| level | rows | matched | unmatched |\n|---|---|---|---|\n")
    for level in sorted(per_level):
        c = per_level[level]
        lines.append(f"| HSK {level} | {c['total']} | {c['matched']} | {c['unmatched']} |\n")

    lines.append("\n## Adjudication confidence\n")
    lines.append(f"| confidence | decisions |\n|---|---|\n")
    for k in ("high", "medium", "low"):
        lines.append(f"| {k} | {conf[k]} |\n")

    lines.append("\n## Reused 2010 rows\n")
    lines.append("One 2010 row may back several 2025 rows (see the spec's "
                 "uniqueness policy). Top reuse:\n")
    lines.append("| 2010 code | 2025 ids |\n|---|---|\n")
    for code, ids in sorted(reused.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:10]:
        lines.append(f"| {code} | {', '.join(ids)} |\n")

    lines.append("\n## Unresolved `review` references\n")
    lines.append(f"{len(unresolved)} distinct references in `2010_review` do not "
                 "resolve to a bank code: either a section-level code (`5.4`), a "
                 "code the bank does not contain, or free text (`第10课课文4 等`). "
                 "The codes are carried verbatim, so these stay visible rather "
                 "than being dropped.\n")
    if unresolved:
        lines.append("\n| reference | occurrences |\n|---|---|\n")
        for ref, n in unresolved.most_common(10):
            lines.append(f"| `{ref}` | {n} |\n")

    lines.append("\n## Source corrections\n")
    lines.append("Applied from `corrections.csv` at the output stage; the raw "
                 "source files stay verbatim. A correction is *not applicable* "
                 "when its row never matched a 2025 row, so it never reaches the "
                 "deliverable.\n")
    if corrections:
        lines.append("\n| year | row | field | wrote | corrected | in deliverable |\n"
                     "|---|---|---|---|---|---|\n")
        for c in corrections:
            mark = "applied" if c["applied"] else "not applicable"
            lines.append(f"| {c['year']} | {c['key']} | {c['field']} | "
                         f"`{c['original']}` | `{c['corrected']}` | {mark} |\n")
        applied = sum(1 for c in corrections if c["applied"])
        fired = sum(int(c.get("fires") or 0) for c in corrections)
        lines.append(f"\n{applied} of {len(corrections)} corrections reach the "
                     f"deliverable ({fired} row-level fixes, since a reused 2010 "
                     "row is corrected each time it is emitted). The rest target "
                     "rows that no 2025 row matched, so they never surface. "
                     "`validate.py` asserts no corrected original survives.\n")
    else:
        lines.append("No corrections defined.\n")

    lines.append("\n## Known limitations\n")
    lines.append("- `id` **528** (`X了Y，Y了X`) matches `3.07.1` because both "
                 "reduce to the CJK sequence `了了`; the correct `7-9.133` scores "
                 "lower. Accepted and documented (gold set flags it).\n")
    lines.append("- Single-character 2025 items are capped and adjudicated, but "
                 "polysemy still reaches adjudication: `把、被` resolves to "
                 "`3.14.1` (the 把 construction) because 把 is a listed member, "
                 "so the attached English gloss describes only 把.\n")
    lines.append("- Group cells attach **one** 2010 row, chosen from the listed "
                 "items. A 2025 row listing five paraphrases therefore gets the "
                 "gloss of just one of them.\n")

    lines.append("\n## Pending human review\n")
    lines.append("The spec's trust-check step: review every `medium`/`low` "
                 "decision plus a 10% sample of `high`. This report is generated "
                 "by the same process that made the decisions, so it cannot "
                 "substitute for that check — it only makes the sample small "
                 "enough to do.\n")
    lines.append("\nThe deliverable now carries the decisions inline: filter "
                 "`match_source = adjudicated` and read `confidence` and "
                 "`rationale` on the same row. No join against "
                 "`adjudications.csv` is needed.\n")
    n_sample = max(1, conf["high"] // 10)
    high_ids = sorted((i for i, d in decisions.items()
                       if d["confidence"] == "high" and d["chosen_code"]), key=int)[:n_sample]
    lines.append(f"\nHigh-confidence sample ({n_sample} rows): "
                 f"{', '.join(high_ids)}\n")

    qa_path = args.out_dir / "QA.md"
    qa_path.write_text("".join(lines), encoding="utf-8")

    print(f"rows: {total} | matched: {matched} | unmatched: {len(unmatched)}")
    print(f"adjudicated: {len(adjudicated_code)} | reused codes: {len(reused)} | "
          f"unresolved refs: {len(unresolved)}")
    print(f"wrote {report_path}")
    print(f"wrote {unmatched_path}")
    print(f"wrote {qa_path}")


if __name__ == "__main__":
    main()
