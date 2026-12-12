# SPEC-139 — Server Lemma Validation and Multi-Analysis Corrections

## Metadata

- **Spec ID**: SPEC-139
- **Feature**: A server-side post-correction layer that validates every tokenizer-produced lemma against a lexicon and can attach a second analysis to a token (e.g. the verb behind an adjectival participle). Fixes Spanish `omitirán → omitier` (not a word) and `estampado` / `disecada` (adjective lemma shown, verb analysis missing), and is designed to cover every language that can hit the same failure classes.
- **Status**: **implemented (v1 + task 3 partial, 2026-12-11)** — server read-path correction layer, Spanish data, offline export, mobile lemma-table v3, audit tool + Spanish baseline, and task 3: all 15 video-path languages + de/it audited, F2 data seeded for de/it/fr/pt/ca. The other ten video languages are report-only (see [task 3 coverage](#task-3-coverage-2026-12-11)).
- **Created**: 2026-12-11
- **ROADMAP Phase**: Phase 9 — Backend Consolidation (cross-cutting NLP; dictionary-visible)
- **Governing decisions**: [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md) (tokenizer ordering), [ADR-0029](../adr/0029-registry-single-source-of-truth.md) (registry is the single source of truth), [ARCH-016](../arch/016-server-tokenization.md) (unified token schema: `lemmas[]`, first entry is the primary analysis)
- **Related specs**: [SPEC-057](057-alternative-tokenizers-difficult-l2s.md) §4.6 (trimmed spaCy for de/es/it), [SPEC-132](132-popup-dictionary-all-lemmas.md) (popup looks up every lemma analysis), [SPEC-125](125-popup-dictionary-surface-entry.md) (surface entry), [SPEC-018](018-local-tokenization-mobile.md) (offline lemma tables), [SPEC-061](061-video-lemmatization-supabase-cache.md) / [ARCH-034](../arch/034-video-lemmatization-cache.md) (whole-video cache), [SPEC-106](106-derived-data-maintenance.md) (derived data), [SPEC-109](109-subs-search-forms-filter.md) (inflection-driven forms filter), [ARCH-038](../arch/038-inflectors.md) (the inflectors' engines, coverage and failure modes)
- **Reported**: mobile iPad, document reader + video subtitles, 2026-12-11

---

## Overview

The unified pipeline trusts the language engine's lemma. For rule-based engines that is unsafe: a generated candidate can be a non-word, and a POS-aware engine can legitimately pick one analysis while dropping another that a learner needs. The reported Spanish cases are:

| Surface | Engine output | Why it is wrong for the product |
|---|---|---|
| `omitirán` | lemma `omitier` | Not a Spanish word. The dictionary then AI-generates a card for `omitier` that says it is probably a misspelling of `omitir`. |
| `estampado` | lemma `estampado` (ADJ) | Valid adjective, but the popup never receives `estampar`, so the verb card the learner expects cannot appear (SPEC-132 can only look up analyses the tokenizer supplied). |
| `disecada` | lemma `disecado` (ADJ) | Same class: the feminine participle resolves to the masculine adjective headword, and the verb `disecar` is never sent, so the verb card is missing. |

This spec proposes a **correction layer at the normalization boundary**: the tokenizer remains the segmentation/POS engine, but its lemma output is validated against a per-language lexicon and amended from audited data before the unified response (and the offline export) is produced.

The layer is deliberately **read-path**, not engine-path. Both the per-text lemma cache and the whole-video cache store the tokenizer's raw output and normalize on read ([`app_directus.py`](../../zerotohero-python-server/app_directus.py) calls `normalize_by_lang(..., lemmatizer_module=...)` per cached line). Correcting in the normalizer therefore fixes existing cached content without a cache purge — which is the difference between a one-day fix and a multi-day backfill.

---

## Evidence (2026-12-11)

Reproduced locally with the server's installed engine — spaCy 3.7.5, `es_core_news_sm` 3.7.0, trimmed pipeline:

```
omitirán  → omitier   VERB   Mood=Ind|Number=Plur|Person=3|Tense=Fut|VerbForm=Fin
omitirá   → omitier   VERB
omitieron → omiteír   VERB
omitiría  → omitier   VERB
omitir    → omitir    VERB   (infinitive is fine)
partirán  → partir    VERB   (other -ir verbs are fine)
estampado → estampado ADJ    Gender=Masc|Number=Sing|VerbForm=Part
disecada  → disecado  ADJ    Gender=Fem|Number=Sing|VerbForm=Part
```

Root cause of `omitier`: spaCy's Spanish lemmatizer is rule-based and, for future 3pl, proposes `rán → er` (`omitier`, the -er rule) and `án → ∅` (`omitir`). It filters candidates against a 2,277-entry verb lemma index — and **`omitir` is not in that index** (`partir`, `vivir` are). With no valid candidate, it returns the rule candidates in order and the first one wins. `token.lemma_` is then the only lemma stored ([`lemmatize_spacy.py`](../../zerotohero-python-server/lemmatize_spacy.py) `lemmatize()`), and `_normalize_spacy()` emits exactly one analysis ([`lemmatize_unified.py`](../../zerotohero-python-server/lemmatize_unified.py)).

Root cause of the missing `estampar`: `estampado` is tagged `ADJ` (`VerbForm=Part`). The adjective lemmatizer returns the adjective lemma, which is a real headword, so the engine is not "wrong" — it simply never offers the verb analysis. The server normalizer keeps one analysis, and the popup only looks up what it receives.

`disecada` is the same F2 class, not an F1 error: the surface is feminine, but the dictionary adjective headword is the masculine `disecado`, which is a real lemma. What is missing is the verb `disecar`; the TSV maps it from every inflected form.

All reported surfaces map correctly in the Spanish LemmatizationList TSV:

```
omitir   → omitirán
estampar → estampado, estampada
disecar  → disecada, disecadas, disecado, disecados
```

So the data needed to correct these cases already exists server-side; it is just not applied to the online path.

### Why the offline dictionary is not the cause

If the offline path had produced these tokens, the lemma line would read `omitir` (TSV) or `omit` (Snowball), and `estampar` (TSV). The observed `omitier` is unique to the trimmed spaCy model. Spanish has no dictionary segmentation (`TOKENIZER_CONFIG.es` = snowball + lemma table), and the offline dictionary never selects lemmas. The reported screenshots are the server path.

---

## Scope — every language that can hit these failure classes

### Failure classes

| ID | Class | Description | Engines exposed |
|---|---|---|---|
| **F1** | Invalid/incorrect primary lemma | Rule-generated candidate is not a word, or a real word that is the wrong lemma for the surface | Rule-based lemmatizers: spaCy `rule` mode (de/es/it/hr); any future rule engine |
| **F2** | Lost secondary analysis | Engine picks one POS analysis and the other valid analysis (usually verb vs adjective/participle, or homograph) is never emitted. Spanish: `estampado → estampar`, `disecada → disecar` | Every engine that returns one lemma: spaCy, Simplemma, LemmatizationList (first candidate), kuromoji |
| **F3** | Context-dependent errors | Even POS-aware engines mis-tag (es `omitía → NOUN`, `considerárseles → considerársel`; it `corsi` as ADJ) | spaCy de/es/it/hr |
| **F4** | Online/offline divergence | Offline table ordering/multiplicity differs from the online engine's output | All languages with `hasLemmaTable` |

### A. Online text path (`LEMMATIZER_REGISTRY`)

Source: [`lemmatize_unified.py`](../../zerotohero-python-server/lemmatize_unified.py) lines 128–170.

| l2 | Engine | F1/F2 exposure | Lexicon available for validation |
|---|---|---|---|
| `de` | spaCy `de_core_news_sm` (trimmed) | Yes | `lemmatization-de.txt` |
| `es` | spaCy `es_core_news_sm` (trimmed) | **Yes — reported** | `lemmatization-es.txt` |
| `it` | spaCy `it_core_news_sm` (trimmed) | Yes | `lemmatization-it.txt` |
| `hr` | spaCy `hr_core_news_sm` | Yes | **None** (no LemmatizationList, no Simplemma coverage) |
| `hi` / `hin` | spaCy `xx_ent_wiki_sm` | No — model has no lemmatizer (surface fallback) | n/a |

### B. Video path (`utils_nlp.tokenizers`)

Source: [`utils_nlp.py`](../../zerotohero-python-server/utils_nlp.py) lines 6–31. The whole-video cache is built by `lemmatizer_by_lang()`, which resolves **spaCy** for all of the following. Their video lemmas are therefore exposed to F1/F2 even when the text endpoint uses a different engine. Raw cache is normalized with `_normalize_spacy()` on read.

These 19 are the **video-path languages** used in the rollout: their video cache is spaCy-built even when `/lemmatize-normalized` uses Simplemma or LemmatizationList, so a correction file for one of them fixes **video lemmas only**. `de`/`es`/`it`/`hr` are the only ones where both paths use spaCy (`es` is done; `hr` is deferred for lack of a lexicon).

| l2 | Text-path engine | Lexicon source |
|---|---|---|
| `ca` | LemmatizationList | TSV |
| `da` | Simplemma | Simplemma data (exportable) |
| `de` | spaCy | TSV |
| `el` | Simplemma | Simplemma data (already exported, `lemmatization-el-simplemma.txt`) |
| `en` | LemmatizationList | TSV |
| `es` | spaCy | TSV |
| `fi` | Simplemma | Simplemma data (export capped at 50k rows) |
| `fr` | LemmatizationList | TSV |
| `hr` | spaCy | **None** |
| `it` | spaCy | TSV |
| `lt` | Simplemma | Simplemma data |
| `mk` | Simplemma | Simplemma data |
| `no` / `nb` | Simplemma | Simplemma data |
| `nl` | Simplemma | Simplemma data |
| `pl` | Simplemma | Simplemma data (capped) |
| `pt` | LemmatizationList | TSV |
| `ro` | LemmatizationList | TSV |
| `sv` | LemmatizationList | TSV |
| `uk` | LemmatizationList | TSV |

`kor` appears in the spaCy list but is caught earlier by `lemmatize_korean`, so it is not a spaCy language in practice. `hi` is not in the video list.

### C. Offline tables

Every language with `hasLemmaTable` in `TOKENIZER_CONFIG` ([`constants.ts`](../../packages/shared/src/constants.ts)) is exposed to F4: the export is a static TSV (or Simplemma-derived) table while the online engine is POS-aware. Spanish is the sharpest case today: online says `estampado` (ADJ) and offline says `estampar`, so the two surfaces show different primary lemmas.

### D. Out of scope for this spec

- Non-spaCy engines that are wrong for language-specific reasons (the dedicated tokenizers: jieba, MeCab, Kiwi, pymorphy2, CAMeL, Zeyrek, …).
- Redesigning the popup (SPEC-125/SPEC-132 already render multiple analyses).
- Dictionary entry generation (AI or otherwise).
- Changing the tokenizer choice (that was SPEC-057; this spec keeps the engines).

---

## Proposed solution

### Decision

**Option A (this spec): validate and amend lemmas at the normalization boundary.**

The normalizer receives the engine's raw tokens, the tokenizer's POS, and the `l2`. It:

1. Looks up the tokenizer lemma in a per-language **lexicon** (the lemma column of the language's lemma table, or a Simplemma-derived lexicon).
2. If the lemma is missing from the lexicon and the surface has an audited **correction entry**, replaces the primary lemma.
3. If the token is a valid analysis of another word (e.g. `ADJ` + `VerbForm=Part`) and an audited **secondary entry** exists, appends it to `lemmas[]` (primary stays first, per ARCH-016).
4. Otherwise returns the engine lemma unchanged.

Corrections and secondary analyses come from a reviewed data file — not from runtime heuristics.

### Rejected alternatives

| Option | Why rejected |
|---|---|
| **B. Switch es/de/it back to LemmatizationList/Simplemma** | Fixes F1 for many forms but loses the POS disambiguation that motivated trimmed spaCy (SPEC-057 §4.6: `como→como` SCONJ not `comer`; `corsi→corso`), and would regress F2/F3 differently. |
| **C. Fix the popup/dictionary layer** | Wrong layer: the bad lemma is already in the token and in saved-word keys; the popup cannot recover `estampar` because it is never sent. |
| **D. Patch the spaCy model data in place** | Model-version-specific, not auditable, lost on upgrade, and cannot cover Simplemma/LemmatizationList/video-path formats. |
| **E. Regenerate offline tables from raw trimmed spaCy** (pending SPEC-057 item) | Would copy `omitier` into the offline table. Only acceptable with this spec's corrections applied. |

### Data file

One reviewed JSON per corrected language, e.g. `zerotohero-python-server/data/lemmatization-corrections/es.json`:

```json
{
  "version": 1,
  "l2": "es",
  "model": "es_core_news_sm@3.7.0",
  "lexicon": { "source": "lemmatization-es.txt", "lemmas": 67739 },
  "entries": {
    "omitirán": {
      "primary": "omitir",
      "pos": "VERB",
      "reason": "spaCy candidates omitier (rán→er) + omitir (án→∅); lemma_index lacks omitir, so omitier wins"
    },
    "estampado": {
      "export_primary": "estampado",
      "add": [{ "lemma": "estampar", "pos": "VERB", "reason": "adjectival participle" }]
    },
    "disecada": {
      "export_primary": "disecado",
      "add": [{ "lemma": "disecar", "pos": "VERB", "reason": "feminine adjectival participle" }]
    }
  }
}
```

Rules for the file:

- Keyed by **surface**, not lemma, so it can be applied without re-running the engine and works on cached raw.
- `primary` is only for an audited **replacement**. Online, it is applied only when the engine lemma fails lexicon validation, and it must never override a valid POS-aware choice (`como`, `corso`). Optional `pos` overrides `part_of_speech` when the engine also mis-tagged the token (e.g. `omitíais` → `PROPN`).
- `export_primary` is the offline export's first lemma. F2 entries use it so the adjective stays ahead of the verb (`estampado, estampar`; `disecado, disecar`) even though the TSV only lists the verb. F1 entries can omit it and fall back to `primary`.
- `add` entries are appended only when the token is tagged `ADJ`; they never replace the engine lemma. This is what keeps `disecado` as the adjective primary while exposing `disecar`.
- The TSV lemma column is **not** a complete validity lexicon — it lacks many participle/adjective lemmas (`omitido`, `disecado`). That is why "lemma ∉ lexicon" only triggers a replacement for an entry that carries `primary`; `add`-only entries never replace.
- Every entry has a `reason`; the file is reviewed like code.

### Runtime hook

In `_normalize_spacy(raw, l2)` ([`lemmatize_unified.py`](../../zerotohero-python-server/lemmatize_unified.py)):

```python
raw = lemma_corrections.apply_corrections(raw, l2)   # read-path, fail-open
for t in raw:
    lemmas = t.get("lemmas") or [
        {"lemma": t["lemma"], "part_of_speech": t["pos"]}
    ]
```

#### Lookup mechanics (hash tables)

There is no scanning, stemmer, trie, or per-request file read. Two static, read-only structures are built once per worker:

| Structure | Python type | Key | Value | Spanish size |
|---|---|---|---|---|
| Correction map | `dict[str, Correction]` | NFC-lowercased **surface** | `primary` / `add[]` / `reason` | depends on audit; ~0.2 KB/entry, so 10k entries ≈ 2 MB |
| Lemma lexicon | `set[str]` | NFC-lowercased **lemma** | membership only | 67,739 strings: 2.1 MB table + ~4 MB strings |

**Why hash tables.** Every operation is an exact-match lookup on a static key set — the two questions are "does this exact surface have an audited correction?" and "is this exact lemma in the lexicon?". That is precisely a hash-table workload: average O(1), no ordering, no range or prefix queries. A list scan would be O(491k) per token; a sorted array + binary search would be O(log n) with worse cache behavior; SQLite would add a query per token. Python's `dict`/`set` are open-addressing hash tables; the string hash (SipHash) is computed once per key object and cached, so a lookup is a hash, a mask to a slot, and one or two probes. Worst-case collisions degrade to O(n) in a bucket, but the data is trusted and static, and Python randomizes hashes per process, so there is no hash-flooding path from subtitle text.

**Measured against SQLite.** Same Spanish data, 200k random probes, warm page cache, Python 3.10:

| Operation | In-memory dict / set | SQLite file |
|---|---|---|
| surface → lemma (491,547 rows) | 0.18 µs | 6.47 µs |
| lemma membership (67,739 rows) | 0.07 µs | 4.72 µs |

The runtime correction map is far smaller than 491k entries, so its probes are faster still (~0.05 µs). SQLite's advantage is memory and startup, not latency: the full surface map costs ~160 MB RSS in a dict versus a 26.6 MB database, and SQLite needs no per-worker load (~0.2 s for the lemma set). That is why the full map stays in audit/export tooling and SQLite is only the fallback for ad-hoc surface lookups — the request path is the ~6 MB lemma set plus the small correction map, where SQLite would be ~70–100× slower per token.

**Per-token flow.**

1. Non-word tokens (`PROPN`, `PUNCT`, `SYM`, `NUM`, empty) are skipped — no lookup. Proper nouns are deliberately excluded so a surname is never "corrected" into a common lemma.
2. `key = NFC(surface).casefold()` — accent-preserving, no stemming. NFC matters because macOS-sourced text can be NFD while the TSV is NFC.
3. **Lookup 1** `corrections.get(key)`: one dict probe. Most tokens have no entry, so the common path ends here and the engine lemma is emitted unchanged.
4. Only if an entry exists: **lookup 2** `lemma not in lexicon` (set membership), and only if the entry has a `primary`. This is the F1 gate.
5. `add` entries apply when `pos == "ADJ"` (F2), using the same entry — no third lookup.

So the common token costs one NFC + casefold + one dict probe (~225 ns measured); a corrected token adds a set probe (~40 ns). The lexicon is **never** consulted for tokens without a correction entry, which is why the per-token cost stays flat regardless of how large the lexicon grows.

**Lifecycle and concurrency.** Both structures are loaded lazily per language on first use and never mutated afterwards — no resizing, no eviction, no lock on the read path. `functools.lru_cache(maxsize=None)` on `get_corrections(l2)` / `get_lemma_lexicon(l2)` is sufficient; a load race can at worst build the same immutable object twice. Gunicorn runs up to 4 `gthread` workers × 4 threads; concurrent reads of an immutable dict/set are safe under the GIL.

**Failure modes (fail-open).** Missing correction file → empty dict, engine lemma passes through. Missing lexicon → skip `primary` replacement (cannot validate) but still apply audited `add` entries. Malformed entry → log at info level and ignore that entry. No exception may escape the normalizer; a tokenization endpoint must never 500 because a correction file is missing.

**What is *not* loaded at runtime.** The full 491,547-entry `surface → [lemmas]` map (~160 MB RSS) is audit/export tooling only. The runtime needs the 67,739-entry lemma set plus the small correction map. If a future correction ever needs an ad-hoc surface lookup, the 24 MB SQLite sidecar (≈6 µs/query) is the fallback — never the in-memory full map.

The same correction application should be factored into a helper used by `_normalize_lemmatization_list()` if corrections are later applied to LemmatizationList-routed languages. For v1 only `_normalize_spacy` is hooked.

### Why the normalizer and not the engine

| | Normalizer (read path) | Engine (write path) |
|---|---|---|
| Existing per-text raw cache | Corrected on every response | Stale until cache namespace bump |
| Existing whole-video raw cache | Corrected on every response | Stale until `spa` namespace bump |
| New entries | Corrected | Corrected |
| Raw consumers (`/lemmatize-video`, `utils_nlp.lemmas_from_text`) | Still raw/uncorrected | Corrected |
| Cache invalidation cost | None | Per-language rebuild |

The only losers are raw consumers, which are audited in the cache section below.

---

## Data pipeline (audit first, no blind generation)

A new offline tool — proposed `zerotohero-python-server/scripts/audit_lemma_corrections.py` — produces the correction file:

1. Build the **lexicon** for the language (lemma column of the TSV; Simplemma dictionary for languages without a TSV; dictionary headword set for `hr` if available).
2. Run the trimmed spaCy model over a source set:
   - all surfaces in the language's TSV (491,547 for `es`),
   - plus the SPEC-056 corpus and a wordfreq top-N sample,
   - plus the reported sentences as fixtures.
3. Flag:
   - **F1**: engine lemma ∉ lexicon, and the surface has a lemma-table mapping → propose the table's lemma(s).
   - **F2**: token `pos == ADJ` and the surface's table mapping contains a verb-shaped lemma (`-ar/-er/-ir`, or a lemma already attested in the lexicon) → propose as an `add`. Apply this to **every inflected surface** in the table — gender and number variants (`disecada`, `disecadas`, `disecado`, `disecados`), not only the masculine singular.
   - **F3**: hand-curated only (no automatic proposal).
   - **Cross-check** (optional, where the language has a usable inflector): require the proposed lemma to generate the surface; a mismatch goes to manual review rather than being rejected automatically.
4. Emit a report (counts, samples, per-language) and a candidate JSON. A human reviews the diff; the committed file is the runtime input.
5. Re-run the tool when the spaCy model or the lemma table changes; CI compares the committed file against the fixtures.

Runtime heuristics are intentionally limited to "lemma ∉ lexicon + audited entry exists". No suffix rules at request time, no runtime scans.

#### Manual F3 curation

F3 (context-dependent mis-tags) is never generated automatically. The workflow:

1. **Trigger** — an F3 sample in the audit report, a user report, or a
   token/dictionary mismatch (e.g. `considerárseles` tagged `NOUN` and
   lemmatized to `considerársel`).
2. **Capture evidence** — the sentence, token, engine `lemma`/`pos`/`morph`,
   the TSV mapping, the dictionary headword(s), and the inflector output when
   it covers the form.
3. **Choose the shape**:
   - a valid secondary reading exists → `add` only, with `export_primary` set
     to the reading that stays first; never replace;
   - the engine lemma is invalid and no valid reading exists → `primary`
     (plus `pos` when the token is also mis-tagged);
   - the token is only wrong in some contexts → do **not** add a global
     replacement; defer or use `add`.
4. **Add the entry** with `"source": "manual"`, a `reason` that includes the
   sentence/evidence, and a fixture test in `test_lemma_corrections.py`.
5. **Review and re-check** — run the test, then re-run the audit when the spaCy
   model upgrades; a manual entry that the engine now gets right is harmless
   (the replacement is conditional) but should be re-evaluated.

Worked example — `considerárseles` (added in v1):

```json
"considerárseles": {
  "primary": "considerar",
  "pos": "VERB",
  "source": "manual",
  "reason": "spaCy tags the enclitic form as NOUN and returns considerársel; audited F3 fix (SPEC-057 §4.6)"
}
```

The same file holds automatic and manual entries; the `manual` source makes
the provenance explicit during review.


### Inflectors: build-time cross-check, not a lexicon

The server already has forward inflection endpoints — `inflect_pattern` (en/fr/de/es/it/nl), `inflect_pymorphy` (ru/uk, full lexeme), `inflect_japanese`, and `inflect_korean` — used by the forms filter (`useInflectedSearchTerms`, SPEC-109). Their engines, routes, response contract, caching and known failure modes are documented in [ARCH-038](../arch/038-inflectors.md). They are useful to this spec, but only in the audit, and they do not replace the lexicon:

| Inflector | Languages | Shape | Covers the reported forms? |
|---|---|---|---|
| `pattern` | en, fr, de, es, it, nl | Hand-curated **verb** form sets per language; forward only | **No for Spanish**: the config requests only present + past imperfective (13 forms) — no future, no participle, so it would not generate `omitirán` or `disecada`. German produces `gemacht` but not `gemachte`. |
| `pymorphy2` | ru, uk | Full lexeme (all POS, all forms) | Yes for ru/uk. ru is not a spaCy language; uk is spaCy on the video path only |
| Japanese / Korean | ja, ko | Table-driven verb/adjective conjugation | Not relevant: dedicated tokenizers, not spaCy |

What they are good for in this spec:

- **Cross-check**: where the inflector covers the form, assert `surface ∈ inflect(proposed_lemma)` before a `primary`/`add` is committed. This catches bad table rows and wrong candidate lemmas.
- **Candidate discovery** where the TSV has no row: build a reverse index from inflector output for the language's verb lexicon and intersect it with the lexicon.
- **Quality signal, not authority**: pattern's Spanish coverage is deliberately partial and its output is generated, not attested; a mismatch should send the entry to manual review, never auto-reject a correct TSV row.

What they cannot do:

- They cannot validate that a **lemma is a word** — they will happily inflect a non-word. The lexicon (TSV / Simplemma lemma set) remains the validity authority.
- They do not cover most of the affected languages: no inflector exists for `ca`, `da`, `el`, `fi`, `hr`, `lt`, `mk`, `no`, `pl`, `pt`, `ro`, `sv`.
- They are not a runtime component: pattern/pymorphy are too slow and too fragile per token, and the correction file already carries the result.

**How the Spanish grid would be extended (deferred).** `pattern_inflections['es']` is not a conjugation engine; it is a set of *slots* passed to `pattern.es.conjugate`. The current grid requests only PRESENT and PAST imperfective, which is why 13 rows come back. Adding a `FUTURE` block with `(person, number, mood, aspect)` keys would generate `omitirán` (`conjugate(..., tense=FUTURE, person=3, number=PLURAL)` → `omitirán`); the dict values are ignored. Participles are **not** a person/number slot: `conjugate(..., tense=PAST, aspect=PERFECTIVE)` returns the preterite (`disecó`), and `tense=PARTICIPLE` is not supported, so `-ado/-ido` needs a rule/table (including irregulars) or another engine. That is why v1 keeps the TSV as the source and leaves the config extension as a separate improvement for the forms filter.

---

## Accuracy evaluation

### Risks and mitigations

| Risk | Example | Likelihood | Mitigation |
|---|---|---|---|
| **False replacement** of a valid but rare lemma missing from the lexicon (proper nouns, neologisms, regionalisms) | a surname absent from the TSV | Medium | Skip `PROPN`, `PUNCT`, spaces; only replace when the surface has a table mapping; keep a per-language allowlist; review the F1 report sample |
| **Participle noise** — adding a verb that is not the intended reading of a lexicalized adjective | es `colorado → colorar`, `pesado → pesar` | Medium | Product decision: show both analyses, adjective first (SPEC-132 already renders groups); restrict `add` to audited entries, not every `-ado` form; measure popup cards per tap |
| **Inflector mismatch** — treating generated forms as attestation | pattern.es missing future/participles; German missing feminine `gemachte` | Medium | Use inflectors only as an audit cross-check where they cover the form; never auto-reject a TSV row on a mismatch; never use them as the validity lexicon |
| **POS ambiguity regression** — "fixing" a correct POS choice | `como` (SCONJ) vs `comer` | Low if rule enforced | Never override a lemma that is in the lexicon; only F1 replacements are allowed |
| **`-ido` ambiguity** — participle could be `-er` or `-ir` | `comido→comer`, `vivido→vivir` | Low | Use the table's exact surface mapping, never suffix heuristics |
| **Model upgrade changes fixtures** | `omitir` added to `lemma_index` in a future model | Medium | Pin fixtures in CI; re-run the audit on upgrade; corrections remain harmless if the engine already produces the right lemma |
| **Saved words/SRS keyed on a bad lemma** | user saved `omitier` | Medium | Primary changes do not migrate old saved words; decide on a one-off migration (Open Questions) |
| **Derived data drift** | word frequency, video difficulty, search indexes | Low–Medium | Audit consumers before enabling; run SPEC-106 maintenance if counts change |
| **Offline/online divergence** | `estampado`: online ADJ primary, offline `estampar` | High without work | Align the export from the same correction file (see Offline parity) |

`disecada` illustrates why the adjective must stay primary: in `piel disecada` ("tanned/dried hide") the adjective is the likely reading, while `disecar` (to stuff/taxidermy) is the etymological verb. Both cards are legitimate; the learner picks. The layer must add the verb, not replace the adjective.

### Measurement plan

- New metric: **invalid-lemma rate** = tokens whose primary lemma is not in the lexicon / word tokens, computed per language on the SPEC-056 corpus and a sample of real video lines.
- Target: the reported fixtures always pass; invalid-lemma rate improves or stays flat per language; a 100-correction manual sample has ≥90% correct replacements and ≤2% harmful replacements.
- Regression: popup entry counts per tap for the sample; no new AI-generated card for a corrected surface.
- Do not claim language-wide improvement until the audit report exists for that language.

---

## Performance evaluation

Measured locally on 2026-12-11 (macOS, Python 3.10, spaCy 3.7.5 / `es_core_news_sm` 3.7.0):

| Item | Measurement | Implication |
|---|---|---|
| `lemmatization-es.txt` | 497,560 rows; 491,547 surfaces; 67,739 distinct lemmas; 11.1 MB | Source data already shipped |
| Full `{surface: [lemmas]}` dict in memory | ~160 MB RSS per process | **Do not load at runtime**; 4 gunicorn workers would add ~640 MB |
| Lemma **set** only | 2.1 MB table + ~4 MB strings; ≈22 MB total RSS in an otherwise-empty Python process; load ~0.2 s | Runtime-viable; matches the 67,739 lemmas |
| SQLite sidecar (optional) | 24.1 MB on disk; 0.59 s to build; ~6 µs per indexed lookup | Fallback for on-demand surface lookups if a precomputed correction map is insufficient |
| Spanish export payload | 491,547 entries; 14.5 MB raw JSON; **1.5 MB gzip** | Offline download is manageable; the `lemmaTableSize: 280_000` estimate in `TOKENIZER_CONFIG` is stale |
| Audit run | ~14 ms per 200 tokens → ~35 s for 491k surfaces (plus model load) | Offline tooling only; never in the request path |

Request-path cost (measured, Python 3.10, local Mac): a 1M-token simulation of the real path — `NFC` + `casefold` + `dict.get` + set membership — runs at **239 ns/token**; the common no-entry path is **225 ns** because the lexicon check short-circuits. `NFC` + `casefold` alone is 182 ns, i.e. normalization dominates; set membership is 40 ns and a dict lookup 45 ns. A 200-token block therefore costs ≈0.05 ms. The correction JSON is small — ~0.2 KB/entry, so even 10k entries ≈2 MB. First use per worker pays the lazy load (~0.2 s for the lemma set); gunicorn runs up to 4 `gthread` workers with `preload_app = False` ([`gunicorn.conf.py`](../../zerotohero-python-server/gunicorn.conf.py)), so the budget is per worker: keep it under ~10 MB each.

Payload growth: one extra lemma object only for audited `add` surfaces (a subset of `ADJ` tokens). Negligible for text and video responses; no change to the raw cache format.

---

## Cache analysis and rebuild plan

### What is cached today

| Cache | Key | Stores | Corrected by read-path hook? |
|---|---|---|---|
| Per-text lemma cache (`lemmatization` bucket, namespace `spacy-trim-v2`) | `(lang, hash(text))` | Raw engine token dicts | **Yes** — normalization happens after retrieval |
| Whole-video cache (`lemmatized_subs`) | `{iso639-3}/{video_id}` (only `kor`/`lzh` are `v2/`) | Raw engine token dicts per subtitle line | **Yes** — `normalize_by_lang()` runs per line on read |
| Client in-memory `TokenCache` (web/mobile) | line text | Normalized tokens, per session | N/A — refetched on reload |

Sources: [`utils_cache.py`](../../zerotohero-python-server/utils_cache.py) `_lemmatized_subs_key`, [`app_directus.py`](../../zerotohero-python-server/app_directus.py) normalized video path, [`use-video-token-cache.ts`](../../apps/mobile/hooks/use-video-token-cache.ts).

### Verdict for the proposed v1

**No cache bust is required.** These corrections use only data present in the cached raw token: the surface, the engine lemma, and `pos`. The layer is applied after retrieval, so an entry written years ago returns the corrected lemmas today.

Verification (must be part of the implementation task): pick an existing `lemmatized_subs/spa/...` entry containing `omitirán` / `estampado` / `disecada`, call the normalized endpoint before and after the hook, and assert the response changes while the raw file does not.

### If a rebuild is ever required

A rebuild is only needed if corrections become context-dependent (requires `morph`/`tag` that old raw lacks), if the engine output itself is rewritten, or if a raw consumer must be fixed.

**Option 1 — namespace bump, lazy rebuild (recommended if that day comes).**

1. Add the affected language(s) to `_lemmatized_subs_key()` (`spa` → `v3/spa/{id}`), and bump the per-text namespace (`spacy-trim-v3`). Make the per-text namespace language-scoped first — the current name is shared by de/es/it and a bump would invalidate all three.
2. Old keys stay orphaned until deleted; new keys rebuild on first view (no downtime, no thundering herd).
3. Optional warm: iterate cached video IDs for the language and call `/lemmatize-video-normalized` with a small concurrency limit. Cost per video ≈ lines × per-line spaCy time; the whole-video cache exists precisely to avoid per-line calls at read time, so warm at low priority.
4. Clean up old keys with the batched cache-delete path (`delete_from_lemmatized_subs_cache_many`); remember the remote host has **no copy-back**, so remote old entries need an explicit delete too.
5. Never purge globally: `v3/` is per language, and a global purge discards every other language's cache for nothing (ARCH-034 migration note 2).

**Option 2 — purge + lazy rebuild.** Same cost, frees storage sooner, risks a cold spike. Use only under storage pressure.

**Cost sizing before choosing:** count keys under `lemmatized_subs/<iso3>/` locally and on the remote host for the affected language. The local dev cache has no `spa` directory (only `deu`, `eng`, `fra`, …), so production sizing must come from the deployed cache, not the repo.

### Derived data

`utils_nlp.lemmas_from_text()` / `lemmas_from_lines()` are the raw-lemma helpers used for lexical diversity (MTLD). A repository search found no callers outside `utils_nlp.py` itself, but video difficulty and word-frequency pipelines must be re-checked before the layer changes any raw output. If they do consume raw lemmas, follow SPEC-106 rather than silently recomputing.

---

## Offline parity evaluation

### Current state

- The export is built from the LemmatizationList TSV **plus the correction file** ([`lemmatize_export.py`](../../zerotohero-python-server/lemmatize_export.py)).
- For each surface it emits `[export_primary/primary, ...adds, ...TSV lemmas]`: `omitirán → [omitir]`, `estampado → [estampado, estampar]`, `disecada → [disecado, disecar]`. Offline users therefore see the same ordered lemmas as online for the audited cases.
- It remains context-free: outside the audited entries, offline still picks the first TSV candidate (`como → comer` risk), while online uses POS-aware spaCy.

### Risks

| Risk | Detail |
|---|---|
| **Divergence grows** | Online becomes POS-aware + multi-analysis; offline stays first-candidate + single. Two devices can show different primary lemmas for the same word. |
| **Regenerating from raw spaCy** | The pending SPEC-057 item ("regenerate mobile lemma tables from trimmed spaCy") would import `omitier` and the missing participles. It must be conditioned on this spec's corrections or dropped. |
| **Cap interactions** | `fi`, `pl`, `tr`, `sw` are capped at 50,000 rows. A correction row outside the cap cannot be shipped unless the cap policy changes. |
| **Stale installs** | `LEMMA_TABLE_VERSION` is `3`, but `hasLemmaTable()` now accepts `LEMMA_TABLE_MIN_VERSION = 2`: a v2 table stays readable while `isLemmaTableCurrent()` fails and the background refresh downloads v3. No Snowball degradation during the upgrade. |
| **Size estimate** | `lemmaTableSize` for `es` is now 1,500,000 bytes (measured: 1.5 MB gzipped / 14.5 MB raw). Progress UI and any download budget use the real size. |

### Proposed offline design

1. **Single source of truth**: build the export from the TSV **plus the correction file**. For each surface, emit `[primary (if present), ...adds, ...table lemmas not already listed]`, deduped — so `disecada` exports `["disecado", "disecar"]` even though the TSV only maps `disecar`, and the offline order matches the online normalizer.
2. Keep the TSV as the source for lemmas that need no correction; do not regenerate from raw spaCy.
3. `LEMMA_TABLE_VERSION` is now `3` (shipped with this implementation). Verify the background download path and the manual "download offline dictionary" path both store v3.
4. Measure the real export size per language and replace the `lemmaTableSize` estimates (or have the export report `entry_count`/`Content-Length` and persist it).
5. Accept documented divergence where offline has no POS: it cannot disambiguate by context, but the ordered export makes the reported cases match online (`omitir`; `estampado, estampar`; `disecado, disecar`).
6. For languages without a table (`hr`), offline parity is not achievable in this spec; document the gap rather than pretending.

### Device migration

- v3 tables are written with `INSERT OR REPLACE` and delete the old rows first ([`tokenizer-db.ts`](../../apps/mobile/lib/tokenizer-db.ts) `storeLemmaTable`), so the switch is atomic per language.
- The background download is throttled and skipped in Offline Mode; a manual dictionary re-download must force it.
- Implemented: a v2 table remains readable (`LEMMA_TABLE_MIN_VERSION = 2`) while `isLemmaTableCurrent()` triggers the v3 refresh; `storeLemmaTable` replaces the rows atomically when it lands.

---

## Baseline (2026-12-11, Spanish)

The first full audit ([`139-audit-baseline-es.md`](139-audit-baseline-es.md)) ran
the trimmed model over 491,547 surfaces:

| Class | Count | Note |
|---|---:|---|
| F1 candidates | 292,996 (59.6%) | 276,690 are zipf < 0.5; common-word buckets are 2.2% at zipf 4–5 and 1.0% at 5+ |
| F2 candidates | 31,362 (6.4%) | highest-confidence queue; 9 already covered |
| Existing entries | 61 | covers 41 F1 + 9 F2 of the wider set |

The raw F1 count is **not** a defect rate: the model mangles rare vocabulary
(`abalaustrar → abalaustracer`) and the lexicon is incomplete. The actionable
queue is F2 + high-frequency F1; see the report's "Next steps".

### Task 3 coverage (2026-12-11)

All 15 spaCy video-path languages plus de/it were audited with
[`139-audit-baseline-video.md`](139-audit-baseline-video.md). F2 data (add-only)
was seeded where a participle-shape gate and manual review were reliable:

| Language | Path | Seeded entries |
|---|---|---:|
| `es` | text + video | 61 |
| `de`, `it` | text + video | 50 each |
| `ca`, `fr`, `pt` | video only | 50 each |
| `da`, `el`, `en`, `fi`, `lt`, `mk`, `no`, `nl`, `pl`, `ro`, `sv`, `uk` | video only | 0 — report-only |

The no-data group either lacks a reliable participle shape in the model or
produced noun/finite-form noise in the preview (`ro`). F1 remains manual-only
for every language because the source tables have their own errors (`sein →
mein`).

## Rollout plan (task items)

Each item is a separate commit; documentation updates ship with the behavior they describe.

| # | Task | Deliverable / acceptance |
|---|---|---|
| 1 | **Audit tool + baseline report** | ✅ Implemented — `scripts/audit_lemma_corrections.py` (TSV + Wiktionary + wordfreq, F1/F2 candidates, frequency stratification); [Spanish baseline](139-audit-baseline-es.md) |
| 2 | **Correction layer + Spanish data** | ✅ Implemented — `lemma_corrections.py`, `data/lemmatization-corrections/es.json` (61 entries, one manual F3), `_normalize_spacy` hook, `test_lemma_corrections.py`; cached-video raw applies on read |
| 3 | **Extend to de/it and the video-path languages** | 🟡 Partially implemented — all 15 video-path languages + de/it audited; high-confidence F2 data seeded for de/it/fr/pt/ca (50 each); [video baseline](139-audit-baseline-video.md). The other ten are report-only (no reliable participle shape / noisy table); `hr` still deferred |
| 4 | **Offline export alignment** | ✅ Implemented — export applies corrections; `LEMMA_TABLE_VERSION` 3; `lemmaTableSize` updated; test asserts the mobile order |
| 5 | **Docs + cache decision** | ✅ Implemented — ARCH-016/017/018/028/029/034 and SPEC-013/018/057 updated; no `v3` cache namespace needed (read-path); SPEC-106 audit not triggered |

Diagnostics: the server logs a debug line per replacement (`surface → old/new`) and an info summary per response (`replaced=`, `extended=`); the fail-open paths use `logger.warning(..., exc_info=True)` because they are real error paths.

---

## Acceptance criteria (v1, met)

- `omitirán` → `lemmas: ["omitir"]` in `/lemmatize-normalized` and in a normalized cached video line.
- `estampado` → `lemmas: ["estampado", "estampar"]` (SPANISH; adjective primary).
- `disecada` → `lemmas: ["disecado", "disecar"]` (SPANISH; adjective primary).
- The popup for each token shows the expected cards (`omitir`; `estampado` + `estampar`; `disecado` + `disecar`) and no AI card for a non-word.
- Invalid-lemma rate on the per-language corpus does not regress; the manual precision sample meets the targets above.
- Runtime memory stays within the per-worker budget; no full TSV load.
- Offline export v3 reproduces the same ordered lemmas for the fixtures.
- Existing `spa` cache entries are corrected without a rebuild (verified by fixture).
- All checks: `npx turbo typecheck`, relevant Python tests, `npm run check:docs`.

---

## Decisions (resolved 2026-12-11)

1. **Participle secondaries — always.** Every audited `ADJ + VerbForm=Part`
   entry appends the verb analysis; the adjective stays first. SPEC-132 already
   renders multiple groups.
2. **Correction data home — committed JSON.** `data/lemmatization-corrections/`
   is reviewed like code and versioned with the code; no Supabase table.
3. **Lexicon authority for `hr` — defer.** No low-confidence corrections; the
   language stays on the engine until a lexicon exists.
4. **Raw cache — accept stale raw.** Corrections are read-path; no `spa` `v3/`
   namespace bump and no purge. Only a future context-dependent correction or a
   raw consumer would require a rebuild.
5. **Saved words — leave.** Entries saved as `omitier` stay; an optional
   one-off migration script is only warranted if users report it.
6. **F3 — same file, manual provenance.** Hand-curated fixes live in `es.json`
   with `"source": "manual"`; see [Manual F3 curation](#manual-f3-curation).
7. **Inflector coverage — TSV for v1.** The `pattern_inflections['es']`
   extension (future/participle slots) is deferred; it would benefit the forms
   filter, not correctness, and is documented above.
8. **Offline fallback — keep v2 readable.** `LEMMA_TABLE_MIN_VERSION = 2` and
   `isLemmaTableCurrent()` allow the v3 refresh without degrading to Snowball.

---

## Out of scope

- Replacing spaCy, Simplemma, or LemmatizationList (ADR-0018 / SPEC-057 decisions stand).
- Fixing the dedicated tokenizers (jieba, MeCab, Kiwi, pymorphy2, CAMeL, Zeyrek).
- UI changes beyond what SPEC-132 already does.
- Dictionary/AI prompt changes.
- A general "lemma quality" score across all 110 L2s; this spec covers the spaCy-exposed set and the offline tables.

---

## References

- [ARCH-016 — Server-Side Tokenization Pipeline](../arch/016-server-tokenization.md)
- [ARCH-034 — Video Lemmatization Cache](../arch/034-video-lemmatization-cache.md)
- [SPEC-057 — Alternative Tokenizers for Difficult L2s](057-alternative-tokenizers-difficult-l2s.md) §4.6
- [SPEC-061 — Supabase Video Lemmatization + Cache ID Rebinding](061-video-lemmatization-supabase-cache.md)
- [SPEC-132 — Popup Dictionary Looks Up Every Lemma Analysis](132-popup-dictionary-all-lemmas.md)
- [SPEC-018 — Mobile Local Tokenization & Lemmatization](018-local-tokenization-mobile.md)
- [SPEC-106 — Derived Data Maintenance](106-derived-data-maintenance.md)
- [SPEC-139 audit baseline — Spanish](139-audit-baseline-es.md)
- [SPEC-139 audit baseline — de/it and the video path](139-audit-baseline-video.md)
- [ARCH-038 — Inflectors](../arch/038-inflectors.md) (forward vs reverse direction, `/inflect-*` coverage and limits)
- Code: `zerotohero-python-server/lemma_corrections.py`, `data/lemmatization-corrections/es.json`, `lemmatize_unified.py`, `lemmatize_spacy.py`, `lemmatize_export.py`, `utils_cache.py`, `utils_nlp.py`, `app_directus.py`, `inflect_pattern.py`, `inflect_pymorphy.py`; `apps/mobile/lib/tokenizer.ts`, `tokenizer-db.ts`; `packages/shared/src/constants.ts`, `packages/utils/src/search-terms.ts`
