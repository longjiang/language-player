# SPEC-141 — Spanish verb lookup in subtitles

## Metadata

- **Status**: Draft proposal, 2026-12-13
- **Phase**: Phase 4 — Dictionary
- **Scope**: Spanish analysis in Flask, cached video reads, offline exports and popup verification
- **Extends** [SPEC-139](139-lemma-validation-and-multi-analysis.md) and [SPEC-132](132-popup-dictionary-all-lemmas.md). Preserve [ADR-0029](../adr/0029-registry-single-source-of-truth.md) and the ordered lemma contract in [ARCH-016](../arch/016-server-tokenization.md).

## Proposal

Keep trimmed spaCy as the registered Spanish engine while testing a Spanish
correction layer. A learner tapping a conjugated verb should find the relevant
infinitive even when the model predicts a noun or invents a word. Keep the
original spelling, offsets and one tap target for verbs with attached pronouns.
Defer any engine change until a held-out comparison measures dictionary results
and server cost. This draft authorizes no deployment or cache rebuild.

## Learner acceptance cases

| Subtitle context | Required behavior |
|---|---|
| utilizas, dónde lo **sacas**... | Rank **sacar** first. Keep **saca** as a noun alternative. |
| Las **sacas** de correo | Rank **saca** first. Keep **sacar** available. |
| Por la mañana **desayunamos** y nos la pasamos increíble. | Return **desayunar** as a verb. Never query or generate a card for *desayunamo*. Avoid guessing present versus preterite. |
| **unirte** a nuestra membresía. | Keep **unirte** clickable. Recover **unir** + **te** and expose **unirse** when supported by the dictionary. Reject *unirtar* and *unirtir*. |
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

## Implementation sequence

### 1. Recover and validate candidates

- Extend the Spanish branch of `lemma_corrections.py` and its offline generator.
  Build a versioned surface-to-candidates index from the existing TSV, retaining
  every distinct mapping. Use exact then lowercase lookup. Load once per worker,
  with no per-token network queries. Record index size and load cost.
- Preserve reviewed corrections, original casing, proper-name safeguards and
  SPEC-139 participle behavior. Replace an unsupported prediction only with a
  unique verified analysis for that surface and compatible morphology. A wrong
  model POS alone must not veto a verified conjugation. Update POS with the lemma.
  Absence from one lexicon alone never proves a word invalid.
- For compound engine output such as `hacer él`, accept the leading infinitive
  only if the original surface supports that verb and pronoun combination.
  Never split arbitrary multi-word lemmas. If data is missing or ambiguous,
  retain the existing analysis and any verified alternatives.

### 2. Analyze attached pronouns

- Generate legal one- and two-pronoun candidates for infinitives, gerunds and
  affirmative imperatives. Validate the host against known inflections and
  verify that reattaching the pronouns reproduces the surface, accounting for
  stress marks and irregular forms. Reject suffix-only guesses.
- Cover *hacerlo*, *unirte*, *suscribiéndote*, *dímelo* and *vámonos*.
  Include *arte*, *parte*, *muerte* and *clase* as false-split controls.
  Preserve the reviewed *Concédeles* and *CONCEDELES* cases.
- Keep pronouns as internal decomposition evidence. They are not alternative
  dictionary heads for the whole token. A reflexive-looking suffix alone does
  not establish a pronominal sense. A visible grammar breakdown would require
  a separate client contract and localization.

### 3. Rank alternatives and integrate

- Use local syntax to rank verified candidates. For *dónde lo sacas*, the
  object pronoun and matching finite verb favor *sacar*. For *las sacas de
  correo*, the determiner and noun phrase favor *saca*. Test contrasting
  contexts before generalizing a rule. Preserve model order on ties.
- Emit ordered `lemmas[]`, deduplicated by lemma and POS. Keep the primary
  fields synchronized. Preserve surface entries and SPEC-132 lookup of all
  analyses. Verify web, mobile and extension popups, including missing heads.
- Apply the same resolver to fresh single and batch requests and
  [cached video reads](061-video-lemmatization-supabase-cache.md). Rank before
  discarding neighboring tokens. Never persist a contextual choice under a
  surface-only key. Where old rows lack context, return verified candidates
  in stable fallback order. Version any changed derived caches separately.
- Export the same context-free candidates to a new Spanish offline table
  version after v5. Offline ordering may differ. Verify saved vocabulary,
  inflection search and frequency consumers use the intended head without
  counting alternatives as additional occurrences. Leave existing saves intact.

## Verification and engine decision

- [ ] Add regression fixtures for all acceptance cases, false splits, uppercase
  passages, mixed casing, punctuation, missing data and repeated correction.
  Assert unchanged text and offsets, stable ordering and idempotence.
- [ ] Compare the deployed baseline, improved spaCy and Stanza with equivalent
  candidate validation. Pin model versions and checksums. Freeze video IDs,
  timestamps, cue hashes, sampling code and expected analyses before inference.
  Keep tuning videos separate from evaluation videos.
- [ ] Independently review at least 1,000 held-out targets across dialects,
  genres and caption quality. Include ambiguous nouns, adjectives, names,
  irregular verbs and attached pronouns. Adjudicate disagreements. Report
  natural-frequency results separately from deliberately enriched groups.
- [ ] Measure correct first dictionary entry, correct entry anywhere, invented
  heads, false verb promotions, pronoun decomposition and boundary errors.
  Report paired differences with uncertainty by video. Measure cold and warm
  latency, p95 request time, throughput, peak worker memory and lookup fan-out
  on the same hardware. Include live, cached and offline checks.
- [ ] Require the acceptance cases to pass and investigate regressions in
  nonverb accuracy or latency before rollout. Set numeric cost budgets and
  the minimum worthwhile accuracy gain before opening held-out results.
- [ ] Retain spaCy if results are inconclusive. Propose a registry change
  only if Stanza beats improved spaCy on first-entry accuracy beyond the
  agreed margin, preserves alternative coverage and offsets, and meets the
  budgets. Document licensing, migration and rollback before switching.

Roll out Spanish corrections independently of the engine. Keep the previous
index and offline table available for rollback. No changes to other languages.
