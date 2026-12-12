# SPEC-139 lemma audit — de/it and the spaCy-generated lemmatization cache

- **Generated**: 2026-12-11 (one run per language; models are the trimmed sm models)
- **Method**: the server's audit tool over each language's lemma-table surfaces.
  F1 = engine lemma absent from the source lemma column, the Wiktionary
  headwords **and** wordfreq (zipf < 0.5). F2 = an `ADJ` token whose source
  mapping contains a verb-shaped lemma the engine never emits.
- **Why this report exists**: the whole-video cache is built by
  `utils_nlp.tokenizers` → spaCy for 19 languages. For 15 of them the text
  endpoint uses Simplemma or LemmatizationList, so their cache lemmas are
  spaCy-generated even though `/lemmatize-normalized` is fine.

> **Read this first.** F1 is a **candidate** count, not a user-facing defect
> rate. Rare vocabulary dominates (the Spanish baseline had 70% of F1 in the
> zipf < 0.5 bucket); the common-word buckets and the F2 queue are the
> actionable parts. The source tables are not a lemma oracle — German
> `sein → mein` is a table error, not a correction candidate.

## Coverage

| l2 | Path | Surfaces | F1 candidates | F1 rate | F2 candidates | Seeded entries |
|---|---|---:|---:|---:|---:|---:|
| `de` | text + video | 354,969 | 151,412 | 42.65% | 5,670 | **50** |
| `it` | text + video | 333,682 | 190,648 | 57.13% | 37,816 | **50** |
| `ca` | video only | 583,952 | 266,963 | 45.72% | 92,692 | **50** |
| `fr` | video only | 217,116 | 41,344 | 19.04% | 22,935 | **50** |
| `pt` | video only | 824,767 | 494,090 | 59.91% | 73,372 | **50** |
| `da` | video only | 1,103,631 | 658,669 | 59.68% | 10,640 | 0 |
| `el` | video only | 363,422 | 213,766 | 58.82% | 6,062 | 0 |
| `en` | video only | 41,582 | 2,601 | 6.26% | 443 | 0 |
| `fi` | video only | 100,000* | 70,275 | 70.28% | 841 | 0 |
| `lt` | video only | 284,065 | 124,328 | 43.77% | 2,186 | 0 |
| `mk` | video only | 132,844 | 73,113 | 55.04% | 13,165 | 0 |
| `no`/`nb` | video only | 1,235,848 | 552,203 | 44.68% | 24,463 | 0 |
| `nl` | video only | 714,147 | 268,206 | 37.56% | 16,231 | 0 |
| `pl` | video only | 50,000* | 29,042 | 58.08% | 3 | 0 |
| `ro` | video only | 305,728 | 171,799 | 56.19% | 16,968 | 0 |
| `sv` | video only | 660,308 | 337,519 | 51.12% | 12,441 | 0 |
| `uk` | video only | 190,725 | 61,627 | 32.31% | 1,762 | 0 |

`*` `fi` and `pl` were capped (100k / 50k surfaces) because their full
Simplemma tables are multi-million-row exports.

## What was seeded, and why only these

The five seeded files contain **F2 adds only** — the engine lemma stays primary
and the verb is appended. They passed a per-language participle-shape gate
(engine and surface endings plus a verb infinitive ending) and a manual review
that dropped nouns/finite forms the gate could not distinguish:

- `de`: `bestimmte → +bestimmen`, `vereinigten → +vereinigen`, …
- `it`: `organizzata → +organizzare`, `basato → +basare`, …
- `fr`: `compris → +comprendre`, `ouvert → +ouvrir`, …
- `pt`: `passado → +passar`, `querido → +querer`, …
- `ca`: `passat → +passar`, `conegut → +conèixer`, …

`de`/`it` affect both paths. `ca`/`fr`/`pt` affect **video only** — their text
endpoint stays on LemmatizationList. The offline export applies the same file,
so the exported table also gains the verb analysis for those surfaces.

These F2 seeds are **transitional**. The `puesto` case (online `[puesto]`, export
`[poner]`, no entry) showed that per-surface F2 data is a bridge, not a root
fix. SPEC-139's systematic participle-alternative merge is now implemented for
Spanish (`puesto/puesta → [puesto, poner]`); the de/it/fr/pt/ca seeds remain
until their indexes land.

**No data was seeded for the other ten.** The model does not expose a reliable
participle shape for them (`nl`, `da`, `sv`, `no`, `en`, `lt`, `mk`, `el`,
`fi`, `pl`, `uk`), or the candidate preview was too noisy (`ro`: `stat → sta`,
`ajute → ajuta`, `fericit → ferici`). Shipping those would add verb cards to
nouns and finite forms; the reports are the queue instead.

## F1 is not auto-applicable

The top F1 rows mix real verb-form misses with table errors and POS noise:

- real: German `willst → wollen`, `wirst → werden`, `möchten → mögen`;
  Italian `passati → passare`.
- table error: German `sein → mein`, `führen → fahren` (the TSV maps the
  surface to the wrong lemma).
- POS noise: `precio`, `tienda` (Spanish baseline), `quarto`/`esposa`
  (Portuguese) — a `primary` replacement would destroy the noun.

That is why the seeded files are F2-only and F1 stays a manual queue.

## Next steps

1. Curate the F2 top list per report (the candidate JSON has the surface,
   engine lemma, POS and verb). Start with `nl`, `ro`, `da`, `sv` — the largest
   queues after the seeded languages.
2. Add a participle-shape rule for a language only after checking its
   morphologizer and a 20-row preview; do not reuse the Spanish `-ado/-ido`
   rule blindly.
3. F1: hand-review the zipf ≥ 4 rows per language; never bulk-apply the
   table's first lemma.
4. Re-run the audit when a spaCy model or table changes:
   ```bash
   cd zerotohero-python-server
   python3.10 scripts/audit_lemma_corrections.py --l2 de --source auto \
     --out reports/lemma-audit-de.md --candidates /tmp/de-candidates.json
   python3.10 scripts/build_lemma_corrections_from_audit.py \
     --l2 de --candidates /tmp/de-candidates.json --max-entries 50
   ```
