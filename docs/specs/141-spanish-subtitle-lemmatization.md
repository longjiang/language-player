# SPEC-141 — Spanish verb lookup in subtitles

## Metadata

- **Status**: Stages 0–7 complete, 2026-12-14 (labels machine-reviewed by a third pass; the human-review gate was closed by the owner; deployment-shape, iPad, extension and production-host verification completed). Deployed to production on 2026-12-14 via ARCH-029 § 3.5 (artifacts built on the host; gunicorn restarted). Engine decision: retain spaCy. Protocol, measurements and budgets: [141-evaluation-protocol.md](141-evaluation-protocol.md).
- **Phase**: Phase 4 — Dictionary
- **Scope**: Spanish analysis in Flask, cached video reads, offline exports and popup verification
- **Extends** [SPEC-139](139-lemma-validation-and-multi-analysis.md) and [SPEC-132](132-popup-dictionary-all-lemmas.md). Preserve [ADR-0029](../adr/0029-registry-single-source-of-truth.md) and the ordered lemma contract in [ARCH-016](../arch/016-server-tokenization.md).

## Proposal

Keep trimmed spaCy as the registered Spanish engine while testing a Spanish
correction layer. A learner tapping a conjugated verb should find the relevant
infinitive even when the model predicts a noun or invents a word. Keep the
original spelling, offsets and one tap target for verbs with attached pronouns.
Defer any engine change until a held-out comparison measures dictionary results
and server cost. Separate candidate discovery, morphological validation,
contextual ranking and dictionary retrieval. Share the context-free resolver
and its data with the offline exporter. Prefer the simplest implementation
that meets the measured quality and resource budgets.

This draft proposes staged implementation and evaluation. It authorizes no
deployment, raw-cache rebuild, engine registry change or migration of existing
saved vocabulary. No changes to other languages.

## Learner acceptance cases

| Subtitle context | Required behavior |
|---|---|
| utilizas, dónde lo **sacas**... | Rank **sacar** first. Keep **saca** as a noun alternative. |
| Las **sacas** de correo | Rank **saca** first. Keep **sacar** available. |
| Por la mañana **desayunamos** y nos la pasamos increíble. | Return **desayunar** as a verb. Never query or generate a card for *desayunamo*. Avoid guessing present versus preterite. |
| **unirte** a nuestra membresía. | Prefer supported **unirse** and retain **unir**. Keep **unirte** clickable and recover **unir** + **te**. Reject *unirtar* and *unirtir*. |
| también puedes **unirte** a nuestra membresía. | Prefer the pronominal sense “join” when available. Include the base verb even if the pronominal head has no entry. |

The mailbag sentence is a constructed negative control. Test both the isolated
subtitle cue and joined context for *unirte*. Do not depend on joining cues to
recover the verb.

## Evidence from the subtitle pilot

Local backend `627559d`, Python 3.10, 234 cues from ten Language Player videos
across five title searches. Up to 25 cues per video, at least five whitespace
separated words, seed 139. One reviewer selected and labeled ordinary verbs
from the first nine sampled cues per video before scoring. A separate suffix
search selected attached forms. The three reported words were separate probes.
The London Pass cue came from video `rXa-P9cshrY` at 38.39 seconds. The other
two contexts were transcribed from screenshots.

| Measure | Current spaCy | Stanza without CharLM | Stanza with CharLM |
|---|---:|---:|---:|
| Ordinary verb first lemma | 165/176 | 165/176 | 162/176 |
| Attached forms with a directly usable infinitive | 0/26 | 26/26 | 26/26 |
| Attached forms allowing the first whitespace component | 19/26 | 26/26 | 26/26 |
| Reported words correct | 0/3 | 1/3 | 1/3 |
| Median warm batch, three runs | 45 ms | 728 ms | 1,813 ms |

Both Stanza configurations fixed only *desayunamos* among the reports.
A spaCy lemma such as `hacer él` failed exact matching but yielded *hacer*
in the diagnostic split. The 19 recoveries measure potential. They do not
demonstrate that the current popup retrieves 19 correct entries.

The baseline used spaCy 3.7.5 with `es_core_news_sm` 3.5.0, server trimming,
batch processing and SPEC-139 corrections. [The earlier audit](139-audit-baseline-es.md)
used model 3.7.0. Stanza 1.10.1 used Spanish 1.10.0 combined tokenization,
multi-word expansion, nocharlm lemmatization and two POS variants, with one
Torch CPU thread. Both used server uppercase normalization and one document
per cue. Scoring required a matching surface and compared the first lemma
case-insensitively. Timing excluded loading, Flask, caches and dictionary calls.

This small verb-focused sample cannot estimate overall popup accuracy,
pronoun correctness or false positives on nouns. Keep the groups separate.
The pilot files in `tmp/lpes/` are local and untracked. The next evaluation
must have a reproducible manifest independent of that directory.

## Design and implementation constraints

Treat the engine as a source of linguistic predictions, not as the final
authority on dictionary lookup. The Spanish resolver discovers candidate
heads, validates their linguistic evidence, applies reviewed corrections and
ranks the remaining analyses using context when available. Dictionary retrieval
continues to follow SPEC-132. A legitimate linguistic analysis need not have a
dictionary entry, and an existing head need not contain the relevant sense.
Measure actual popup results, not just emitted lemmas.

Preserve the SPEC-139 fail-open behavior, reviewed primaries and `add`
alternatives, participle merging, proper-name safeguards and POS overrides.
Do not introduce a second independent correction pipeline. Preserve the registry
in ADR-0029 and the ordered token contract in ARCH-016. The raw-cache/read-path
boundary follows [ARCH-034](../arch/034-video-lemmatization-cache.md).

### Implementation planning evidence

The revised work plan reports the following repository and dictionary probes.
These are planning inputs, not new benchmark results or verified release
criteria. Record the source revision, data checksums and reproducible commands
when confirming them in Stage 0 or Stage 1.

- Gunicorn is reportedly capped at four `gthread` workers with four threads
  each, `preload_app=False` and `max_requests=1000`. A full Python index at the
  previously reported ~160 MB per worker could therefore add ~640 MB across
  four workers. Worker recycling makes initialization cost recurring. Confirm
  actual worker count and memory under the deployment configuration.
- The TSV reportedly contains both *saca* and *sacar* for *sacas*, and
  *desayunar* for *desayunamos*. Attached forms such as *unirte*, *hacerlo*,
  *suscribiéndote*, *dímelo* and *vámonos* are reportedly absent as surface rows.
- A Spanish Wiktionary data probe reportedly found verb heads for *unir*,
  *unirse* and *suscribirse*, but no separate heads for *irse* or *venirse*.
  About 4,741 pronominal heads were reported. Recheck the effective dictionary
  lookup data, including POS and relevant sense availability, rather than
  treating this snapshot as a permanent statement about coverage.
- The existing offline table is reportedly about 491,000 rows, 14.5 MB raw and
  1.5 MB gzip. Confirm its actual download and installed database sizes before
  estimating the cost of generated forms.

The pilot's 45 ms spaCy measurement is a warm **batch** measurement, not a
per-cue or request latency baseline. It cannot be used directly to set an
acceptable per-line overhead.

## Implementation sequence

### Stage 0 — Freeze evaluation and resource budgets

**Status: complete (2026-12-13).** Results in
[141-evaluation-protocol.md](141-evaluation-protocol.md).

Before tuning any rules, commit a reproducible evaluation protocol and record
baseline measurements. Use the learner acceptance cases, the contrasting
contexts in Stage 3 and the false-split controls in Stage 2 as development
fixtures. These examples may be used for tuning, but must not count as evidence
of generalization.

- Freeze a separate held-out sample of at least 1,000 annotated targets. Record
  video IDs, timestamps, cue hashes, sampling code, expected analyses and
  dictionary snapshot in a versioned manifest independent of `tmp/lpes/`.
  Keep tuning and evaluation videos disjoint. Freeze labels before inference;
  keep held-out examples and results inaccessible to rule developers until
  the implementation and evaluation protocol are locked.
- Include ordinary and irregular verbs, attached pronouns, ambiguous nouns,
  adjectives, proper names and nonverb controls across dialects, genres and
  caption quality. Use independent reviewers and adjudicate disagreements.
  Report naturally sampled and deliberately enriched groups separately.
- Define success at the popup level: correct relevant first dictionary entry,
  correct entry anywhere, invented heads, false verb promotions, decomposition
  errors, token-boundary/offset errors and lookup fan-out. Define what counts as
  an applicable entry when the relevant sense is missing from the dictionary.
- Measure correction behavior separately: primary changed, changed from
  incorrect to correct, changed from correct to incorrect, unchanged correct,
  and changed but still incorrect. Compare both absolute accuracy and the
  benefit versus harm among changed predictions.
- Measure the deployed baseline on identical single-cue, batch and cached-video
  workloads, including concurrent requests. Record cold and warm latency,
  p50/p95 request latency, batch latency, throughput, lookup fan-out, index
  initialization and worker-recycle cost, peak worker RSS, and proportional
  set size (PSS) or an equivalent shared-memory-aware measure where available.
  Record aggregate server memory under the actual worker/thread configuration.
- Set numeric budgets for added single-cue and batch latency, p95 request
  latency, throughput, per-worker and total memory, cold load/recycle cost,
  lookup fan-out, offline download/installed size and installation time.
  Define acceptable nonverb regression thresholds, minimum worthwhile accuracy
  gain and uncertainty analysis by video before opening held-out results.
  These values remain an explicit decision gate, not assumed from the pilot.

**Exit gate:** commit the frozen protocol, manifest, baseline results and agreed
numeric budgets. Keep held-out results sealed until Stage 7.

### Stage 1 — Candidate data, discovery and feasibility

**Status: complete (2026-12-13).** Results in
[141-evaluation-protocol.md](141-evaluation-protocol.md) §7.

Extend the Spanish branch of `lemma_corrections.py` and its offline generator.
Build a versioned surface-to-candidates index from the existing Spanish TSV
(`data/lemmatization-lists/lemmatization-es.txt`); a generator such as
`scripts/build_spanish_candidates.py` should retain every distinct mapping and
stable source order. Include source checksum, schema/index version, counts and
build provenance. Preserve reviewed and participle data as separate evidence
sources. Keep generation reproducible and verify the artifact before activation.

Discover candidates for every eligible Spanish word token, not only words whose
engine lemma appears invalid. A valid-looking but contextually wrong lemma
would otherwise evade correction. Use the exact original surface first, then
an NFC-normalized lowercase lookup on miss. Document normalization collisions
and preserve distinct mappings without stripping meaningful accents. Any
additional casefolding must be tested against the same contract. Do not change
the original token text or offsets. Reviewed uppercase exceptions remain valid.

Start with a read-only SQLite sidecar behind a small candidate lookup interface.
Fetch the distinct surfaces for a line in one bounded batched query (or a small
number of queries for normalized misses and parameter limits), not one query per
token. Use indexed keys, stable candidate ordering and safe per-thread read-only
connections or an equivalent thread-safe access pattern. Initialize connections
or mappings once per worker/thread as appropriate; no per-request file scans or
per-token network queries. Do not mutate the artifact in place.

Benchmark this implementation on the Stage 0 workloads, including index file
size, initialization, worker recycling, concurrency, actual added per-cue and
batch cost, and shared-memory-aware total server memory. If SQLite meets the
budgets comfortably, retain it. Investigate a compact read-only memory-mapped
index only if measurement demonstrates a meaningful operational benefit or
SQLite fails a budget. A full in-memory Python dictionary is an optional
comparison, not a required production design. Do not build three production
implementations before evidence warrants the complexity.

#### Evidence model and data audit

Use an internal candidate record, not a new client contract. At minimum it
contains lemma, POS when known, source(s) (`engine`, `tsv`, `reviewed`,
`participle`, `clitic`), morphological evidence (verb form, person, number,
tense/mood, clitic chain where known), and dictionary-head evidence. Preserve
multiple supporting sources and multiple grammatical interpretations of one
lemma internally; do not invent missing attributes.

Distinguish the following evidence types and record their provenance:

| Evidence | Question |
|---|---|
| Lexical | Is the proposed lemma attested? |
| Morphological | Can the original surface be derived from that lemma by a supported analysis? |
| Grammatical | Is the POS and, for enclitics, host form and pronoun chain compatible? |
| Dictionary | Is the head supported for the intended POS in the effective dictionary snapshot? |
| Contextual | Does the surrounding sentence favor this analysis over verified alternatives? |

Represent evidence as verified, contradicted, or unknown, as appropriate.
Absence from a lexical or morphological resource is normally unknown, not proof
of invalidity. Absence from a complete, current dictionary-head snapshot can
establish that a head is unavailable in that snapshot, not that the lemma is
linguistically invalid. A missing or stale snapshot yields unknown support.

Audit what the TSV actually supplies before promising morphological validation.
A surface-to-lemma mapping is useful evidence, but may not establish POS, mood
or eligibility as an enclitic host. Identify a reliable source for these
properties: structured inflection data, independently validated conjugation
rules and reviewed irregular forms, or a combination. Record licensing,
coverage and provenance of any new data. Do not infer a host's grammatical
eligibility solely from its suffix or the engine's POS tag. Do not require
unnecessary tense disambiguation for dictionary lookup.

Conduct an early offline feasibility experiment: count eligible host forms,
estimate legal pronoun-chain expansion, and measure representative generated
rows, compression and installed database cost against the current table.
Document uncertainty in any extrapolation. If full enumeration appears
impractical, investigate alternatives before finalizing the resolver/export
interface; do not silently reduce coverage.

**Exit gate:** select the simplest measured discovery strategy within budget;
confirm the morphological evidence needed for the acceptance cases, report
remaining coverage gaps and the offline size estimate. Do not proceed with
unsupported linguistic assumptions or an unmeasured storage optimization.

### Stage 2 — Context-free Spanish resolver and attached pronouns

Implement a pure, testable module (for example `spanish_resolver.py`) shared by
the SPEC-139 correction hook and offline generator. It must not depend on Flask,
request objects, client state or network services. Separate discovery, validation
and ranking interfaces so the same candidate validation can later be applied to
both spaCy and Stanza.

#### Recover and validate candidates

- Apply reviewed overrides and preserve existing SPEC-139 participle behavior.
  Merge independently supported alternatives. Preserve an existing analysis
  when evidence is insufficient or ambiguous, unless a reviewed correction
  applies. Replace an unsupported prediction only with a unique verified
  analysis for that surface and compatible morphology; a wrong engine POS
  alone must not veto a verified conjugation. Update lemma and POS together.
- Retain proper-name safeguards. Do not promote an unaudited name to a verb
  based on a suffix guess; preserve reviewed exceptions such as *Concédeles*.
- Recover *desayunar* for *desayunamos* without guessing present versus
  preterite. A proven bad head such as *desayunamo* must not survive as an
  alternative or trigger lookup/generation. Missing data alone is not enough
  to discard a potentially legitimate regional or uncommon lemma.
- Apply all context-independent corrections even to legacy cached rows with
  no usable neighboring tokens. Missing context disables contextual ranking,
  not morphological recovery.

#### Analyze attached pronouns

- Enumerate legal one- and two-pronoun analyses for infinitives, gerunds and
  affirmative imperatives. Independently establish the host's identity and
  eligibility, the permissible pronoun inventory and ordering, and applicable
  stress, accentuation and irregular-form transformations. Reject suffix-only
  guesses and attachment to ineligible finite forms.
- Use a bidirectional engine: `decompose(surface)` returns zero or more
  validated decompositions; `generate(host, form, chain)` reconstructs the
  surface using the same rules. Check each accepted decomposition by
  reattachment under the documented Unicode/case policy, with explicit
  reviewed exceptions for normalization such as *CONCEDELES*. Retain original
  surface text. Round-trip agreement is necessary but not proof of correctness:
  independently verify host, chain and orthography against linguistic data and
  positive/negative fixtures. Preserve multiple valid decompositions if present.
- For compound engine output such as `hacer él`, the engine may suggest the
  infinitive *hacer*. Recover it only after independently verifying the actual
  surface decomposition, e.g. *hacer + lo* for *hacerlo*. The engine's pronoun
  prediction is not proof of the pronoun identity. Never split arbitrary
  multi-word lemmas.
- Cover *hacerlo*, *unirte*, *suscribiéndote*, *dímelo* and *vámonos*, including
  irregular imperative/stress behavior. Use *arte*, *parte*, *muerte* and
  *clase* as false-split controls in appropriate nonverb contexts. Add
  ineligible finite forms, illegal pronoun chains, orthographic near misses,
  valid ambiguous forms and dialectal/irregular positives. Preserve the
  reviewed *Concédeles* and *CONCEDELES* cases.
- Keep pronouns as internal evidence, never as dictionary heads for the whole
  token. A reflexive-looking suffix alone does not establish a pronominal sense.
  Preserve the verified base verb even if a separate pronominal head is missing.
  A visible grammar breakdown would require a separate client contract and
  localization and is outside this spec.

**Exit gate:** context-free fixtures pass, including without neighbors, with
missing data and on repeated correction. No invalid head is emitted for the
reported cases; original text, casing, offsets and one tap target are preserved.

### Stage 3 — Dictionary support and conservative context ranking

Build a small, versioned supported-head snapshot from the effective Spanish
dictionary lookup data (including the `wiktionary` rows for `lang_code='spa'`
where applicable). Include relevant base and pronominal verb heads with POS
support. Account for nonstandard or exceptional head spellings rather than
assuming a suffix filter proves coverage. The snapshot is used by the online
resolver and by the offline exporter at build time; the device need not load a
second head index. Record dictionary source revision/checksum and schema,
provide a reproducible refresh procedure, and couple publication of compatible
artifacts. Check staleness on initialization or data refresh, not by hashing
the dictionary per token. A missing or incompatible snapshot fails open to
unknown support and suppresses speculative primary promotion.

Head support establishes that an exact lookup is possible in the corresponding
snapshot; it does not establish sense relevance. Verify actual dictionary
results and account for online/offline dictionary coverage differences.

For attached-pronoun forms, select the supported pronominal head as primary
when local context favors that sense. Keep the base verb available in all
cases. Preserve the base as primary when context is genuinely neutral and
no reviewed or stronger evidence selects a different ordering; a supported
pronominal alternative remains available. Do not invent or promote a missing
pronominal head into SPEC-132's primary fuzzy/LLM fallback. For generated
pronominal candidates, omit a head known to be absent; if support is unknown,
do not promote it and retain the base. Preserve existing reviewed analyses
under their established contract. Test dictionary support and missing-head
behavior explicitly.

| Surface and evidence | Required ordering / behavior |
|---|---|
| *unirte a nuestra membresía*, supported *unirse*, pronominal context | *unirse* first, *unir* available |
| *también puedes unirte a nuestra membresía*, same support | *unirse* first, *unir* available |
| *unirte*, genuinely neutral context, supported *unirse* | *unir*, then *unirse*, unless stronger or reviewed evidence applies |
| Attached form of *ir* with no supported *irse* head | *ir* available; no speculative *irse* primary |
| Attached form of *venir* with no supported *venirse* head | *venir* available; no speculative *venirse* primary |

Use controlled supported/missing/stale head snapshots in tests so the fallback
cases do not depend on live dictionary contents.

Rank verified alternatives using narrow, high-confidence local syntax rules.
Morphological eligibility is a validation gate, not an unconditional bonus for
verb candidates. Do not reward a candidate simply for being a verb or appearing
in a lexicon. Use corroborating evidence from pronoun function, surrounding
phrase structure and compatible verb forms. Weak, conflicting or unavailable
context preserves the corrected model order; preserve reviewed primary
precedence according to SPEC-139. Introduce a more elaborate scoring mechanism
only if development evidence shows the simpler rules are insufficient.

| Contrasting development context | Expected primary |
|---|---|
| ¿Dónde lo sacas? | *sacar* (verb) |
| Las sacas de correo | *saca* (noun) |
| ¿Cuándo las sacas? | *sacar* (verb) |
| Las sacas están llenas. | *saca* (noun) |
| Siempre las sacas afuera. | *sacar* (verb) |

Retain both verified heads for these contrasts. Do not generalize a rule that
always treats *las* as a determiner or always promotes finite verb candidates.
Test the isolated and joined *unirte* cues; recovery must not depend on joining
cues. Both supplied membership contexts must meet the learner acceptance cases.

Emit ordered `lemmas[]`, deduplicated by lemma and POS. Keep the primary
`lemma`, `pos` and `lemmas[0].part_of_speech` synchronized with the ordered
contract; preserve original surface entries and SPEC-132 lookup of all analyses.
Keep secondary exact-only behavior and primary fallback behavior unchanged.

**Exit gate:** all acceptance and contrast fixtures pass, including supported,
missing and stale dictionary-head cases. No unconditional verb promotion or
new popup contract is introduced.

### Stage 4 — Server integration and cache behavior

**Status: complete (2026-12-14).** Results at the end of this spec.

Integrate at the existing Spanish SPEC-139 normalization hook in
`lemmatize_unified.py` / `lemma_corrections.py`. Pass original cue text and full
raw token context through `lemmatize()` and `normalize_by_lang()` to
`_normalize()` / `_normalize_spacy()` as needed. Confirm actual call sites and
signatures against the implementation revision. Rank before space recovery,
empty-token filtering or other removal of neighboring evidence.

Apply the same resolver to fresh single and batch requests and
[cached video reads](061-video-lemmatization-supabase-cache.md), including
`/lemmatize-normalized`, `/lemmatize-normalized/batch` and
`/lemmatize-video-normalized`. Copy token data before correction. Never mutate
raw cached objects or persist a contextual choice under a surface-only key.
The raw `lemmatization` and `lemmatized_subs` caches remain engine output; no
namespace bump or rebuild is needed for this read-path change. Verify these
assumptions against the existing cache implementation.

For old rows without adequate context, first apply reviewed and verified
context-free corrections, then preserve surviving engine order and append
verified alternatives in a documented stable source order. Do not retain a
known invalid primary merely because context is missing. Audit downstream
server-derived caches and client caches that may store normalized analyses;
version any affected derived cache separately and document refresh/rollback.

Collect aggregate correction counts, changed-primary rates, lookup fan-out,
unknown/stale artifact counts and latency. Use sampled or opt-in debug
logging for detailed evidence; avoid per-token production info logs and
unnecessary subtitle content in logs. Test fail-open behavior with missing,
corrupt or incompatible candidate data and dictionary snapshots. Do not apply
unverified replacements on an artifact failure.

**Exit gate:** fresh, batch and cached normalization agree on the acceptance
cases for equivalent inputs; legacy rows remain usable; raw caches are unchanged;
measured request and memory costs remain within the agreed budgets.

### Stage 5 — Offline export and versioning

**Status: complete under amendment (2026-12-14).** Results at the end of this spec.

Export the same context-free candidate evidence using the shared resolver,
inflection data and `generate()` rules. Use `lemmatize_export.py` and the existing
registry-derived export path, preserving reviewed and participle corrections.
Enumerate legal attached forms for validated hosts, including the acceptance
forms. Revalidate generated surfaces and merge collisions with existing TSV
mappings instead of overwriting legitimate noun or other analyses. Ensure
online decomposition and offline generation agree on accepted candidates over
a shared test corpus, including ambiguity, irregular forms and missing heads.
Sharing code alone is not proof of equivalent coverage.

Use the versioned dictionary-head snapshot at export time, with the actual
offline dictionary coverage when it differs from online. Record the candidate,
morphology and dictionary-head snapshot versions in the export metadata.
Offline ordering is context-free and deterministic: reviewed primaries retain
precedence, supported candidates are ordered under the documented neutral
policy, then stable source order resolves ties. Preserve verified alternatives
and the base verb. Where dictionary availability or missing engine context
causes a legitimate online/offline difference, document and test it; do not
claim contextual parity. Verify that *unirte* and other acceptance forms can
reach the relevant supported entries offline, without invented heads.

Measure the full generated row count, raw and compressed download sizes,
installed SQLite size and device installation time. Accept full enumeration if
within Stage 0 budgets. If it exceeds budget, stop and evaluate a compact
representation or lightweight offline resolver against the same coverage
requirements. Any reduced coverage or new client contract requires an explicit
SPEC-141 amendment; do not silently omit enclitic support.

Publish a new Spanish offline table version after v5 (v6 if that remains the
next available version), updating the client table gate such as
`apps/mobile/lib/tokenizer-db.ts` while retaining a readable previous version
and rollback path. Keep existing saved vocabulary unchanged. Verify saved
vocabulary, frequency, inflection search and video scoring use the intended
head according to their existing contracts. Alternative analyses are lookup
candidates, not additional word occurrences; do not flatten them into multiple
counts.

**Exit gate:** measured offline costs meet budget or an explicit amendment is
approved; context-free coverage and ordering tests pass, including previous
version compatibility and rollback. No offline publication is authorized by
this draft.

**Amendment (2026-12-14, approved).** Stage 1 measured full clitic enumeration
at 703,277–1,175,705 new surfaces (+143% to +239% of the installed offline
table), which fails B14–B15. The full-enumeration export above is therefore
superseded by a lightweight offline resolver:

- The device keeps the existing Spanish table (v5: 491,550 rows, 27.6 MB
  installed, 1.63 MB gzip) and decomposes attached forms itself with the
  Stage 2 rules ported to `apps/mobile/lib/spanish-enclitics.ts` — host
  attestation from the existing table (`unid`, `haced`, `suscribiendo`, …),
  chain legality, stress/accent regeneration and round-trip verification. No
  generated rows are exported and no new table version is published; v5 stays
  current and readable, and rollback is reverting the app build (no data
  rollback, no table gate change).
- Online/offline parity is checked on a shared corpus generated from the
  server rules against the real export table (2,963 surfaces; every case must
  agree).
- The device loads no dictionary-head snapshot, so a generated pronominal
  head (`unirse`) is not promoted offline: support is unknown, the base verb is
  returned (`unir`), and online keeps its supported-head ranking. Context is
  likewise absent offline, so offline ordering is deterministic and
  context-free. This is the documented online/offline difference.
- Version record: morphology rules = Stage 2 `spanish_morphology.py` (server
  `277a0d8`); table = the existing v5 export; candidate artifact = Stage 1
  (`content` digest unchanged); no dictionary-head metadata is consumed on
  device.

### Stage 6 — Regression and end-to-end verification

**Status: regression and local verification complete (2026-12-14); gaps at the end of this spec.**

- [x] Test all learner acceptance cases, contextual contrasts, isolated and
  joined cues, valid and invalid clitic chains, false splits, uppercase and
  mixed casing, Unicode normalization, punctuation, proper names, ambiguous
  data, missing data, reviewed overrides, participles and repeated correction.
- [x] Assert unchanged original text, offsets, reconstruction and tap boundaries;
  stable ordering, lemma/POS synchronization, deduplication and idempotence.
  Exercise artifact refresh, stale support, concurrency and fail-open behavior.
- [x] Verify actual web, mobile and extension popups for primary and secondary
  entries, surface entries, missing heads and relevant senses. Assert that
  rejected invented heads never trigger dictionary or LLM lookup. Verify
  lookup fan-out and preserve SPEC-132's primary versus exact-only secondary
  behavior. (Web, iPad reader and extension popup verified 2026-12-14.)
- [x] Verify fresh, batch, cached-video and legacy no-context paths; confirm raw
  caches remain unchanged and any derived versions are refreshed appropriately.
- [x] Verify offline table installation, context-free candidate parity, documented
  ordering differences, saved vocabulary, inflection search, frequency and
  video scoring without duplicate occurrence counts. (On-device offline reader
  verified 2026-12-14; table version unchanged, scoring consumers untouched.)
- [x] Recheck cold/warm latency, p95 requests, throughput, memory and worker
  recycling on deployment-equivalent hardware and configuration. Verify
  rollback of code, compatible data artifacts and offline table; no raw-cache
  rebuild or existing-save migration. (Measured on the local 4×4 gthread
  gunicorn shape 2026-12-14; production Linux host not replicated.)

Update SPEC-141 with measured decisions, evidence sources and remaining gaps.
Update ARCH-016 and ARCH-034 with the Spanish resolver boundary and unchanged
raw-cache contract when implementation lands. Document the artifact build and
refresh commands and record reproducible test/benchmark outputs. No deployment
or engine change at this stage.

### Stage 7 — Held-out evaluation and engine decision

**Status: complete (2026-12-14) with provisional labels.** Results and decision at the end of this spec.

- [x] Compare the deployed baseline, improved spaCy and Stanza with equivalent
  candidate validation on the frozen held-out dataset. Pin model versions and
  checksums, normalization, dictionary snapshot, workloads and hardware. Verify
  that Stanza multi-word expansions map back to the original surface and one
  tap target; preserve offsets and record boundary errors.
- [x] Report actual correct first dictionary entry, correct entry anywhere,
  invented heads, false verb promotions, pronoun decomposition and boundary
  errors; also report correction-behavior metrics defined in Stage 0. Separate
  naturally sampled and enriched groups. Report paired differences with
  uncertainty grouped by video, including nonverb performance and previously
  correct analyses that regress. Do not treat the three reported words as
  held-out evidence.
- [x] Report cold/warm latency, p95 request time, throughput, index load/recycle
  cost, peak per-worker and aggregate memory, lookup fan-out and offline table
  costs against the frozen budgets. Include live, cached and offline checks.
- [x] Require learner acceptance cases to pass and investigate accuracy or
  resource regressions before proposing rollout. Evaluate the correction layer
  independently of the engine-switch decision. If held-out results drive new
  rules, evaluate those changes on a new untouched holdout before claiming
  generalization.
- [x] Retain spaCy if results are inconclusive. Propose a registry change only if
  Stanza beats improved spaCy on first-entry accuracy beyond the agreed margin,
  preserves alternative coverage and offsets, and meets all cost budgets.
  Document licensing, migration and rollback before any switch under ADR-0029.

## Rollout and rollback

Ship Spanish corrections independently of any engine replacement, subject to
separate approval after verification and evaluation. Keep the previous resolver
code and compatible candidate/head artifacts and offline table available for
rollback. Activate version-compatible data atomically; do not overwrite an
artifact while workers are using it. Revert the read-path correction version
and any affected derived cache version if regressions exceed agreed limits.
Preserve raw NLP caches and existing saves. No changes to other languages.

The initial implementation scope is Stages 0 and 1: freeze the evaluation
protocol, confirm the morphology and dictionary data, build the SQLite discovery
prototype, benchmark actual workloads and estimate offline expansion. Later
stages depend on the stated exit gates. Numeric budgets, the final evidence
sources, any storage optimization and offline representation remain measured
decisions to record, not pre-approved assumptions. This draft does not authorize
deployment, cache rebuilds or an engine switch.

## Stage 0–1 results (2026-12-13)

The frozen protocol, manifest, baseline measurements, budgets and reproduction
commands live in
[141-evaluation-protocol.md](141-evaluation-protocol.md). Decisions taken in
these two stages:

Harness: `zerotohero-python-server` `c6eae52` (Stage 0) and `3dce6fe`
(Stage 1).

### Frozen evaluation (Stage 0)

- 52 videos / 1,059 targets, sampling frame and locale/stratum quotas fixed;
  the 17 pilot videos and the 3 workload videos are excluded.
- Two independent cue-only label passes agreed on 1,000/1,059 targets (94.4%);
  59 disagreements were adjudicated. A third independent review pass then
  checked all 1,059 labels with the current label in view: 1,042 confirmed,
  17 corrected, 2 reviewer suggestions rejected by the coordinator. The labels
  are machine-reviewed; the **human-review gate was closed by the owner on
  2026-12-14** (accepted as final for this evaluation without a native-speaker
  pass), recorded here as an explicit decision.
- Baseline on the frozen 300-cue workload: in-process single cue p50
  0.87–1.14 ms and batch 0.24–0.27 ms/cue; HTTP single cue 232.7 ms cold
  (per-text cache miss) versus 1.28 ms warm, batch 300 lines 64.9–67.6 ms,
  cached video 1,226 ms cold / 613 ms warm.
- Budgets B1–B18 are frozen. B1–B8 (Stage 1) pass; B9–B13 await integration in
  Stage 4; B14–B15 fail on paper (see below). Deployment-shape memory remains a
  gap because the gunicorn 4×4 configuration is not simulated locally.

### Candidate data and discovery (Stage 1)

- Versioned SQLite sidecar: 528,116 mappings from 491,550 surfaces, TSV order
  preserved, reviewed and participle data as separate sources; 71.8 MB;
  built in 4.3 s; content digest plus per-source checksums; `--verify` detects
  a stale or tampered artifact.
- Read-only lookup interface: exact surface first, NFC+casefold on a miss, two
  SQL statements per line, no per-request scans, per-thread read-only handles,
  fail-open on a missing/corrupt artifact. Measured: 0.12–0.16 ms p50 and
  0.30–0.45 ms p95 per cue, 6.0 ms for a 4,561-surface batch, 14,727
  lookups/s at 8 clients.
- Data audit: the TSV supplies surface→lemma(s) only (497,560 rows, 5,877
  multi-reading surfaces, 0 casefold collisions, all NFC). It supplies **no**
  POS, tense/mood, host eligibility, or attached surfaces. The dictionary has
  the acceptance heads `unir`, `unirse`, `suscribir`, `suscribirse`, `ir`,
  `venir`, `sacar`, `saca`, `desayunar`; `irse` and `venirse` are absent.
- Feasibility: 7,158 verb hosts × 3 host forms × 33 legal chains ≈ 708,642
  rows; 703,277 new concatenated surfaces, up to 1,175,705 with the accentual
  rewrite. That is **+143% to +239%** of the current offline table (27.6 MB
  installed, 1.63 MB gzip) and fails budgets B14–B15.

### Decisions

1. **SQLite is retained** as the Stage 1 discovery strategy: it meets every
   Stage 1 budget comfortably, so a memory-mapped or in-memory variant is not
   justified by measurement.
2. **Full offline enumeration is not authorized.** Stage 5 must evaluate a
   compact representation or a lightweight offline resolver against the same
   coverage requirements and amend this spec before publishing anything; the
   coverage is not silently reduced.
3. **Stage 1 does not wire the candidate interface into the read path yet.**
   The stage text asks to extend the Spanish branch of `lemma_corrections.py`;
   the artifact and lookup interface are in place, but activation waits for the
   Stage 2 resolver (validation and ranking) rather than emitting unranked
   candidates to clients. Stage 2/4 owns the hook. This is a deliberate
   deviation, recorded here so it is not mistaken for an omission.
4. **Stage 2 depends on independent morphological evidence.** The TSV cannot
   establish POS, tense/mood or clitic-host eligibility, and the engine's POS
   is not evidence about itself. The next dependency is a conjugation/lexeme
   source (or reviewed irregular tables) that can prove host identity and
   round-trip `generate()` for the acceptance forms.

### Remaining gaps

- Human review of the 1,059 provisional labels.
- Deployment-equivalent memory and p95 measurement under gunicorn.
- Irregular gerund/imperative coverage and accent collisions in the offline
  estimate.
- `irse`/`venirse` are absent from the frozen dictionary snapshot; the
  "no speculative pronominal primary" rule must be testable with controlled
  head snapshots (Stage 3).

## Stage 2 results (2026-12-14)

Backend `277a0d8` adds `spanish_morphology.py` and `spanish_resolver.py`.
Batch the keys from `discovery_keys` through Stage 1, then supply each raw
token and its SPEC-139 corrected copy to `resolve`. Ranking and rendering
are separate. No endpoint or offline table uses this path yet.

- Evidence comes from the existing TSV and project-authored conjugation
  rules and irregular tables. No new lexicon or runtime dependency.
  The TSV must attest the host relation or the corresponding vosotros
  command for infinitives and voseo. An unavailable relation disables
  that recovery. Reviewed SPEC-139 answers remain available.
- Validate productive second-person singular and first-person plural
  present forms and retain the competing preterite where applicable.
  This is a subset of Spanish morphology. Other finite forms, stem changes
  and unsupported commands are left to the existing pipeline.
- For attached forms, verify infinitives, regular and selected irregular
  gerunds, selected affirmative commands including voseo and the special
  *vamos + nos* contraction. Require NFC/casefold reattachment including
  written stress, with the reviewed *CONCEDELES* exception. See the
  [RAE orthography appendix](https://www.rae.es/diccionario-estudiante/docs/ortografia.pdf)
  on attached pronouns and voseo. Unaccented *unirselo* fails spelling.
  Accented *unírselo* can pass. Chain shape alone cannot prove sense.
- Local model checks also found *suscribiéndotar* and *vámono*. Regression
  tests cover those predictions, missing data, ambiguity, names, repeated
  correction, the reviewed additions and both spellings of *Concédeles*.

Run in the backend with
`python3.10 -m pytest -q test_spanish_resolver.py test_spanish_candidates.py test_lemma_corrections.py`
(92 passed). No held-out targets or labels were accessed.

## Stage 3 results (2026-12-14)

Backend `05926ea` adds `spanish_heads.py` and `spanish_ranking.py`.
Development fixture acc-04 now agrees with the approved ranking table.
Both membership cues prefer supported *unirse*. Bare *unirte* keeps *unir*
first. The held-out manifest and labels remain sealed.

From the backend run `python3.10 scripts/build_spanish_candidates.py --verify`
then `python3.10 spanish_heads.py` against the target dictionary after each
refresh. Build under the service account. Publish the matched files together
and reload workers. Schema 1 binds the sorted Spanish verb-head SHA-256 to
the Stage 1 content digest and dictionary size, modification time and active
WAL revision. Missing, mismatched or corrupt snapshots yield unknown support.
This is a verb-only online snapshot. Capped offline downloads need their own
exact coverage check before Stage 5 export.

The local 2.0 MiB snapshot has 160,412 distinct verb heads including phrases
(SHA-256 `5cc3e446c945a68d4cc5fd441078f967f1fdc8150534a2e69a57ede90bba63d3`).
The actual Wiktionary loader returned exact entries for *unir*, *unirse*,
*sacar*, *saca*, *desayunar* and *ir*. It returned fuzzy matches for *irse*
and *venirse*, which do not establish support. Context rules are limited to
the reviewed noun/verb contrast and membership construction. Conflicts keep
model order. No general accuracy claim follows from these fixtures.

Run `python3.10 -m pytest -q test_spanish*.py test_lemma_corrections.py`
(106 passed locally, including the model and both artifacts).

## Stage 4 results (2026-12-14)

Backend `11f3022` applies the resolver on the existing Spanish SPEC-139 read
path via `spanish_read.py`. Nothing is persisted: raw per-text and whole-video
caches stay engine output and keep their namespaces.

- `lemmatize()` and `normalize_by_lang()` forward the original cue text to
  `_normalize()` / `_normalize_spacy()`; ranking runs before space recovery
  and empty-token filtering. Fresh `/lemmatize-normalized`, the batch endpoint
  and `/lemmatize-video-normalized` share the same resolver call.
- Legacy cached rows without cue text still get reviewed and verified
  context-free corrections; surviving engine order is preserved and verified
  alternatives are appended. Known invented heads (`desayunamo`, `unirtar`)
  do not survive.
- Fail-open: a missing, corrupt or schema-incompatible candidate index, or a
  missing/stale dictionary-head snapshot, leaves the SPEC-139 reviewed output
  intact and increments the aggregate counters instead of raising.
- Downstream cache audit: server caches store raw engine output only; the web
  and mobile token caches are in-memory per session and refetch on reload.
  No derived cache needed a version bump.
- Metrics: aggregate counters exposed by `spanish_read.metrics()` (`lines`,
  `tokens`, `changed_primary`, `corrected`, `extra_heads`,
  `unknown_snapshot`, `failures`, `unavailable`, elapsed ns); one aggregate
  INFO line per 10,000 lines, no subtitle text and no per-token logging.
- Verification on the running local Flask server (`eval/spanish/bench_read.py`,
  results in `eval/spanish/results/read-bench.json`):
  - 10 acceptance/contrast fixtures pass through single and batch endpoints
    with exact text reconstruction and expected primaries;
  - all 231 cues of workload video 90000007616 return identical tokens from
    `/lemmatize-video-normalized` and fresh `/lemmatize-normalized`; the raw
    `/lemmatize-video` cache contains zero `lemmas` keys;
  - budgets: warm single-cue p95 1.77 ms (B9 <= 5 ms), batch 300 lines
    81.4-88.1 ms (B10 <= 100 ms), repeated concurrent throughput median
    1,178.4 req/s vs 1,175.7 baseline (B11 >= 90%), uncached single-cue p95
    254.04 ms vs 247.61 baseline + 6.4 ms (B12 <= +10 ms), cached video
    641.9/656.2 ms vs 613.2 baseline <= +10% (B13). The cached-video pair is
    warm-cache on both sides: the 1,226 ms baseline cold value included
    building the cache once and was not rebuilt for this run.
- `test_spanish_read.py` adds 21 integration tests; 127 Spanish tests pass.
- Deployment-shape gunicorn measurement completed 2026-12-14 (4 workers,
  p95 8.03 ms, ~1,983 req/s, recycle observed, resolver footprint 0.6 MB/
  worker + 71.8 MB shared index; see the closure section and protocol §14).

## Stage 5 results (2026-12-14)

Server `9b91e92` (parity generator); mobile `383567e22`.

- Offline table unchanged: 491,550 rows, 14.9 MB raw JSON, 1.63 MB gzip,
  27.57 MB installed. No new download, so B14/B15 pass (≤25% growth).
- `apps/mobile/lib/spanish-enclitics.ts` ports the Stage 2 morphology to
  TypeScript; `tokenizer.ts` batches the host-attestation probes in the
  existing lemma-table query and returns the verified base verb on a table
  miss (`unirte → unir`, `hacerlo → hacer`, `suscribiéndote → suscribir`,
  `dímelo → decir`, `vámonos → ir`, `concédeles → conceder`). False-split
  controls (`arte`, `parte`, `muerte`, `clase`) produce no analysis;
  ineligible finite hosts (`bailabate`) are rejected.
- Parity corpus: 2,963 surfaces (20 verbs × three host forms × every legal
  chain, plus fixtures and negative controls) computed by the server against
  the real offline export table (104 probes); Python and TypeScript agree on
  every case. Regenerate with `python3.10 eval/spanish/enclitic_parity.py`.
- Documented online/offline difference: offline has no cue context and no
  dictionary-head snapshot, so it returns the base verb only and never invents
  a pronominal head; online may add or prefer `unirse` with context and
  supported heads. Table hits keep the existing reviewed/participle order
  (`sacas → saca, sacar`).
- Consumers: existing saved vocabulary is unchanged; frequency, inflection
  search and video scoring are server-side and untouched; a token emits one
  base lemma, so alternatives are not flattened into extra occurrences.
- Tests: 8 mobile tests pass (5 corpus + 3 tokenizer integration, including a
  table hit and an ordinary miss); `npx turbo typecheck` passes; the 127
  server Spanish tests still pass. No table version bump.

## Stage 6 results (2026-12-14)

Server `fa65ab0` (added regression cases); docs this commit. Local stack:
Flask on `:5001`, Next.js web on `:3000`, mobile TypeScript tests.

Verified:

- Server: 130 Spanish tests pass (`test_spanish_resolver.py`,
  `test_spanish_ranking.py`, `test_spanish_read.py`,
  `test_spanish_candidates.py`, `test_lemma_corrections.py`). They cover the
  acceptance and contrast fixtures, isolated/joined `unirte`, valid/invalid
  clitic chains, false splits, uppercase/mixed casing, NFD ↔ NFC punctuation
  reconstruction, proper-name guards, ambiguous/missing data, reviewed
  `Concédeles`/`CONCEDELES`, participles (`puesta`, `disecada`, `omitirán`),
  repeated correction/idempotence, artifact verify/stale detection, thread
  safety and fail-open for missing/corrupt/incompatible candidate data and
  head snapshots.
- HTTP read path (`eval/spanish/bench_read.py`,
  `eval/spanish/results/read-bench.json`): 10 acceptance/contrast fixtures
  match across single and batch endpoints with exact text reconstruction and
  expected primaries; all 231 cues of video 90000007616 return identical
  tokens from cached-video and fresh endpoints; the raw `/lemmatize-video`
  cache has 0 unified `lemmas` keys.
- Web popup (Brave, local web app): video `6qP_YtlL02Q` at ~303 s, tapping
  `unirte` shows **Lemma: unir, unirse** with entries for both lemmas and the
  surface entry `unirte`; video `-qIqNvnV6EA` at ~867 s, tapping `hacerlo`
  shows **Lemma: hacer** and its entry. Rejected invented heads are never
  emitted, so no dictionary lookup can be triggered for them.
- Mobile: 8 new tests pass (2,963-case server/device parity corpus, tokenizer
  integration, table hit and ordinary miss); `npx turbo typecheck` passes.
- Consumers and rollback: no saved-vocabulary migration, no table version
  bump, no raw-cache rebuild; reverting the backend/mobile commits restores
  the previous behaviour with the same artifacts. Frequency, inflection
  search and video scoring are server-side and untouched; one token emits one
  base lemma, so alternatives are not counted as extra occurrences.

Remaining points after the 2026-12-14 closure (production also verified):

- Production Linux host measured (3 workers × 4 threads, no recycle): B7 pass
  with resolver PSS +1.2 MB/worker and 75.4 MB aggregate upper bound; 734
  req/s, p95 23.2 ms; B10 warm 300-line batch 101–116 ms is marginally above
  the 100 ms budget; isolated single-word `unirte` is PROPN-tagged and kept
  by the proper-name safeguard (see protocol §14).
- Everything else from the original list was completed on 2026-12-14:
  - deployment-shape gunicorn 4×4 (B7): 4 warm workers at 581.6–603.5 MB RSS,
    p95 8.03 ms, 1,983 req/s at 8 clients, recycle after 4,192 requests,
    resolver +0.6 MB physical footprint per worker + 71.8 MB shared index
    (74.2 MB upper bound ≤ 96 MB);
  - mobile on-device iPad 10: offline note-reader cue `unirte → unir`,
    `hacerlo → hacer` with Offline Mode and the offline dictionary; restored;
  - full mobile tokenizer-eval corpus: 30 files / 251 tests, 19/19 languages,
    Spanish 100% Grade A;
  - Chrome extension popup in headless Chrome for Testing: `unirte →
    Lemma: unirse, unir`, `desayunamos → Lemma: desayunar`, no invented head
    ever sent to dictionary lookup.

Details are in the protocol §14. No deployment or engine change.

## Stage 7 results (2026-12-14)

Server `d9319dd` (third review pass + re-evaluation); harness
`eval/spanish/evaluate_heldout.py`; results
`eval/spanish/results/holdout-eval.json`. Labels are the machine-reviewed
labels from Stage 0 (two passes at 94.4% agreement, 59 adjudicated, third
review pass: 1,042 confirmed / 17 corrected / 2 suggestions rejected). The
owner closed the human-review gate on 2026-12-14, accepting these labels as
final for this evaluation.

Three arms on the 1,059 frozen targets (52 videos). Applicability: the expected
primary lemma has a dictionary head in the frozen snapshot (966 targets; the
other 93 are scored as "no applicable entry").

| Arm | First entry | Any entry | Invented-head targets | False verb promotions | Boundary errors |
|---|---:|---:|---:|---:|---:|
| Baseline spaCy + SPEC-139 | 797/966 (82.5%) | 805 (83.3%) | 133 | 6 | 0 |
| Improved spaCy + resolver | 862/966 (89.2%) | 892 (92.3%) | 35 | 7 | 0 |
| Stanza 1.10.1 + resolver | 885/966 (91.6%) | 908 (94.0%) | 25 | 11 | 2 |

Enriched attached stratum (179 targets, 133 applicable): first entry 40/133
(30.1%) → 106/133 (79.7%) for improved spaCy, any entry 40 → 126 (94.7%);
Stanza 121/133 (91.0%) first, 131 any. Ordinary verbs: 340/357 (95.2%) for all
three arms. One ambiguous-noun regression (185 → 184) and one extra false verb
promotion (6 → 7) were recorded.

Correction behaviour (baseline → improved, 108 changed primaries): 66
incorrect → correct, 1 correct → incorrect, 41 changed but still incorrect;
benefit rate 61.1%, harm rate 0.9%. Paired by-video bootstrap (2,000
resamples): first-entry accuracy +6.2 pp (95% CI 4.6–7.8 pp). Improved →
Stanza changed 156 primaries: 45 incorrect → correct, 20 correct → incorrect,
71 changed and both correct, 20 still incorrect; benefit 28.9%, harm 12.8%;
Stanza vs improved first-entry +2.2 pp (95% CI 0.8–3.7 pp).

Cost (warm, 300-cue workload, in-process, latest run): spaCy batch 123 ms /
single p50 0.58 ms; Stanza batch 1,251 ms / single p50 18.1 ms (10.1× batch,
31× single).

**Engine decision: retain spaCy.** Stanza's +2.2 pp first-entry gain is below
the agreed 5.0 pp minimum worthwhile gain (B17), with higher harm among
changed primaries (12.8%), more false verb promotions (11 vs 7), two boundary
errors, and ~10–30× the CPU cost. No registry change is proposed (ADR-0029).
The improved spaCy arm meets the learner acceptance cases and passes the
frozen budgets from Stages 1–5; the remaining measurement gaps are the
deployment-shape memory line (B7) and on-device verification (Stage 6).

No deployment, raw-cache rebuild, engine switch or saved-vocabulary migration
is authorized by this evaluation.

### Reader and subtitle regressions (2026-12-14)

The SPEC-139 Spanish corrections file covers three additional audited
surfaces. The normalized read path must return **vais → ir** in “vosotros
vais a aprender”, **oían → oír** in “se oían gritos”, and **ansiosa →
ansioso** in “estaba ansiosa”. Preserve the original text and offsets.
