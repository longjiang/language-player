# SPEC-141 frozen evaluation protocol — Spanish

- **Status**: Stages 0–7 measured, 2026-12-14 (labels third-pass machine reviewed; the human-review gate was closed by the owner on 2026-12-14; results opened at Stage 7)
- **Governs**: [SPEC-141](141-spanish-subtitle-lemmatization.md) Stages 0–1
- **Related**: [SPEC-139](139-lemma-validation-and-multi-analysis.md),
  [SPEC-132](132-popup-dictionary-all-lemmas.md),
  [ARCH-016](../arch/016-server-tokenization.md),
  [ARCH-034](../arch/034-video-lemmatization-cache.md),
  [ADR-0029](../adr/0029-registry-single-source-of-truth.md)

This document freezes the evaluation protocol, the held-out manifest, the
baseline workloads and the numeric budgets **before** any correction rule is
written. Held-out accuracy is not computed here and stays sealed until Stage 7.
Everything below is reproducible from the committed harness in
`zerotohero-python-server/eval/spanish/`.

---

## 1. What is frozen

| Artifact | Path | Identity |
|---|---|---|
| Held-out manifest | `zerotohero-python-server/eval/spanish/holdout/manifest.json` | 52 videos, 1,059 targets, seed 141 |
| Machine-readable labels | `zerotohero-python-server/eval/spanish/holdout/labels.json` | 1,059 labels (1,000 agreed, 59 adjudicated, 1,042 review-confirmed, 17 review-corrected) |
| Label passes | `zerotohero-python-server/eval/spanish/holdout/labeling/pass-a*.jsonl`, `pass-b*.jsonl` | two independent passes |
| Label review | `zerotohero-python-server/eval/spanish/holdout/labeling/review-0*.jsonl`, `review-corrections.json` | third independent pass (machine) |
| Development fixtures | `zerotohero-python-server/eval/spanish/fixtures.json` | acceptance cases, contrasts, false splits |
| Baseline workloads | `zerotohero-python-server/eval/spanish/workloads.json` | 3 videos, 300 cues |
| Baseline results | `zerotohero-python-server/eval/spanish/results/baseline-20261214.json` | latency, memory |
| Stage 1 data audit | `zerotohero-python-server/eval/spanish/results/tsv-audit.json` | TSV, dictionary, feasibility |
| Stage 1 index report | `zerotohero-python-server/eval/spanish/results/candidates-index.json` | artifact provenance |
| Stage 1 benchmark | `zerotohero-python-server/eval/spanish/results/index-bench.json` | size, cost, fan-out |

Frozen source revisions:

| Source | Checksum / version | Counts |
|---|---|---|
| `data/lemmatization-lists/lemmatization-es.txt` | sha256 `6d3638c27bd9…94129` | 497,560 rows; 491,547 surfaces; 67,738 lemmas; 5,877 multi-lemma surfaces; 0 casefold collisions; all NFC |
| `data/dictionaries.db` (`wiktionary`, `lang_code='spa'`) | sha256 `060c8df9aac7…49af5c`, 1,503,817,728 bytes | 243,711 heads; 7,158 verb infinitives; 4,740 pronominal verb heads |
| Engine | spaCy 3.7.5, `es_core_news_sm` 3.5.0 (trimmed: tok2vec, morphologizer, attribute_ruler, lemmatizer) | server `lemmatize_spacy` path |
| Server revision at pilot/freeze | `627559d` (local backend) | — |

The pilot's `tmp/lpes/` directory is not used by this protocol. Its ten videos
are excluded by ID from the held-out sample and remain tuning material only.

Harness revisions: `zerotohero-python-server` `c6eae52` (Stage 0),
`3dce6fe` (Stage 1), `277a0d8` (Stage 2), `05926ea` (Stage 3),
`11f3022` (Stage 4), `9b91e92` (Stage 5), `fa65ab0` (Stage 6),
`7a37ed2` and `d9319dd` (Stage 7), `f76c4a7` (gunicorn/B7 measurement);
mobile `383567e22` (Stage 5).

---

## 2. Sampling protocol

Frame: 12 Spanish title searches (`receta`, `documental`, `noticias`, `vlog`,
`podcast`, `tecnología`, `deporte`, `música`, `enseñanza`, `salud`, `economía`,
`naturaleza`), up to 100 results each, excluding the 17 pilot video IDs and the
3 workload videos. Selection then round-robins across searches inside each
locale quota so one genre cannot fill a locale on its own:

| Locale | Quota | Sampled |
|---|---:|---:|
| `es` | 30 | 30 |
| `es-419` | 12 | 12 |
| `es-ES` | 5 | 5 |
| `es-US` | 3 | 3 |
| `es-MX` | 2 | 2 |
| **Total** | **52** | **52** |

Per video: cues with at least 5 whitespace-separated words, up to 60 cues
sampled deterministically with `random.Random("141:<youtube_id>")`. A video
needs at least 40 usable cues to enter the sample. Each cue is analysed with
the deployed trimmed spaCy pipeline; targets are stratified:

| Stratum | Quota per video | Frozen count |
|---|---:|---:|
| ordinary/irregular verb | 7 | 364 |
| ambiguous noun (TSV readings disagree or engine contradicts the mapping) | 4 | 208 |
| attached pronoun candidate | 4 | 179 |
| adjective | 2 | 104 |
| proper name | 2 | 100 |
| non-verb control | 2 | 104 |
| **Total** | **21** | **1,059** |

Each target records `video`, `start`, `duration`, `cue_sha256`, `token_index`,
`start_offset`, `end_offset`, `surface`, the engine lemma/POS, the TSV
candidates and the dictionary heads for those lemmas. Subtitle text is not
committed: the cue hashes are the identity and the text is re-fetched.

Rebuild and verification:

```bash
cd zerotohero-python-server
python3.10 eval/spanish/sample_holdout.py verify   # re-fetch + hash/offset check
python3.10 eval/spanish/sample_holdout.py build    # rebuild from the frozen ids
```

`verify` currently reports `verified 1059 targets across 52 videos`.

The sample is a **development/evaluation instrument**, not an estimate of the
catalog: videos are deliberately enriched across genres, and quotas over-sample
attached forms and ambiguous nouns relative to natural frequency. Report
naturally sampled and enriched groups separately.

---

## 3. Labelling protocol

Labels answer one question: **which Spanish dictionary headword(s) should a
learner get when tapping this token in this cue?**

- The labelling input contains only `id`, `surface` and the cue with the target
  wrapped in `[[...]]`. It contains no engine lemma/POS and no TSV mapping, so
  the label cannot anchor on the thing being evaluated.
- Two independent passes labelled all 1,059 targets from cue context alone.
  Agreement is exact on the ordered `(lemma, POS)` sequence: **1,000 / 1,059
  (94.4%)**.
- The 59 disagreements were adjudicated against the frozen dictionary snapshot;
  each adjudicated label records `label_status: "adjudicated"` and a note.
- A third independent review pass then reviewed every current label with the
  cue context and the label in view: **1,042 confirmed, 17 corrected, 2
  reviewer suggestions rejected by the coordinator**. The 17 corrections fix
  POS strings, dangling function-word POS, non-headword participle
  alternatives, three kind/lemma calls and `darnos → darse`; `review-corrections.json`
  records every change.
- Every label carries `kind` (`verb`, `noun`, `adjective`, `name`, `adverb`,
  `other`), ordered `lemmas`, `alternatives`, `confidence` and a short note.

**Caveat (recorded in the manifest):** all three passes and the adjudication
are machine-assisted, not independent human Spanish speakers; the labels are
marked `machine-reviewed-labels`. The **human-review gate was closed by the
owner on 2026-12-14**, accepting the labels as final for this evaluation
without a native-speaker pass. This is recorded as an owner decision, not as
human review.

### Label definitions

| Term | Definition used for scoring |
|---|---|
| Expected analyses | The ordered `lemmas[]` for the token in that cue; first entry is what the popup should show first. |
| Applicable entry | The expected lemma has a head with a compatible POS in the frozen dictionary snapshot. 805 / 1,059 targets have one; for the rest the correct answer is "no applicable entry", which is not the same as a wrong head. |
| Invented head | A lemma that is not a head in the frozen snapshot **and** not a well-formed Spanish word for the surface (e.g. `desayunamo`, `unirtar`). A rare but legitimate lemma is not an invented head. |
| False verb promotion | A non-verb token whose primary analysis becomes a verb. |
| Decomposition error | A clitic decomposition that is not legal for the host (wrong pronoun order, ineligible finite host, orthographic near miss). |
| Token-boundary error | The returned token text, offsets or tap target differ from the original surface. |
| Lookup fan-out | Dictionary/LLM lookups triggered by one tap. |

Scores use the first entry and "any entry" separately; alternatives count for
"any entry" only.

---

## 4. Metrics (defined now, computed in Stage 7)

Popup level, per reported group (naturally sampled vs enriched; verb vs
non-verb):

- correct relevant first dictionary entry (rate);
- correct entry anywhere (rate);
- invented heads (count/rate);
- false verb promotions (count/rate on non-verb controls);
- decomposition errors and token-boundary/offset errors;
- lookup fan-out per tap.

Correction behaviour, separately for every changed primary:

| Bucket | Meaning |
|---|---|
| `changed` | primary lemma/POS differs from the deployed baseline |
| `incorrect → correct` | benefit |
| `correct → incorrect` | harm |
| `unchanged correct` | no-op on a correct analysis |
| `changed but still incorrect` | movement without a correct answer |

Report absolute accuracy **and** benefit versus harm among changed analyses
(`benefit / changed`, `harm / changed`). Do not report a single accuracy number
for the enriched sample alone.

Uncertainty: paired bootstrap by **video** (not by token), 95% interval,
for every rate above.

---

## 5. Baseline workloads and measurements

Three workload videos, disjoint from both the pilot and the held-out sample:

| YouTube id | Catalog id | Locale |
|---|---|---|
| `-GiMrnM5uDw` | 90000007616 | es |
| `-qIqNvnV6EA` | 90000012465 | es |
| `0OHMdzd2QPk` | 90000004739 | es |

300 cues (100 per video), frozen by hash in `workloads.json`. Measurements on
macOS, Python 3.10.4, 8 CPUs, local Flask on `:5001`, warm process:

| Workload | Measurement |
|---|---|
| In-process single cue (`engine.analyze([text])`) | p50 0.87–1.14 ms; p95 1.40–2.09 ms |
| In-process batch (300 cues, one `analyze`) | 72.6–80.7 ms total = 0.24–0.27 ms/cue |
| HTTP `/lemmatize-normalized`, cache miss | p50 232.7 ms; p95 247.6 ms |
| HTTP `/lemmatize-normalized`, warm cache | p50 1.28 ms; p95 3.50 ms |
| HTTP `/lemmatize-normalized/batch` (300 lines) | 64.9–67.6 ms total = 0.22 ms/cue |
| HTTP concurrent (8 clients × 25 requests) | 1,175.7 req/s; p95 9.95 ms |
| HTTP `/lemmatize-video-normalized` (231 lines) cold / warm | 1,226 ms / 613 ms |
| In-process RSS after model load | 387.9 MB |
| Local Flask RSS | 501.3 MB (dev server, not gunicorn) |

The single-cue cold path is dominated by the per-text lemma cache round trip,
not by the engine. Budgets below therefore separate engine-path additions from
cache behaviour.

**Deployment gap (explicit):** the production shape is gunicorn with 4
`gthread` workers × 4 threads, `preload_app=False`, `max_requests=1000`. It is
not simulated locally, so per-worker and aggregate memory under that
configuration remain unmeasured until a deployment-equivalent run before
Stage 4.

---

## 6. Numeric budgets (decision gate)

Proposed from the measured baseline with headroom, and frozen before rule work.
"Pass" means measured in Stage 1 on this machine.

| # | Budget | Limit | Measured | Status |
|---|---|---:|---:|---|
| B1 | Added candidate-lookup latency per cue, p95 | ≤ 0.5 ms | 0.30–0.45 ms | pass |
| B2 | Added batch lookup latency, 300 cues | ≤ 50 ms | 6.0 ms | pass |
| B3 | SQL statements per line (fan-out) | ≤ 2 | 2 | pass |
| B4 | First-use initialization per thread/worker | ≤ 20 ms | 5.3 ms | pass |
| B5 | Candidate artifact size on disk | ≤ 128 MB | 71.8 MB | pass |
| B6 | Per-worker RSS delta, file-backed | ≤ 64 MB | +44.7 MB | pass |
| B7 | Aggregate added physical memory (all workers) | ≤ 96 MB | 74.2 MB upper bound (0.6 MB/worker footprint + 71.8 MB shared index) | pass |
| B8 | Concurrent candidate lookups, 8 clients | ≥ 10,000/s | 14,727/s | pass |
| B9 | Warm single-cue HTTP p95 after integration | ≤ 5.0 ms | 1.77 ms | pass |
| B10 | Batch HTTP total, 300 lines, after integration | ≤ 100 ms | 81.4–88.1 ms | pass |
| B11 | Concurrent HTTP throughput after integration | ≥ 90% of baseline | 1,178.4 req/s median (100.2%) | pass |
| B12 | Fresh (uncached) single-cue HTTP p95 after integration | ≤ baseline + 10 ms | +6.4 ms (254.04 vs 247.61) | pass |
| B13 | Cold cached-video load after integration | ≤ baseline + 10% | +4.7–7.0% warm-to-warm | pass |
| B14 | Offline download growth (`es`) | ≤ 25% | 1.63 MB gzip unchanged; lightweight resolver (Stage 5 amendment) | pass |
| B15 | Offline installed growth (`es`) | ≤ 25% | 27.57 MB installed unchanged; lightweight resolver (Stage 5 amendment) | pass |
| B16 | Non-verb regression (absolute) | ≤ 1.0 pp | — | Stage 7 |
| B17 | Minimum worthwhile gain, first-entry accuracy on verb targets | ≥ 5.0 pp | — | Stage 7 |
| B18 | Uncertainty | paired 95% bootstrap by video | — | Stage 7 |

B1–B8 are the Stage 1 gates and pass. B9–B13 cannot be evaluated before the
resolver is integrated (Stage 4). B14–B15 fail on paper already: see §7.3,
which is why full offline enumeration is **not authorized** by Stage 1 and
Stage 5 requires an explicit amendment.

---

## 7. Stage 1 results

### 7.1 Candidate artifact

Built by `scripts/build_spanish_candidates.py` from the TSV plus the reviewed
(`es.json`) and participle (`es.json`) data as separate sources:

| Measure | Value |
|---|---:|
| Mappings retained | 528,116 |
| Surfaces | 491,550 (491,547 TSV surfaces + 3 reviewed/participle-only) |
| Lemmas | 67,738 |
| Sources | tsv, reviewed, participle (each with its own checksum and order) |
| File size | 71.8 MB |
| Build time | 4.3 s |
| Normalized (casefold) collisions | 0 |
| First lookup (per-thread connection open) | 5.3 ms |
| Added per-cue lookup, p50 / p95 | 0.12–0.16 ms / 0.30–0.45 ms |
| Batch lookup, 4,561 surfaces | 6.0 ms (0.02 ms/cue) |
| SQL statements per line | 2 (exact pass + normalized-miss pass) |
| Concurrent lookups, 8 clients | 14,727/s |
| Artifact mutated by lookups | no |

The artifact is **generated, not committed** (gitignored at
`data/spanish-candidates-es.sqlite`); `--verify` rebuilds the content digest
and checks that every source checksum still matches. `spanish_candidates.py`
is not imported by the request path yet: Stage 4 wires it in after Stage 2/3
validated the resolver.

### 7.2 What the TSV and dictionary actually supply

| Question | Answer |
|---|---|
| Surface → lemma(s)? | Yes, 497,560 rows / 491,547 surfaces, stable file order, 5,877 surfaces with more than one lemma. |
| POS? | **No.** The TSV does not say which lemma is a verb or a noun. |
| Tense/mood/number? | **No.** Exposed by the engine, not the data. |
| Host eligibility for clitics? | **No.** A listed lemma is not proof that it can host a clitic chain. |
| Attached surfaces? | **Absent.** `unirte`, `hacerlo`, `suscribiéndote`, `dímelo`, `vámonos` have no row. |
| Dictionary heads for the acceptance cases? | `unir`, `unirse`, `suscribir`, `suscribirse`, `ir`, `venir`, `sacar`, `saca`, `desayunar` present; **`irse`, `venirse` absent** (as the draft reported). |
| Confirmed mappings | `sacas → [saca, sacar]`; `desayunamos → [desayunar]`; `vamos → [ir]`. |

So morphological validation cannot come from the TSV. The host inventory for
the feasibility estimate uses the dictionary's own `part_of_speech='verb'`
heads (7,158 infinitives; 4,740 pronominal heads), and the reviewed/
participle data stays a separate evidence source.

### 7.3 Offline enumeration feasibility

Estimate for infinitive + gerund + affirmative *tú* imperative hosts × 33 legal
non-dialectal clitic chains (11 one-clitic + 22 two-clitic):

| Measure | Value |
|---|---:|
| Hosts × 3 forms × 33 chains | 708,642 rows |
| Distinct concatenated surfaces | 708,428 |
| Already present in the TSV | 5,151 |
| New surfaces without accentual rewrite | 703,277 |
| Forms needing the written accent (gerund/imperative + clitics) | 472,428 |
| Estimated new surfaces (upper, after accent rewrite) | 1,175,705 |
| Current offline table (491,550 rows) | 14.9 MB raw JSON, 1.63 MB gzip, 27.6 MB installed, 56.09 bytes/row |
| Generated rows installed cost | +39.4 MB (low) to +65.9 MB (upper) |
| Growth vs current installed table | **+143% to +239%** |

Excluded from the estimate and named as uncertainty: irregular gerunds and
imperatives (they change some surfaces), dialectal/ethical-dative chains,
vosotros imperatives, and collision collapse where an accented form coincides
with an existing word.

**Decision:** full enumeration exceeds B14–B15 by an order of magnitude. Per
SPEC-141 Stage 5 this is a stop condition, not a reason to trim coverage:
Stage 5 must evaluate a compact representation or a lightweight offline
resolver against the same coverage requirements before publishing anything. No
offline publication is authorized by Stage 1.

### 7.4 Offline download measurements

| Measure | Value |
|---|---:|
| Export rows (`/lemmatization/export?l2=es`) | 491,550 |
| Raw JSON | 14,912,908 bytes |
| Gzip | 1,626,744 bytes (ratio 0.109) |
| Local download time | 3.55 s |
| Installed SQLite (mobile `lemma_es` schema) | 27,570,176 bytes |

---

## 8. Sealing and workflow rules

- Accuracy on the 1,059 held-out targets was sealed through Stage 6 and is
  now reported (provisionally) in §13.
- Tuning uses `fixtures.json` only: the five learner acceptance cases, the five
  `saca`/`sacar` contrasts, the attached positives (including reviewed
  `Concédeles`/`CONCEDELES`), the four false-split controls and the
  invalid/near-miss negatives.
- Rule development must not read `holdout/manifest.json` targets or
  `holdout/labels.json`. The files are committed for reproducibility and audit,
  not as development material; this is an operational control because a single
  public repository cannot technically prevent access.
- Held-out videos are disjoint from the pilot (17 excluded ids) and from the
  workload videos (3 ids). The sampler's exclusion list and quotas are frozen;
  changing them requires a new manifest and a new freeze.
- A rule that is tuned after looking at held-out behaviour must be evaluated on
  a new untouched sample before any generalization claim.

---

## 9. Known gaps

1. **Deployment measurement** — measured locally (4×4 gthread, 0.6 MB
   resolver footprint/worker, 1,983 req/s, p95 8.03 ms, recycle after 4,192
   requests) and replicated on production Linux (3 workers × 4 threads, 734
   req/s, p95 23.2 ms, resolver PSS +1.2 MB/worker, aggregate upper bound
   75.4 MB ≤ 96 MB). B10 batch is marginally above 100 ms on the production
   host (101–116 ms warm); see §14.
2. **Label quality** — third-pass machine-reviewed labels (94.4% two-pass
   agreement, 1,042 confirmed / 17 corrected), not human Spanish-speaker
   review. The owner closed the human-review gate on 2026-12-14 and accepted
   them as final for this evaluation; the provenance caveat remains.
3. **Single machine** — all latency numbers are from one macOS host; the
   production host is not replicated.
4. **Cache behaviour** — the cold HTTP path measures Supabase cache round trips;
   the production cache hit rate is unknown and will change the absolute numbers.
5. **Offline estimate** — host/chain enumeration is a lower-bound structural
   estimate; irregular forms and accent collisions can only increase surfaces.
6. **Scope** — Spanish only. No other language was touched.

---

## 10. Reproduction commands

```bash
cd zerotohero-python-server

# Stage 0
python3.10 eval/spanish/sample_holdout.py build --discover   # one-off freeze
python3.10 eval/spanish/sample_holdout.py verify             # hash/offset check
python3.10 eval/spanish/label_merge.py export --chunks 4     # labelling input
python3.10 eval/spanish/label_merge.py merge --pass-a … --pass-b …
python3.10 eval/spanish/label_merge.py apply --adjudicated …
python3.10 eval/spanish/baseline.py --runs 2

# Stage 1
python3.10 eval/spanish/audit_tsv.py
python3.10 scripts/build_spanish_candidates.py --report eval/spanish/results/candidates-index.json
python3.10 scripts/build_spanish_candidates.py --verify
python3.10 eval/spanish/bench_index.py --runs 3
python3.10 -m pytest test_spanish_candidates.py -q
```

The harness needs the local Flask server running for sampling and baseline
measurement (the developer owns that process; the harness never starts it) and
a built candidate artifact for the Stage 1 benchmark. It never writes to the
candidate artifact or the raw engine output. The HTTP baseline necessarily
exercises the deployed read path, so it populates the per-text lemma cache and
builds the whole-video cache on its cold call, exactly as a client would; those
writes are part of the measurement and are recorded in §5.

---

## 11. Stage 4 measurements (2026-12-14)

Backend `11f3022`; harness script `eval/spanish/bench_read.py`; results file
`eval/spanish/results/read-bench.json`.

| Check | Result |
|---|---|
| Acceptance + contrast fixtures over HTTP (single and batch) | 10/10 match, exact text reconstruction, expected primaries |
| Cached-video vs fresh normalization, workload video 90000007616 | 231/231 cues identical tokens |
| Raw `/lemmatize-video` cache entries containing unified `lemmas` | 0 |
| Warm single-cue p95 | 1.77 ms (baseline 3.50 ms, budget B9 5.0 ms) |
| Batch 300 lines | 81.4–88.1 ms (baseline 64.9–67.6 ms, budget B10 100 ms) |
| Concurrent 8 clients, 3 × 400 requests | 1,178.4 req/s median (runs 1,222.3 / 1,178.4 / 1,157.6; baseline 1,175.7) |
| Uncached single-cue (50 cues from untouched workload videos) | p95 254.04 ms, p50 236.57 ms (baseline cold p95 247.61 ms; budget +10 ms) |
| Cached video, warm cache on both sides | 641.9 / 656.2 ms (baseline 613.2 ms; +4.7–7.0%, budget +10%) |

The 1,226 ms baseline cold video value included building the whole-video cache
once; that build was not repeated for this run (the cache already existed), so
the comparable figure is warm-to-warm. B7 (aggregate memory under gunicorn)
remains unmeasured.

---

## 12. Stage 5 measurements (2026-12-14)

Stage 5 amendment (approved 2026-12-14): full clitic enumeration fails B14/B15,
so no generated rows are exported. The device reuses the existing v5 Spanish
table and decomposes attached forms with the verified Stage 2 rules ported to
TypeScript (`apps/mobile/lib/spanish-enclitics.ts`).

| Check | Result |
|---|---|
| Offline table rows / installed / gzip | 491,550 / 27,570,176 bytes / 1,626,744 bytes — unchanged |
| Download growth | 0% (no new table version; v5 stays current) |
| Parity corpus (server rules vs TypeScript port, real export table) | 2,963 surfaces, 104 probes, 0 mismatches |
| Acceptance forms offline | unirte → unir; hacerlo → hacer; suscribiéndote → suscribir; dímelo → decir; vámonos → ir; concédeles/CONCEDELES → conceder |
| False-split / ineligible-host controls | arte, parte, muerte, clase, bailabate → no analysis |
| Documented online/offline difference | offline has no context and no dictionary-head snapshot: base verb only, no speculative pronominal head; table hits keep reviewed/participle order |
| Mobile tests / workspace typecheck | 8 passed / `npx turbo typecheck` 7 tasks passed |

The corpus is regenerated with `python3.10 eval/spanish/enclitic_parity.py`
(after `scripts/build_spanish_candidates.py --verify`) and replayed by
`apps/mobile/tests/spanish-enclitics.test.ts`.

---

## 13. Stage 7 results (2026-12-14)

Harness `eval/spanish/evaluate_heldout.py`; results
`eval/spanish/results/holdout-eval.json`. The 1,059 labels are machine-reviewed
(two passes + adjudication + third review pass); the human-review gate was
closed by the owner on 2026-12-14, accepting them as final for this
evaluation.

| Arm | First entry | Any entry | Invented targets | False verb | Boundary errors |
|---|---:|---:|---:|---:|---:|
| Baseline spaCy + SPEC-139 | 797/966 (82.5%) | 805 (83.3%) | 133 | 6 | 0 |
| Improved spaCy + resolver | 862/966 (89.2%) | 892 (92.3%) | 35 | 7 | 0 |
| Stanza 1.10.1 + resolver | 885/966 (91.6%) | 908 (94.0%) | 25 | 11 | 2 |

- Applicable: expected primary lemma has a dictionary head (966 of 1,059).
- Baseline → improved: 108 changed primaries; 66 incorrect → correct, 1
  correct → incorrect, 41 still incorrect; benefit 61.1%, harm 0.9%. Paired
  by-video bootstrap first-entry difference +6.2 pp (95% CI 4.6–7.8 pp).
- Improved → Stanza: 156 changed; 45 incorrect → correct, 20 correct →
  incorrect, 71 both correct; benefit 28.9%, harm 12.8%; first-entry
  difference +2.2 pp (95% CI 0.8–3.7 pp), below the 5.0 pp switch margin.
- Enriched attached stratum (133 applicable): first 40 → 106 (improved),
  121 (Stanza); any 40 → 126 → 131. Ordinary verbs 340/357 for all arms.
- Cost (warm, 300-cue workload, latest run): spaCy batch 123 ms / single p50
  0.58 ms; Stanza batch 1,251 ms / single p50 18.1 ms (10.1× batch / 31× single).
- Engine decision: **retain spaCy**. The Stanza gain is below B17, harm is
  higher, false promotions and boundary errors are worse, and cost is an order
  of magnitude higher. No registry change (ADR-0029).
- Open gaps: none blocking; the deployment-shape gunicorn measurement (B7),
  production-host replication, on-device iPad check, extension popup and full
  mobile tokenizer-eval corpus were completed on 2026-12-14 (see §14), and
  the owner closed the human-review gate. Two observations remain recorded
  rather than fixed: B10 warm batch on production is marginally over 100 ms,
  and isolated `unirte` is kept by the PROPN safeguard.

---

## 14. Deployment-shape gunicorn measurement and verification closure (2026-12-14)

Harness `eval/spanish/bench_gunicorn.py`; results
`eval/spanish/results/gunicorn-bench.json`. Temporary gunicorn on `:5011`
with `gunicorn.conf.py` (4 gthread workers × 4 threads,
`preload_app=False`, `max_requests=1000`, jitter 100); the Flask server on
`:5001` was untouched. Warm/memory phases override `--max-requests 1000000`
to avoid recycling mid-measurement; worker recycle runs separately with the
configured `max_requests=1000`.

| Check | Result |
|---|---|
| Warm workers | 4; RSS 581.6–603.5 MB each; aggregate 2,368.0 MB |
| Warm single-cue, 2,000 requests, 8 clients | 1,983.3 req/s; p50 3.48 ms; p95 8.03 ms; 0 errors |
| First request per worker (cold model + resolver) | 560–578 ms |
| Batch, 300 lines | 60.1 / 57.9 ms |
| Cached video (231 lines, warm) | 587.8 ms |
| Worker recycle (`max_requests=1000`) | first replacement after 4,192 requests (12.6 s, 0 errors); new worker's first request 422 ms; aggregate RSS at that sample 1,579.8 MB |
| Fail-open without resolver artifacts | 200 requests, 0 errors (1,683 req/s, p95 8.3 ms) |
| Resolver memory | vmmap physical footprint delta median 0.6 MB/worker (5 runs; RSS delta median 1.7 MB); 71.8 MB candidate index is a read-only mmap shared across workers; aggregate upper bound 74.2 MB ≤ 96 MB (B7 pass) |

`psutil` USS on macOS reports ~72 MB per worker for the resolver because it
counts the mapped index file; vmmap physical footprint is the
shared-memory-aware measure used here. The local macOS gunicorn run sets
`OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES` (measurement env only) to avoid the
macOS fork-child Objective-C abort (`performForkChildInitialize`, seen as
"Python quit unexpectedly"); production runs Linux and the flag changes no
application code.

Other closure checks (2026-12-14):

- **Mobile on-device (iPad 10, iOS 27.2):** with Offline Mode on and the
  Spanish offline dictionary downloaded for the popup, a note-reader cue
  `Puedes unirte a nuestra membresía. Prefiere hacerlo con pistola. También
  vámonos y dímelo.` was tokenized locally; tapping `unirte` showed
  `词元: unir` (Lemma: unir) and tapping `hacerlo` showed `词元: hacer`.
  Offline Mode was restored and the downloaded dictionary and test note were
  removed afterwards.
- **Full mobile tokenizer-eval:** `npm run test:tokenizer-mobile` → 30 files,
  251 tests passed; scorecard 19/19 languages; Spanish 100% Grade A (201
  tokens, lemma coverage 100%, spot checks 2/2, p95 603.3 ms); scorecard at
  `eval/spanish/results/mobile-tokenizer-eval-scorecard.md`.
- **Chrome extension popup:** a temporary local-API build loaded in headless
  Chrome for Testing with page tokenization enabled showed `unirte` →
  `Lemma: unirse, unir` and `desayunamos` → `Lemma: desayunar`. The
  `dictionary/lookup-batch` payloads contained `unir`, `unirse`, `unirte`,
  `desayunar`, `saca`, `sacar`, `sacas` and no invented head (`unirtar`,
  `unirtir`, `desayunamo`). The temporary build was discarded and the
  production bundle restored.
- **Human-review gate:** closed by the owner on 2026-12-14; the provenance
  caveat (machine review) remains.

### Production replication (2026-12-14)

Production (`https://pythonvps.zerotohero.ca`, DreamHost VPS checkout
`/home/dh_rqe96h/zerotohero-python`, commit `f76c4a7`) was verified after
building the two generated artifacts on the host and restarting gunicorn via
`systemctl --user restart gunicorn` (ARCH-029 § 3.5). The live unit runs
**3 gthread workers × 4 threads**, no `max_requests` (no worker recycle) —
different from the `gunicorn.conf.py` 4×4 / `max_requests=1000` shape assumed
in earlier local measurements.

| Production check | Result |
|---|---|
| Live acceptance cases (curl) | `sacas` contrasts correctly ranked; `desayunamos → desayunar VERB`; `unirte a nuestra membresía → unirse, unir` |
| Batch endpoint | matches single-cue output |
| Cached video (`/lemmatize-video-normalized`, 231 lines, warm) | 260 ms |
| Resolver artifacts loaded in all workers | `spanish-candidates-es.sqlite` open in all 3 worker processes; candidate digest `37b3546e…`, heads snapshot 160,412 keys (`5cc3e446…`) |
| Worker memory after warm | RSS 1,062 / 1,193 / 1,234 MB; PSS 864 / 1,000 / 1,034 MB (aggregate PSS 2,898 MB, RSS 3,490 MB); mostly spaCy |
| Resolver added memory (in-process PSS, 5 runs) | **1.2 MB median per worker**; SPEC-139 delta 33 MB; aggregate upper bound 3×1.2 + 71.8 MB shared index = **75.4 MB ≤ 96 MB → B7 pass** |
| Warm single-cue, 600 requests, 8 clients | **734 req/s**, p50 9.4 ms, p95 23.2 ms, 0 errors |
| Warm batch, 300 lines (after cache warm) | 101–116 ms — **marginally above the 100 ms B10 budget** on this host (local 8-CPU measurement was 81–88 ms) |
| First batch (many uncached lines, first run) | 5,022 ms (cold Supabase cache writes) |
| Public HTTPS end-to-end (cached request) | ~136–142 ms including proxy/network |

Observations to carry forward: B10 is marginally exceeded on the production
VPS; the isolated single-word cue `unirte` is tagged PROPN by spaCy and is
preserved by the proper-name safeguard (`unirte` returned unchanged), while
the membership/context cues pass. No code change was made for either in this
verification.

Remaining limitation: only the production host was exercised for this
replication; no other environment (e.g. a staging clone) exists.
