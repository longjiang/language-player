# SPEC-127: Vocabulary Level Test — estimate a learner's level from a 24-item adaptive test

## Metadata

- **Spec ID**: SPEC-127
- **Feature**: Study → Level Test — a 24-item adaptive vocabulary test that places a learner on
  the app's 1–7 proficiency scale (CEFR / HSK / JLPT labels), reports an honest interval and a
  and offers the result as the learner's level (opt-in)
- **Status**: in-progress (engine, endpoint and both clients implemented; a live pass and a device run are open — see § *Implementation status*)
- **Created**: 2026-12-05
- **ROADMAP Phase**: Phase 5 — Content Features (Study)
- **See also**:
  - [SPEC-124 — Word Frequency Bands](124-word-frequency-bands.md) — the per-band headword
    counts, the serving ladder and its `provisional` provenance; this spec consumes them as
    item difficulty.
  - [SPEC-126 — Word List](126-word-list.md) — the same level index (`/dictionary/word-list`),
    the scale switch, and the "which words are at level N" answer that the result screen links to.
  - [SPEC-066 — SRS Review Page](066-srs-review-page.md) — the choose-mode question shape,
    `SrsTestManager`'s single-flight + cache + retry patterns, and the definition-confounder
    validation rules this feature reuses.
  - [ADR-0006](../adr/0006-consolidated-lexical-data-types.md) — `levels[]` /
    `ProficiencyLevel` shape; [ARCH-004](../arch/004-python-dictionary-db-schema.md) § Word
    Level Assignment.
  - `zerotohero-nuxt/pages/_l1/_l2/set-language-level.vue` and
    `zerotohero-nuxt/components/LanguageLevel.vue` — Classic's level picker: a **self-report
    only**. No assessment surface exists on any platform today (see § *The gap*).

## Overview

Every difficulty surface in the product is driven by one number: the learner's level, 1–7
(`progress[l2].level`, `ProgressStore`). The video level filter, the hard-word highlight in
subtitles and the reader, the recommendation queue, and SPEC-066's new-card ordering all read
it. Today that number is *asked for* — a dropdown, with the user's honest guess — and a guess
is the weakest input the app takes.

This spec adds a **measured** replacement: a 24-item adaptive vocabulary test, in the same
Study family as Word List and Review. Each item is one headword drawn from the level index; the
learner sees the word and picks the one definition out of four that gives its meaning, where the
four options are LLM-phrased against an authoritative dictionary meaning and independently checked; the three wrong options are plausible-but-wrong confounds. One tap per item, so it
survives a phone and a distraction.

The test is **adaptive in content, fixed in length**: 24 items for everyone, with the band each
item comes from chosen from the running ability estimate. At the end it reports a level with a
90 % interval and per-band detail — then offers, with one tap, to make that the learner's level.

The research (§ *What the evidence says*) is the reason for the shape, including two things it
rules out: **no vocabulary-size number** (a 24-item test cannot carry one; D5) and **no second
answer format** (reveal-then-rate is self-report and cannot be corrected; D3).

## The gap

No ADR, spec or arch doc covers vocabulary assessment. Classic has
`set-language-level.vue` → `LanguageLevel.vue`, a picker; the Next.js app has the same picker on
the profile page (`apps/web/src/app/[l1]/[l2]/profile/page.tsx`) and `language-level-select.tsx`.
`docs/specs/124-word-frequency-bands.md` supplies the frequency data and says explicitly that a
band is **not** a curriculum level; nothing turns item responses into a level. This spec is the
missing piece, and records the decisions that make the claim honest.

**No new ADR is proposed.** The feature adds no dependency, no boundary crossing and no storage
technology: items come from the existing dictionary/level index, confounds from the existing
`/chatgpt` proxy, results live on the device plus the existing `/progress` level. The one
decision with architectural weight — *no IRT calibration and no server-side item bank in v1* —
is recorded here as D2, with the limit it accepts, because it is a property of this feature, not of
the system.

## Non-goals

- **No second measured test length.** 24 items is the product decision (2026-12-05). An
  SE-based early stop and a 12-item "quick" variant were both rejected — see D1.
- **No Know / Don't know method.** Recall was in this spec's first draft; it was dropped on
  2026-12-05 because after the reveal it is self-report, and self-report cannot be corrected
  (D3).
- **No vocabulary-size claim at all.** Not a total ("you know 11 000 words") and not a bounded
  count either: at 24 items the interval spans several thousand words, and even a bounded rung
  produced a number learners read as their vocabulary size rather than as a model output. The
  result reports the level and its interval; the band strip shows the shape (D5).
- **No grammar, listening, reading, speaking or writing assessment.** This is vocabulary
  recognition only; its output is a placement, not an exam result.
- **No certificate, badge, leaderboard or share card.**
- **No server-side item bank, calibration run, or per-item difficulty learning.** Only calibrated
  item difficulties would improve the placement, and calibration needs a response sample this
  spec does not collect (D8).
- **No new database table or migration.** Results are device-local; only the chosen level syncs
  through the existing `/progress` endpoint.
- **No pro gating.** The test is free for every account: it is the input to features that
  otherwise start from a guess (ADR-0034's "try then pay" treats it as acquisition, not a
  feature to sell).
- **No nonword (pseudo-word) stage.** It is the standard validity trick for yes/no tests, but it
  requires per-script nonword generation and a fake dictionary panel to be believable — both
  out of scope, and unnecessary for a choose-only test (D3).
- **No cloze/C-test, no translation-production scoring, no depth (collocation) items.**

## What the evidence says

This section is the research the design rests on. Numbers are quoted from the cited sources;
arithmetic the spec performs itself is marked ⟨calc⟩. It exists so the next reader does not have
to re-derive why the feature looks like this.

### Formats, and what they are actually good at

| Instrument | Format | Items | Time | Validates against | Limit |
|---|---|---|---|---|---|
| TestYourVocab ([archive](https://web.archive.org/web/20171229062702/http://testyourvocab.com/details)) | yes/no checklist, 2-stage | ~160 | 2–3 min | frequency-midpoint rule | site now redirects to Preply; method is a heuristic, ±10 % claim |
| LexTALE ([Lemhöfer & Broersma 2012](https://www.lextale.com/pdf/Lemhofer_Broersma_2012.pdf)) | yes/no lexical decision, 40 words + 20 nonwords | 60 | ~3.5 min | translation, QPT, TOEIC | measures **form** recognition, not meaning |
| Vocabulary Levels Test ([Schmitt, Schmitt & Clapham 2001](https://doi.org/10.1177/026553220101800103)) | 6 words → 3 definitions, clusters of 3 | 30/band | 20+ min | — | score mismatched true knowledge in ≈10 % of takers ([Gyllstad et al. 2021](https://doi.org/10.1177/0265532220979562)) |
| Vocabulary Size Test ([Nation & Beglar 2007](https://lextutor.ca/tests/nation_beglar_size_2007.pdf)) | 4-option MC, 10 per 1 000-band | 140 | 20–30 min | Rasch reliability ≈ .96 | ±592 words at 1 SE ⟨calc⟩ |
| CATSS ([Laufer & Levitzky-Aviad 2019](https://doi.org/10.1080/15434303.2019.1649409)) | adaptive, 4 modalities, graded credit | 150 | ~20 min | Rasch, α, n=453 | needs a calibrated pool |
| DET ([scoring whitepaper](https://duolingo-papers.s3.us-east-1.amazonaws.com/reports/Duolingo_whitepaper_test_scoring_current.pdf)) | adaptive, mixed | ~70–90 | ~1 h | test–retest r = .93 ([LaFlair 2022](https://ueca.edu.au/wp-content/uploads/2022/12/UECA_LTF_DUOLINGO.pdf)) | certified score, not a placement |

The pattern that matters: **recognition tests (yes/no) buy speed per item; definition-matching
buys validity per item.** LexTALE's 60 items fit in 3.5 min because a yes/no decision costs
~3.5 s; a 4-option definition decision costs 8–12 s.

### Efficiency vs accuracy — the arithmetic

For *n* items with a true pass rate *p*:

```
SE(p̂) = √(p(1−p)/n)            at p = .5:  SE = 0.5/√n
```

| n | SE at p=.5 | 95 % CI half-width |
|---|---|---|
| 12 | 14.4 pp | ±28 pp |
| 24 | 10.2 pp | ±20 pp |
| 40 | 7.9 pp | ±15 pp |

Sampling a frequency band is the same binomial. Nation's 10-per-1 000 rule gives a per-band
±158 words at 1 SE and ±310 at 95 % ⟨calc⟩; Gyllstad, McLean & Stewart (2021) show 10 items per
band is **not** enough and recommend ≥30 per band with fewer bands — but that argument is about
*size estimation* from per-band proportions. It does not apply the same way to *placement*,
where the question is which side of a boundary the learner is on, and items are chosen near
that boundary. This distinction is the reason 24 items can place a learner while 24 items
cannot size a vocabulary (D5).

### Guessing

4-option MC has a 25 % floor. Un-guess with

```
p_known = (p̂ − c) / (1 − c) = (4p̂ − 1) / 3,   c = 0.25
```

and the SE inflates by 1/(1−c) = 1.33× ⟨calc⟩. A 3-PL item at its own difficulty loses
`1 − (1−c)/(1+c)` of its information — **40 % at c = .25** — which is why the engine fixes `c`
and spends its items near the learner's ability instead of fighting the asymptote everywhere.

Direction of bias is *not* uniform: Mochida & Harrington (2006) found yes/no and VLT scores
correlating at r ≈ .8 with person-specific false-alarm rates above 5 %, while Meara & Buxton's
original case for checklists was that MC *inflates* through guessing. The practical consequence
is the one this spec acts on: a uniform guessing floor is correctable; **a self-report bias is
not**, because it is person-specific and correlates with proficiency.

### Frequency as item difficulty — the binding constraint

The app has no calibrated item parameters, and cannot get them cheaply. The best available
estimate of how far a frequency band can stand in for item difficulty
([Hashimoto 2016](https://scholarsarchive.byu.edu/etd/5958), 501 Rasch-calibrated items):
**r = .474 (r² = .225)** against COCA rank, dropping to **r = .306 (r² = .094)** against
1 000-word bands. Frequency is a prior that orders items; it is not a calibration.

That single number governs the whole feature: with a residual SD of ~1 logit on item difficulty,
a band's items range from "easy for that band" to "hard for that band", and no test length fully
removes it. § *Simulation* shows the curve flattening: 48 items buy ~8 points of exact-level
accuracy for twice the sitting, and 12 items already name the same level 60 % of the time.

### Mapping level to scale — where the claim must be hedged

| Scale | Anchor | Notes |
|---|---|---|
| CEFR (English) | A1 < 1 500 · A2 1 500–2 500 · B1 2 500–3 250 | Milton ([EM01](https://eurosla.org/monographs/EM01/211-232Milton.pdf), [EM02](https://eurosla.org/monographs/EM02/Milton.pdf)) |
| Coverage | 4 000–5 000 families → 95 % · 8 000 → 98 % | Laufer & Ravenhorst-Kalovski (2010) |
| HSK 2010 | 150 / 300 / 600 / 1 200 / 2 500 / 5 000 cumulative | the app's `hsk_2010.csv` roster |
| HSK 2025 | **300** at level 1 … 10 959 cards | the app's `hsk_3.0_2025.csv` roster (SPEC-126) — the *revised* 2025 syllabus, not the 2021 draft whose level 1 held 500 |
| JLPT | **no official vocabulary list**; official score→CEFR table only | any per-level JLPT word count in circulation is unofficial |

CEFR is skills-based, not word-based; the levels were defined by what learners *can do*, and a
learner can sit at several levels on a size measure (Milton 2009). A vocabulary test therefore
places a learner on a vocabulary continuum and *labels* it with the nearest scale level. Every
surface in this feature is worded as an estimate for exactly this reason.

### What consumer products ship, and what they claim

| Product | Format | Items | Time | Adaptive | Output | Published accuracy |
|---|---|---|---|---|---|---|
| EF SET 50 | MCQ reading + listening | not published; practice form 20 | 50 min | yes | CEFR band | "comparably low" SEM, no number; its own 20-item practice test is "not predictive" and may land in a different CEFR band |
| Duolingo English Test | adaptive, mixed | ~70–90 | ~1 h | yes, length adapts to confidence | 0–160 + subscores | test–retest r = .93 |
| hsklevel.com | adaptive MCQ | 60 (to 300) | ~5 min | yes | HSK 2.0 / 3.0 / TOCFL | developer claims 60 is "accurate"; no interval published |
| hanzii / nestchinese / graphchinese / hsk.training | adaptive MCQ | 20 / 15 / 28 / 8 | 3–10 min | yes | HSK band | none published |
| LingQ | inferred from reading, not tested | — | — | — | known-word count | no CEFR label — its own forum notes Intermediate 2 ≠ B2 |
| Migaku | inferred from SRS interval ≤ 21 d | — | — | — | 5 word statuses | none |
| Oxford Online Placement | adaptive, Use of English + Listening | ~45 | 50 min | yes | /120, Pre-A1–C2 | not published as classification accuracy |
| Cambridge CEPT | adaptive | no fixed count | ~30 min | yes, stops when determined | level | not published |

Two takeaways. **The de-facto phone placement is 10–20 items / 3–5 min for a label**, and 60+
items only appears when the product also wants a *number*. And **nobody publishing a placement
score publishes its classification accuracy** — the honest ones (EF) admit a 20-item test can
land a whole band away.

### Verdict on the two formats

**Recall (reveal, then Know / Don't know).** Fastest possible (one tap), needs no LLM, works
offline — but it is *self-report after reveal*: the learner reads the definition and then rates
their own familiarity. That is the condition in which self-assessment is weakest, and in
LexTALE's validation self-ratings failed outright for one of two L1 groups. Adding items does not
average the bias out, because the bias is person-specific. It cannot carry a measurement. Its
only honest claims are a self-reported familiarity band — the weakest claim the feature could
make — which is why it was dropped rather than shipped alongside a real one (D3).

**Choose (4 definitions).** Real verification: correctable guessing, no self-report bias, and the
item difficulty prior is at least in the right region. Costs ~8–10 s per item and one LLM call
per item, and inherits three hazards that the prompt and validator must handle: implausible
distractors (the floor is not really 25 %), near-synonym distractors (the item tests semantic
discrimination), and polysemy (a learner who knows one sense is marked wrong).

**Choose, 24 fixed items, adaptive band selection.** That is what this spec specifies.

## Decisions

| # | Decision | Why (and what was rejected) |
|---|---|---|
| **D1** | **24 items, fixed length.** No quick variant, no SE-based early stop. | User decision (2026-12-05) after the length research. The measured answer is not the intuitive one: **12 items already place the same label 60 % of the time** ⟨sim⟩, so the extra 12 items are bought for the *interval*, not the label — SE falls 0.79 → 0.66 and within-±1 rises 98.6 % → 99.3 %. 24 is the shortest length whose interval keeps 99 % of runs within one level. Rejected: a 12-item quick mode (same label, materially worse interval — it would be a second product for no accuracy), SE-based stopping (the user asked for a predictable length, and 48 items only buy ~8 points of exactness — § *Simulation*). |
| **D2** | **2-PL-shaped model with fixed a = 1.2, c = 0.25, band-seeded difficulty on a 1.2-logit ladder, marginalised over the band→difficulty noise.** No calibration, no per-item learning. | Frequency explains only ~22 % of item difficulty (§ evidence). The engine therefore *integrates* the item's difficulty over N(0, 1 logit) instead of pretending the band is the item, which keeps the reported interval honest. The 1.2-logit spacing is the measured optimum: at 1.0 logit adjacent levels are too close relative to SE and exact-level accuracy falls from 62 % to 60 % ⟨sim⟩. Rejected: raw 3-PL (needs 1 000 responses/item), Elo updates (cannot produce a defensible SE at 24 items), per-band proportions only (huge variance; see D5). Accepted limit: only calibrated item difficulties would improve the 62 % exact-level figure, and calibration needs a response sample this spec does not collect. |
| **D3** | **One method: choose.** No Know / Don't know path, no self-report result, no mixed mode. | Dropped on 2026-12-05 after the research. Reveal-then-rate is self-report *after* the definition is on screen — the condition in which self-assessment is weakest, and one LexTALE group's self-ratings failed outright. A second result type would be a second-class number users could confuse for the real one, and it would double the UI, the states and the i18n for a claim the evidence does not support. Rejected: recall as a router (the adaptive band already routes), recall as an offline path (D6). |
| **D4** | **Every item measures.** A run's estimate rests on all 24 answers; there is no partial-measurement state. | The consequence of D3, and it simplifies the contract: the result's `answered` count differs from 24 only when a run ends early on pool exhaustion or a quit — a skipped or replaced item never shortens the run's evidence. |
| **D5** | **Report no vocabulary-size number — level and interval only.** | Measured: at 24 items a size estimate is not merely imprecise, its interval is unusable — an unbounded total spans 400–11 500 words, and even a count bounded to a 75 %-covered rung gives ±35 % of itself while reading to a learner as "my vocabulary". The number was shipped, seen, and withdrawn on 2026-12-05: it was the most confusing part of the result screen and the least defensible claim in the feature. Rejected: total size with or without an interval, a bounded count, and a coverage percentage as the headline. What remains is what the test can support: a level, its 90 % interval, and the per-band shape. |
| **D6** | **Confounds are LLM-generated, validated client-side, cached per item; there is no programmatic fallback.** A failed generation replaces the item instead. | The offline fallback in SPEC-066 exists because a review card must be rateable offline. A *test* cannot substitute easier distractors without biasing the measurement upward, so the honest move is a different headword. Offline the test therefore cannot run at all, and says so rather than starting something it cannot finish. |
| **D7** | **The result is a suggestion; the stored level changes only on an explicit tap.** | User decision. Prevents a bad session (noise, a tired learner, a plane) from silently degrading the video filter, hard-word highlighting and review ordering. |
| **D8** | **Results are device-local; only the accepted level syncs** (existing `PUT /progress`). | User decision. No migration, no new table. Cross-device history would need a new endpoint and is out of scope. |
| **D9** | **No Pro gate; no retake cooldown — a learner can test whenever they want.** | The test feeds free features, and the cooldown was a product default rather than a psychometric one (the 180-day exposure list already keeps a retake from repeating words). The 7-day rule was removed on 2026-12-05: it mostly added friction, and the cost it guarded against — a re-rolled label — is already covered by the result being a suggestion the learner must accept (D7). What it *did* defend is now stated plainly: a retake is a fresh sample, not a truer one. |
| **D10** | **Scale labels follow the app's existing convention**, `formatNumericLevel(n, primaryScale(l2))`, with a provenance line. | Chinese shows HSK, Japanese JLPT, Korean TOPIK, others CEFR — the same labels as every other surface. For `ja`/`ko` the leveled data is CEFR frequency bands, so the result carries "based on CEFR frequency bands (provisional)" and never implies an official JLPT/TOPIK word list (there is none). |

## The test

### Scope

| L2 | Item source | Band ladder | Item pool |
|---|---|---|---|
| `zh` | `hsk_2025` (default) or `hsk_2010` roster × CEDICT entry | the roster's levels 1–6 and 7-9 | 10 959 (2025) / 4 989 (2010) cards |
| All 36 `WORD_LIST_BAND_L2S` languages (SPEC-126 § Tracked serving-ladder rollout) | `word_band` slice (`cov-2026-12` ladder) | the seven CEFR bands | 1,104 (bn) – 26,949 (ko) dictionary-resolved headwords, before test-item eligibility filtering |

Gated by `supportsLevelTest(l2)` in `@langplayer/shared`: an L2 needs Word List data and a valid assessment scope. Literary Chinese (`lzh`) is excluded because modern Mandarin HSK is not a valid placement test for the historical language. A disabled test is absent from Study navigation, the dashboard and level selectors; the web route 404s, stale mobile links redirect to Word List for `lzh`, and the item endpoint reports unavailable. Existing attempts and learner levels are not deleted or relabelled.

### Item eligibility

An item is a headword from the level index that **must** also be:

1. **a dictionary headword with at least one definition in the learner's L1** — the definition is
   the correct option, so a card without one cannot be an item (SPEC-126 already filters banded
   lemmas to dictionary headwords for the same reason);
2. **a single token** — no phrases or hyphenated multiword heads;
3. **a content word** — the level index already excludes proper nouns, letters, symbols and
   abbreviations (SPEC-124);
4. **not saved by the learner** — a word already in their deck is not a sample of their
   vocabulary, and testing it would reward Review;
5. **not tested in the last 180 days** on this device (§ *Run persistence, cooldowns, exposure*),
   except when the pool is exhausted (§ *Degenerate cases*);
6. **not a duplicate of another item in the same run** — by head, by lemma, and by entry id;
7. **not a cross-reference or a description of the notation** — "plural of neige", "past
   participle of répéter", "first-person singular … of teter", "Clipping of mathématiques",
   "the name of the Latin-script letter Q", "erhua variant of 打盹[da3 dun3]", "离谱[li2 pu3]".
   These describe a form, a symbol or another entry rather than a meaning, and the live pass
   shipped every one of those shapes before the rule existed (2026-12-05). The scan applies
   anywhere in the first 160 characters, not only at the start, because the letter name sat
   behind "cue,". A variant or bare-head reference is **followed once** to the base word instead
   of being dropped: 打盹儿 → "to doze off", 离谱儿 → "inappropriate; improper; out of place".
   That keeps a class of real colloquial words (erhua forms) in the pool with an honest key; an
   unresolvable reference is still dropped;
8. **a content-word part of speech, agreeing with the entry's** — where the index carries one at
   all (the Japanese and Korean ones do not, the same reason the Word List hides its POS facet for
   them). A name is never an item, and a disagreement between the band row's POS and the entry's
   (a verb form filed as a noun, 3 % of entries) means they are not describing the same word;
9. **not English-transparent** — for every L2 except English. "Journaliste", "calme",
   "gouvernement", "technique" and "restaurant" are easy for anyone who reads English, whatever
   their L1, so the band's difficulty does not describe the item (see § *What the evidence says*,
   and D9's cognate note below). An **English vocabulary test is the exception**: there an
   English-looking word *is* the test;
10. **not script-transparent for this L1** — Japanese only, because that is where the script
    carries meaning for a specific reader:
    - **L1 English** → words written only in katakana are excluded (チョップ = "chop", コーヒー =
      coffee): loanwords an English reader already has.
    - **L1 Chinese** (`zh`, `zh-Hans`, `zh-Hant`, `lzh`) → words written only in Han characters are
      excluded (大规模 = "large-scale", 学生 = student). A word with any kana is Japanese-specific
      and stays.

    Both were live-run reports (2026-12-05), and both are the same argument as rule 9 with the
    signal taken from the writing system rather than from spelling. The endpoint already receives
    `l1`, so no client knows about this.

Choices are built for item *n* from the headword and **one** definition — the sentence context
that SPEC-066 uses is deliberately absent: this is a vocabulary test, not a reading test.

**Which definition** matters as much as the filter. An entry's senses are not ordered by
everydayness (`tête` opens with "a bright spark, a quick study" and `jour` with "daylight"), so the
key is the first sense that is not an idiom: one that does not open with an article, from the
entry's own order. That yields chapeau → "hat", debout → "standing", jour → "day", tête → "head
(part of the body)", sang → "blood". The chosen sense is moved to the front of the item's own
entry copy, so the prompt and the learner see it first; the loader's shared entry is never
mutated (the Word List reads it too).

### The item

```
┌───────────────────────────────────────────┐
│  What does 安逸 mean?                        │   ← level_test.choose_prompt, app-owned
│                                            │
│  ○ to feel at ease and free of worry        │
│  ○ to be strict about small details         │
│  ○ to move somewhere for a short time       │
│  ○ to refuse an offer politely              │
└───────────────────────────────────────────┘
```

- The question text is **app-owned and localized** (`level_test.choose_prompt`, `{word}`), never
  model-generated — the same rule as SPEC-066's pronunciation and offline definition prompts.
- The dictionary entry's primary definition is authoritative. The model phrases the key and three confounds in parallel, in the learner's L1. A separate blinded semantic verifier must independently identify the one equivalent option before the app binds its key ID.
- Options are shuffled per item; order is not preserved from the model.
- One tap answers and advances. No "Check" button: a test should not let the learner probe.
- There is **no second format.** The recall card this spec first proposed (headword → reveal →
  Know / Don't know) is recorded as rejected in D3; nothing in a run reveals a definition before
  the answer, and no item is answered by self-report.

### Band selection

Bands are the seven levels on a **1.2-logit ladder**: `b_L = 1.2·(L − 4)`, so band 4 (B1) is 0
and the ladder spans ±3.6. (Adjacent CEFR levels differ by roughly a level of word knowledge;
at 1.2 logits the boundary spacing is large enough relative to the test's SE that the label stops
flipping — the measured exact-level rate is 62 % here versus 60 % at 1.0 ⟨sim⟩.) The engine holds
a posterior over ability θ on a grid `θ ∈ [−5.5, 5.5]`, step 0.05.

```
prior:        θ ~ N(b_start, 1.5²)          b_start = the learner's stored level, else 4
likelihood:   P(correct | θ, band L) = ∫ p3( a·(θ − (b_L + ε)) ) φ(ε; 0, 1) dε
              p3(x) = c + (1 − c)/(1 + e^(−x)),  a = 1.2,  c = 0.25
              ε integrated on a 71-point grid over N(0, 1)
```

- **Alternative chosen band** = the band whose `b_L` is nearest the posterior mean, subject to a
  cap of **5 items per band**. The cap keeps the run's evidence spread across the ladder (needed
  across the ladder) and is an exposure control; its measured cost is ≈ 0.02 logits of SE,
  i.e. nothing (§ *Simulation*).
- **First two items** are placed at `b_start − 1` and `b_start + 1`, so an unlucky start does not
  waste a block of items on the wrong band. The simulation assumes the start band is within one
  level of truth; a learner who self-reports two levels off loses ~1 point of exact-level accuracy
  and still lands within ±1 level 98.8 % of the time.
- **Candidate pool and exhaustion** — initially fetch up to five eligible headwords per available band (up to 35, one dictionary request). Recompute the next band after every scored answer, choose a candidate from that band in the pool, and enforce the five-answered-items cap. If that band is empty, refill it excluding the entire pool, answers, rejected and recently exposed heads; if the response is empty, widen via the same ranking to another uncapped band. If none remains, surface a retryable shortage rather than repeating a word, exceeding the cap, or claiming a completed 24-answer run. A transport failure retains the selected candidate and pool; a rejected candidate is replaced without scoring. Saved pre-pool runs keep all prior answers and remaining candidates, and transition to adaptive selection when resumed. Newly displayed items persist their verified choice snapshot until answered or skipped.
- **Adaptive prefetch** — do not generate options for the whole dictionary pool. Prepare only the selected candidate; prefetch at most one next candidate when both possible outcomes of the current question select the same available band. No speculative model calls for alternative branches.
- **Ties** break toward the band the run has used least, then toward the lower band.

No maximum-information search, no a-stratification, no Sympson–Hetter exposure control: with a
seven-item band grid and a cap of five, those add machinery without adding precision.

### Estimation and classification

```
EAP:      θ̂ = Σ θ·L(θ)π(θ) / Σ L(θ)π(θ)          (posterior on the grid)
SD:       posterior SD, reported as the interval — not 1/√(Σ I), which would overstate precision
level:    L̂ = clamp(round(θ̂ / 1.2 + 4), 1, 7)
interval: [L_lo, L_hi] from the 5th/95th posterior percentiles mapped to level units, inward
```

- The prior contributes information, so the EAP posterior SD is **smaller** than the
  likelihood-only SE. It is the honest quantity for a 24-item test and it is what the UI shows.
- **Boundary rule:** when the 90 % interval spans a boundary, the headline shows both labels
  (`B1–B2`, `HSK 3–4`), not the point estimate alone. Only an interval that falls inside one band
  is stated as a single level.
- **The interval normally spans two labels.** SE ≈ 0.66 is wider than half a 1.2-logit level, so
  ~99 % of simulated runs report an adjacent pair ("B1–B2"); a single label is the exception, for a
  confident run whose interval falls inside one band. That is the honest shape of a 24-item
  placement, and the reason the point estimate — not the interval — is what "Use this level"
  writes (D7).
- **Clamped extremes** are their own case: an interval starting at 1 reports "at or below Pre-A1"
  rather than "Pre-A1 ± 0"; likewise at 7.

### The result

```
Your level is B2                                  ← level_test.result_level (h2, large)
probably B1–B2                                    ← level_test.result_range
Nine times out of ten, your true level is inside that range.
                                                  ← level_test.range_note
Pre-A1  A1  A2  B1  [B2]  C1  C2                 ← band strip, bar per band
  ▓▓    ▓▓  ▓▓  ▓▓   ██    ░    ░                ← filled = share known in that band
Measured on 24 items
[ Use B2 as my level ]  [ See the B2 word list ]
         [ Show answers ⌄ ]   [ Retake ]
An estimate from a 24-item test, not an exam result.   ← level_test.disclaimer
Based on how often words appear in real content — a frequency estimate,
not an official CEFR placement.                        ← level_test.provenance_bands
```

**Show answers** expands an inline list of the run — every answered word with the option the learner
chose and, when it was wrong, the key. It is the run's own record, not a second estimate.

- **No vocabulary-size number** (D5): not a total, not a bounded count. The level and its
  interval are the claim; the strip is the shape.
- **Band strip** shows the posterior knowing-probability per band as a bar (no per-band number),
  so the shape of the result is visible ("strong at B1, nothing above C1") rather than a single
  opaque label.
- **Measured on N items** is the run's own count of answers — the one number the screen states,
  because it is data, not an estimate.
- **The confidence is a sentence, not a percentage.** "90 %" next to a range explained nothing; the
  range now carries a plain line ("nine times out of ten…") and the number is gone.
- **Provenance is a statement, not an id.** No ladder version, no date: a banded language says the
  level rests on how often words appear in real content and is not an official CEFR placement; a
  Chinese result says it rests on the HSK vocabulary list. The `cov-2026-12` stamp stays in the
  stored result for diagnostics, never on screen.
- **Labels are per level, not one scale per screen.** Each level is formatted on the L2's own scale
  (`formatNumericLevel(n, primaryScale(l2))`), and CEFR stands in **only where that scale has no
  label**, except for Chinese level 7 which uses HSK 7-9 (2025) as the display fallback — so a Japanese result whose top level is 7 reads "JLPT N1–CEFR C2" and its strip ends
  `… N1, C2`. That mix is intended (D10): the far end genuinely has no JLPT equivalent, and
  switching the whole screen to CEFR to avoid the mix would relabel levels that JLPT *does* name.
  Recorded after the first implementation got this wrong (2026-12-05).
- Actions: **Use this level** (D7), **See the word list** (deep link to
  `/[l1]/[l2]/word-list?scale=…&level=…`), **Retake** (always available, D9).
- **Applying finishes the step that offered the test.** When the test was opened from a level step
  (onboarding, or the prompt after switching), "Use this level" writes the level and then replaces
  the result with `/[l1]/[l2]/explore` (web) or the media tab (mobile). The step records that
  destination in a one-shot session key before navigating — no query parameter, because the route
  is static — and the result consumes it once, ignoring anything older than 30 minutes. From the
  Study menu there is no recorded target, so the result screen stays where it is.

#### Applying the level

`Use this level` calls the existing `setLevel(L)` from `useProgress` (SPEC-039 row API →
debounced `PUT /progress`), shows a confirmation toast, and disables itself once applied. It
never fires automatically, and the button reads "Already your level" when `progress[l2].level`
already equals `L̂`.

### Run persistence, cooldowns, exposure

| Concern | Rule |
|---|---|
| In-progress run | Persisted after every answer (`zthLevelTest:<l2>:run`), so a closed tab or a backgrounded app resumes. Resume offers *Continue* or *Start over*. |
| Completed runs | Last 20 kept per L2 in `zthLevelTest:<l2>:history`; the profile shows the latest with its date. |
| Exposure | Heads tested in the last 180 days, capped at 2 000 entries, in `zthLevelTestExposure:<l2>`; sent to the item endpoint as `exclude` (≤ 400 per request). |
| Clock skew | A `completedAt` in the future is treated as "now" and logged; it never blocks a run forever. |
| Sign-out | Device-local results survive (they are not user-scoped), so a shared device keeps the last test on it. Accepted: a result holds no identity, only a level, a count and the heads tested. |

### Degenerate cases

| Case | Behaviour |
|---|---|
| Pool cannot supply 24 unused heads | Relax the cooldown to 90 → 30 → 0 days, log `level-test pool relaxed`, and finish with whatever N was possible (never below 12; below 12 the run aborts with `level_test.not_enough_items`). |
| Learner answers all 24 correctly at band 7 | Report level 7 with a one-sided interval ("C2 or above"); no extra items (D1). |
| Learner answers all 24 wrong | Report level 1 with "Pre-A1 or below" and no count (the estimate does not reach 50 % coverage at the smallest rung); the result offers the word list instead. |
| Every choose generation fails | After 3 consecutive failures the run pauses with `level_test.generation_paused` and Retry; the measured items are kept, and the run can be resumed later. |
| Mid-run navigation | The run is saved and the guard dialog asks before leaving. |
| L1 has no definition for a head | The head is not eligible (§ *Item eligibility*), never a fallback to the L2 definition. |

## Confound generation

The writer and verifier reuse the existing `/chatgpt` transport
(`packages/api-client/src/chat.ts`) and the contract shape of SPEC-066's definition test.

**Prompt contract** (`buildLevelTestChoicesPrompt`, shared, L1-aware):

| Directive | Reason |
|---|---|
| Return one equivalent definition and exactly three wrong ones, JSON `{ "correct": string, "confounders": [string, string, string] }` | The dictionary owns the meaning, and the verifier independently selects the key |
| Same part of speech and same register as the headword | POS is a competing predictor of item difficulty ([Hiebert et al. 2019](https://doi.org/10.3390/educsci9010008)) |
| Plausible for a word at the given frequency band, not for the given word | Distractors from the wrong band are trivially eliminable and the 25 % floor stops being real |
| Never a synonym, hypernym, meronym, inflection or derivative of the target; never another sense of the target | Turns a knowledge item into a semantic-discrimination or polysemy trap |
| Prefer short natural everyday equivalents/translations to explanatory dictionary prose when possible; all four options use roughly the same compact length and grammatical format and preserve the authoritative meaning | Reduces unnecessarily verbose definitions and conspicuous length cues without rejecting all legitimately longest keys |
| Options in the learner's L1, concrete, no proper nouns, no headword quoted inside an option | — |
| Language-specific line: short, naming the L2 | Terse prompts beat rules salad (SPEC-066's lesson) |

**Verified generated key (2026-12-22).** The previous English-only literal key is superseded. For every L1 the writer must phrase all four options consistently. A separate blinded verifier receives the authoritative gloss and shuffled choices, returns the sole correct choice ID and explicit equivalent-meaning, definitively-wrong-distractors, style and no-transparent-answer-clue flags. The app checks these against the writer's proposed key ID; disagreement or incomplete verification rejects the question. Both writer and verifier are probabilistic, so this is a quality guard rather than a formal guarantee of true semantic equivalence.

**Compact wording (2026-12-22).** Prefer short, natural equivalents over dictionary-style explanations while retaining every distinct sense and precision. In a paired synthetic live sample (20 curated heads across Russian, Korean, Spanish, French and Japanese, plus 21 seed-selected Russian dictionary entries balanced across seven bands; English L1), the original prompt accepted 39/41 first attempts and the compact prompt accepted 40/41 with the unchanged validator and blinded verifier. Mean accepted key/distractor lengths fell from 47.8/48.1 to 29.4/28.2 characters. Strict-longest keys occurred in 7/39 (18%) and 12/40 (30%) respectively; tied-longest keys occurred in 5/39 and 4/40. This is evidence of brevity, not proven improvement in rank bias against the original prompt; a separate observed learner run had 15/24 strict-longest keys. Do not reject every longest key, which would make length a reverse cue. Keep the existing conspicuous-length guard and semantic verifier, and measure future samples before stronger rank mitigation.

**Validation** (`validateLevelTestChoices`, shared, pure): 3 distinct confounders after
normalization; none equal to, containing, or contained by the correct answer; none a transcript
variant of the headword (`scriptVariants`); length-mix guard rejecting a conspicuously long or short key and excessively mixed option lengths; no duplicate choices. Semantic review rejects other senses and inconsistent grammar/style.

**Option lengths are script-aware.** A two-character Chinese gloss (记者, 编辑) *is* a definition,
and counting characters against the alphabetic minimum rejected valid items in the live pass; the
minimum is 2 for Han/kana/hangul text and 3 otherwise, and the "unique longest" ratio is 2.0 for
those scripts instead of 1.5, because a four-character gloss beside two-character words is normal
prose, not a cue. A rejection triggers **one** retry that
carries the rejection reason back to the model (the SPEC-066 lesson: a retry must be a different
request), then the item is **replaced** (D6).

**Cache** — `LevelTestChoiceManager` (shared), mirroring `SrsTestManager`: single-flight priority
queue (current item before optional single outcome-invariant next-item prefetch), per-item cache keyed
`verified-v4:l2:l1:head:band:sourceHash` in `localStorage` / `AsyncStorage`, up to 400 verified items; pre-compact generated-cache entries are not reused, but existing active-run choices and completed history snapshots remain unchanged; one-shot automatic retry with server cache bypass. A separate manager rather than an extension of `SrsTestManager`, whose keys and prefetch
are card-based; generalizing the two is a follow-up if a third caller appears.

**Cost** — typically 48 model calls per 24-item uncached run (one writer and one verifier each), plus one initial batch screening call and one per uncached refill; at most two writer/verifier attempts per candidate before run-local replacement. Prefetch hides work behind answering and previously verified choices are reused. Logged as `level-test llm` with item id, attempts and
latency so `/chatgpt` cost is observable.

## Data model

```ts
// packages/shared/src/level-test.ts

export interface LevelTestBandCount {
  value: string;      // "A1", "3", "7-9"
  label: string;      // localized by the client, never stored
  numeric: number;    // 1..7
  count: number;      // headwords in this band
  cumulative: number; // headwords at this band and below
}

export interface LevelTestItem {
  id: string;          // `${band}:${head}`
  head: string;
  band: number;        // 1..7
  pos?: string;
  pronunciation?: string;
  entryId?: string;
  dictId?: string;
  choices?: { id: string; text: string }[];  // 4, shuffled; 3 confounds + the key
  correctChoiceId?: string;
}

export interface LevelTestResponse {
  itemId: string;
  head: string;
  band: number;
  correct: boolean;
  choiceId: string;
  elapsedMs: number;
  answeredAt: string;
}

export interface LevelTestResult {
  engine: 'level-test-2pl-v1';
  l2: string;
  scale: string;          // 'cefr' | 'hsk_2025' | 'hsk_2010'
  scaleVersion?: string;  // 'cov-2026-12' for banded languages
  theta: number;
  se: number;             // posterior SD
  level: number;          // 1..7
  levelLow: number;       // 1..7 inclusive
  levelHigh: number;
  bands: { numeric: number; items: number; correct: number; p: number }[];
  answered: number;       // 24 unless the run ended early on pool exhaustion or a quit
  startedAt: string;
  completedAt: string;
  durationMs: number;
}
```

Storage keys (device-local, D8):

| Key | Contents |
|---|---|
| `zthLevelTest:<l2>:run` | the in-progress run (items, responses, posterior summary) |
| `zthLevelTest:<l2>:history` | last 20 `LevelTestResult`, newest first |
| `zthLevelTestExposure:<l2>` | `{ head: testedAt }[]`, pruned at 180 days, capped at 2 000 |
| `zthLevelTestChoices` | the verified choice cache (D6), keyed per item, up to 400 |

`LevelTestResult` holds no PII — heads tested are vocabulary, not identity — which is what makes
the sign-out row above acceptable rather than a leak.

## API

One new Flask endpoint, alongside `/dictionary/word-list` and reusing its index and
`_attach_entries`:

```
GET /dictionary/level-test/items
    ?l2=zh & scale=hsk_2025 & bands=3,4,5 & perBand=2
    & exclude=head1,head2,… (≤400) & l1=en & seed=<run-id>
```

Response:

```json
{
  "available": true,
  "l2": "zh", "scale": "hsk_2025",
  "bands": [ { "value": "1", "numeric": 1, "count": 300, "cumulative": 300 }, … ],
  "items": [ { "head": "安逸", "numeric": 4, "pos": "adjective",
               "pronunciation": "ānyì", "entry": { … } } ]
}
```

- **Sampling is server-side** because the client cannot page through 10 000 rows per band; the
  endpoint draws `perBand` heads per requested band, uniformly at random with the `seed`, minus
  `exclude`, and returns the full entry so the client can build the question without a second
  lookup.
- `bands` carries the per-band counts and the cumulative ladder, so the client can label the
  strip and pick its next band without a second call. The endpoint names a band `numeric`, matching
  `/dictionary/word-list` and `ProficiencyLevel`; the client maps it to `LevelTestItem.band`.
- No new endpoint for confounds: choose calls `/chatgpt` as Review does.
- `available: false` for an L2 without a level index, mirroring `/dictionary/word-list`.

The endpoint is added to `packages/api-client` as `dictionary.levelTestItems(...)`, typed by the
shared interface above.

## Routes, components, files

| Piece | Path |
|---|---|
| Route (web) | `apps/web/src/app/[l1]/[l2]/level-test/page.tsx` |
| Level step (web) | `apps/web/src/components/level-setup.tsx`, used by `apps/web/src/app/(public)/language-select/language-select-flow.tsx` (onboarding, step 2) and `apps/web/src/app/[l1]/[l2]/level-setup/page.tsx` (after switching) |
| Nav entry | `apps/web/src/components/layout/header.tsx` — Study group, `title.level_test`, gated on `supportsLevelTest` |
| Intro / start screen | `apps/web/src/components/level-test/level-test-intro.tsx` |
| Item card | `apps/web/src/components/level-test/level-test-item.tsx` |
| Result | `apps/web/src/components/level-test/level-test-result.tsx` |
| Engine hook | `apps/web/src/hooks/use-level-test.ts` (delegates to the shared engine) |
| Engine | `packages/utils/src/level-test.ts` — pure: selection, posterior, classification |
| Prompt + validator | `packages/utils/src/level-test-choices.ts` |
| Choice manager | `packages/utils/src/level-test-manager.ts` |
| Types + gate | `packages/shared/src/level-test.ts` (`supportsLevelTest` uses `supportsWordList` but excludes `lzh`) |
| Mobile screens | `apps/mobile/app/(tabs)/(vocab)/level-test.tsx` (one file — all four phases: intro, running/item, result, paused/error), `apps/mobile/app/level-setup.tsx` |
| Level step (mobile) | `apps/mobile/components/settings/LevelPicker.tsx`, used by `select-language.tsx`, `level-setup.tsx` and the profile |
| Mobile components | *none* — the mobile port renders each phase inline in the screen above; there is no `apps/mobile/components/level-test/` directory |
| Mobile nav | `packages/shared/src/nav.ts` (shared registry, ADR-0060) rendered by `HamburgerDrawer.tsx` (phones) and `NavBar.tsx` (≥768) + `(vocab)/_layout.tsx` |
| Endpoint | `zerotohero-python-server/routes/word_list.py` (same blueprint, same index) |
| Tests | `packages/utils/src/level-test.test.ts`, `level-test-choices.test.ts`, `apps/web/src/hooks/use-level-test.test.tsx` (start → item → answer), `zerotohero-python-server/test_level_test.py` |

The nav entry sits next to Word List: both answer "what vocabulary belongs to my level", one by
browsing and one by testing. **Where the offer lives** (2026-12-05, after the first live runs):

| Surface | What |
|---|---|
| Study nav (web) / drawer (mobile) | the test itself |
| Profile, under the level picker | "Not sure? Test my level" |
| **Onboarding**, step 2 after choosing languages | a level picker + the same test link, asked only when this L2 has no level yet |
| **Switching** to an L2 with no level (web switcher, mobile switcher) | the same level step, then explore |

The Word List header link was **removed** on 2026-12-05: the Study menu already offers the test on
the page it appears on (`level_test.cta_from_word_list` went with it), and two different wordings
for one offer read as two different features. The level step is deliberately not only onboarding —
switching languages is the other moment a level is missing, and every difficulty surface reads it.

## Simulation — the numbers this spec claims

Before writing any UI, the engine was simulated (θ ~ N(0, 1.7), the start band taken as a
self-report within one level of truth, responses generated with a *true* per-item difficulty of
`b_L + N(0, 1)` — i.e. the frequency noise the real items will have — and scored by the engine
above with prior SD 1.5 and the 5-per-band cap). The figures below are what the spec promises;
Phase 1's tests must reproduce them within ±3 points.

| n | SE (mean) | exact level | within ±1 | 90 % interval coverage |
|---|---|---|---|---|
| 12 | 0.79 | 60 % | 98.6 % | 92.5 % |
| **24** | **0.66** | **62 %** | **99.3 %** | **91.8 %** |
| 30 | 0.65 | 64 % | 99.6 % | 91.5 % |
| 48 | 0.50 | 70 % | 99.9 % | 90.0 % |

Four things this table settles:

1. **±1 level is the product promise, not the exact label.** Three learners in five land exactly
   on their level; 99 % land within one. The UI is written to make the interval, not the point,
   the claim ("B2, probably B1–B2").
2. **The length buys the interval, not the label.** 12 items already name the same level 60 % of
   the time — the extra 12 are bought to halve the chance of being *two* levels off and to narrow
   the sentence's uncertainty, which is the honest reading of the numbers and the reason a
   "quick 12" was not shipped as a second product (D1).
3. **More items stop paying.** Doubling to 48 buys 8 points of exactness for twice the sitting,
   because the binding constraint is the band→difficulty noise (r² = .09), not test length. That
   is the measured case for stopping at 24 instead of 40+.
4. **The interval is calibrated** (90–92 % coverage for a nominal 90 %), which is the right
   direction for a placement test: conservative, not flattering.

Phase 1 must also pin the guardrail that keeps this honest: **no vocabulary-size number is
computed or rendered anywhere** — the estimator has no size function at all (D5).

## States

| State | What the learner sees |
|---|---|
| **Loading** | Skeleton card: headword bar + four option bars. The first items are fetched in one call before the intro dismisses. |
| **Generating** | The 4 options are being written: three shimmering bars and `level_test.generating` ("Writing the choices…"), with a progress bar for the item. Prefetch keeps this under ~300 ms on a warm cache. |
| **Error (item)** | `review.test_error`-style box with **Retry** and **Skip item**, plus the small **Diagnostic** disclosure SPEC-066 uses (head, attempts, prompt, raw response, error) and a Copy action. A skipped item is replaced, not counted. |
| **Paused** | 3 consecutive generation failures → `level_test.generation_paused` with Retry; answers so far are kept. |
| **Empty (no level data)** | The route 404s, like `/word-list` and `/grammar` — no empty state to design. |
| **Offline** | The test needs the item endpoint and `/chatgpt`, so it cannot run offline: the intro says so (`level_test.offline`) and **Start** is disabled. A run that loses the network mid-way pauses and resumes when it returns (D6). |
| **Insufficient items** | `level_test.not_enough_items` (fewer than 12 possible) with a link to Word List. |
| **Resume** | `level_test.resume_prompt` with Continue / Start over, showing how many of 24 are answered. |

## i18n

27 new keys, all 18 locales, `level_test.*` + `title.level_test` + `level_setup.title` (English
**Level Test**, **What's your level?**;
zh-Hans 水平测试, ja レベルテスト, de Einstufungstest, …). The full list is in the Phase 3
work item; the ones with format arguments are:

| Key | Argument | Note |
|---|---|---|
| `level_test.choose_prompt` | `{word}` | app-owned question text |
| `level_test.result_level` | `{level}` | level label already localized by `formatNumericLevel` |
| `level_test.result_range` | `{low}`, `{high}` | both labels, never a bare number |
| `level_test.range_note` | — | "Nine times out of ten, your true level is inside that range." |
| `level_test.show_answers` / `hide_answers` | — | the review toggle |
| `level_test.answer_chosen` / `answer_key` | — | the review rows |
| `level_test.progress` | `{current}`, `{total}` | 24 |
| `level_test.measured_on` | `{count}` | ICU plural |

No L2 content is a key: headwords and definitions are data. No hardcoded English anywhere
(AGENTS.md § i18n); regenerate `packages/shared/locales/*.json` from `translations.csv`.

## Accessibility & input

- **Keyboard (web):** `1`–`4` answer the item, `Esc` opens the quit guard. The keys are listed in
  a hint line until the first answer.
- **Screen readers:** the option list is a `radiogroup` with the headword as its label; the band
  strip is a `list` with each band's strength in its accessible name; the result headline is a
  heading, and the interval is read as part of it.
- **Targets:** ≥ 44 px, options full-width with ≥ 12 px separation (no accidental double taps).
- **Motion:** no confetti, no count-up; a bar that fills respects `prefers-reduced-motion`.
- **Text scale:** the option list and the headword wrap; no fixed-height cards (mobile Dynamic
  Type up to 200 % must not clip a definition).
- **Contrast:** the view/result UI uses semantic tokens (`bg-primary` for active bars and
  progress, `bg-muted-foreground/40` for inactive bars, `text-foreground` /
  `text-muted-foreground`, `border-border`, `bg-card`); it no longer uses
  `LEVEL_HEX_COLORS`. Level badges elsewhere use the semantic `level1`–`level7` tokens
  (SPEC-142; see ADR-0011 § Level badge palette).

## Performance & cost

| Path | Budget |
|---|---|
| Intro → first item | < 1.5 s warm, < 4 s cold (one endpoint call) |
| Item → next item | < 100 ms when the outcome-invariant next candidate was prefetched; otherwise model generation takes time |
| Confounds | Typically 48 `/chatgpt` calls for 24 uncached verified questions (writer + verifier); do not generate choices for unused pool candidates |
| Run | 24 × ~8–10 s ≈ 3.5–4 min |
| Endpoint | Up to 35 candidates in one call (7 bands × `perBand=5`); refill only on selected-band shortage; each row carries its entry, so no N+1 |

## Testing

| Level | What is pinned |
|---|---|
| Engine (unit) | Posterior updates; classification and the boundary rule; band cap and exhaustion; a 1 200-learner simulation reproducing § *Simulation* within ±3 points (seeded RNG, fixed expectations); **no size function exists** |
| Choices (unit) | Every validation rejection path; retry carries the reason; length guard; no duplicate/stem distractors; the correct option is always the entry's definition |
| Manager (unit) | Single-flight ordering; cache TTL; prefetch cancels on item change; one-shot retry |
| Endpoint (pytest) | Sampling respects `bands`, `perBand`, `exclude`, `seed`; counts and cumulative ladder match the index; `available: false`; no N+1 (entry attached) |
| Web and mobile (hook/component) | Intro → adaptive 24 answers → result; enforce per-band cap, reselect after every answer, targeted refill, legacy resume and verified-current snapshot; a failed generation replaces the item; apply level calls `setLevel`; resume; offline start is refused; keyboard path |
| Mobile (lib) | The mobile storage layer (exposure pruning, cooldown, history cap) — the screen itself is covered by the manual device run below |
| Manual | One full run on web and on a device, against a mental model of the learner's real level; screenshot the result card |

`npx turbo typecheck` and `npm run build:check -w apps/web` gate every phase (AGENTS.md §
Commands; no production build in this work).

## Phases

| Phase | Work | Gate |
|---|---|---|
| **0** | This spec, its README/ROADMAP rows, and the decisions D1–D10 | reviewed |
| **1** | `packages/shared/src/level-test.ts` types + `packages/utils/src/level-test.ts` engine + the simulation test | simulation table reproduced; typecheck |
| **2** | `/dictionary/level-test/items` in `word_list.py` + `api-client` method + pytest | endpoint tests; cached index reused; no N+1 |
| **3** | Web: route, intro, item card, result, cooldown/exposure, apply-level, i18n keys, keyboard | component tests; `build:check`; one live run |
| **4** | Mobile parity from the web files, rule for rule (participation, resume, Dynamic Type, the offline refusal) | component tests; one device run |
| **5** | Profile and Word List entry points; result history and the last-tested date on the profile | flows verified both platforms |

The 62 % exact-level figure is a ceiling of this design, not of the test's effort: only calibrated
item difficulties would move it, and calibration needs a response sample this spec deliberately
does not collect (D8). That work is not planned here.

## Acceptance criteria

1. A Chinese learner and a French learner can each start a test from Study → Level Test, answer
   24 items, and receive a level 1–7 rendered in the app's own scale labels with a 90 % interval.
   Every item is a 4-option definition choice; there is no second answer format.
2. Every result states its interval; a single level is shown as one label **only** when
   the interval lies inside one band; a straddling interval shows both labels.
3. Every completed result reports θ, its posterior SD, a level, the level interval and the
   bounded count; `answered` is 24 unless the run ended early on pool exhaustion or a quit.
4. No self-reported level, no "not counted" item and no partial-measurement state exists: the
   result's interval is derived from every answered item.
5. **No vocabulary-size number and no coverage percentage is computed or rendered anywhere** —
   the result is the level, its 90 % interval, the band strip and the answered count.
5b. "Show answers" lists every answered word with the chosen option and the key; the provenance
   line contains no version id or date, and the confidence is stated in words.
6. "Use this level" is the only path that writes `progress[l2].level`; nothing writes it
   automatically; the button is inert when the level already matches.
7. Items come only from the level index, are single-token dictionary headwords with an L1
   definition, exclude the learner's saved words and the last 180 days' exposure, and never
   repeat within a run.
8. All choices are model-phrased, validated client-side for length and duplicates, and independently semantically checked against the authoritative dictionary definition. The writer and verifier may retry **once** with the
   rejection reason, and the item is replaced on failure — there is no programmatic fallback.
9. A retake can be started at any time; no cooldown is enforced and no countdown is shown.
9b. Onboarding asks for the level once, after the language pair and only when that L2 has none;
   switching to an L2 with no level shows the same step. The Word List header shows no test link.
10. The run survives a tab close or app background and resumes; the quit guard asks first.
11. Every string is a `level_test.*` key present in all 18 locales; no hardcoded English.
12. The result is fully operable by keyboard and by screen reader on web; the item card survives
    200 % Dynamic Type on mobile.
13. `npx turbo typecheck`, `npm run build:check -w apps/web`, the package/unit tests and the
    endpoint pytest all pass.
14. The § *Simulation* table is reproduced by the Phase 1 test within ±3 points.

## Implementation status (2026-12-05)

| Phase | State | Where |
|---|---|---|
| 1 — types + engine | ✅ | `packages/shared/src/level-test.ts`, `packages/utils/src/level-test.ts`, 16 tests including the 1 200-learner simulation |
| 2 — endpoint | ✅ | `GET /dictionary/level-test/items` in `zerotohero-python-server/routes/word_list.py`, `test_level_test.py`, `useDictionary().levelTestItems()` |
| 3 — web | ✅ | `/[l1]/[l2]/level-test`, nav item, profile and Word List entry points, 31 i18n keys |
| 4 — mobile | ✅ | `(tabs)/(vocab)/level-test`, drawer item, profile and Word List entry points |
| 5 — entries + history | ✅ | profile and Word List links on both platforms; history and cooldown from device storage |
| Live pass | ✅ | run 2026-12-05 against the running server: the endpoint served zh/fr/de/ja blocks, and confound generation produced valid items for an English L1 (fr), a Chinese L1 (fr) and a Chinese L1 (zh) |
| Device run | ⬜ | one full run on a device, including Dynamic Type 200 % |

Three implementation notes belong here rather than in the body:

1. **The non-English key path is live.** For the 17 non-English interface languages the model
   renders the key, as recorded in § *Confound generation*. An English run uses the entry's own
   definition, so the two paths coexist in the same build; a run never mixes them.
2. **Backend tests cannot collect in this working copy.** `routes/__init__.py` imports whisper,
   whose bundled torch is arm64 while the interpreter runs as x86_64, so `pytest` fails before
   reaching any test (the pre-existing `test_word_list.py` fails the same way). The level-test
   assertions were executed against the module directly (twice: after the first implementation and
   after the eligibility fix) and the file compiles; it runs wherever the suite itself runs.
3. **The live pass changed two rules.** It found cross-reference keys and "other" POS items in the
   real pools (both now rejected at the endpoint), and it found the validator rejecting valid
   two-character Chinese definitions (lengths are script-aware now). All three were fixed and
   tested before this status line was written.
4. **The retake cooldown was removed (2026-12-05).** `level_test.retake_wait` went with it; the
   result's Retake button is always available. The exposure list still keeps a retake from
   repeating the words already seen, so a second run is a fresh sample rather than a truer one.
5. **The item pool needed three more rules after a live run (2026-12-05).** Beyond the
   cross-reference filter, the endpoint now rejects form/notation descriptions anywhere in the
   definition, heads under three characters or containing digits, proper nouns, and POS
   disagreements; and it chooses the plainest sense rather than the first line of the entry.
   Those were `tete` (a verb form), `maths` (a clipping), `ku` (a letter name), `flo` (a name),
   `chapeau`/`debout` (secondary senses).
6. **The vocabulary count was withdrawn (2026-12-05).** The bounded-count estimator, its three
   strings and the result block are gone; the level and interval remain. It was the least
   defensible claim in the feature and the most confusing part of the screen.
7. **Onboarding and switching now ask for the level (2026-12-05).** Web: step 2 of
   `/language-select`, plus `/[l1]/[l2]/level-setup` reached from the switcher. Mobile: the same
   step in `select-language.tsx` and `level-setup.tsx`, triggered from the drawer switcher. Both
   read the stored level before navigating, so a language that already has one is never asked
   twice.
8. **Mobile has no component tests in this repo.** The vitest config only collects
   `apps/mobile/lib/**`, so the mobile screen is verified by the device run; its storage layer is
   plain functions the web tests' logic already covers.
9. **Mobile button labels must be `<Text>` (2026-12-11).** The mobile port passed bare strings as
   `Button` children on seven controls (Apply level, See words, Retake, Resume, Start / Start
   over, Retry, Skip). React Native's `Button` root is a `Pressable`/`View`, and a raw string child of a
   `View` renders **nothing** — every one of those buttons drew as a solid colored bar with no
   label in both themes. Each label is now `<Text className={buttonTextClass(variant)}>`, the rule
   `apps/mobile/components/ui/button.tsx` documents. An AST sweep of `apps/mobile/**/*.tsx` found no
   other `Button` with a non-`<Text>` child, so the defect was confined to this screen (the other
   white-on-primary pairs all go through `buttonTextClass`).
10. **Mobile page padding (2026-12-11).** The screen rendered flush against the app header:
    the title sat ~8 px under the header rule and, because `PageContainer` is a width cap rather
    than an inset, on a phone the full-width buttons ran edge-to-edge. All four phases now share
    `PAGE_PADDING` — 16 px top and sides, 40 px bottom scroll tail — the same `px-4 pt-4` rhythm
    the sibling vocab screens use. (On a tablet `PageContainer`'s `max-w-3xl` cap already centres
    the column; the side padding is what fixes the phone.)
11. **Responsive web page padding (2026-12-22).** On mobile Safari the web content column was
    width-capped but had no side inset, leaving progress, choices and result actions flush to the
    viewport. A common wrapper around the account-scoped Level Test view applies 16 CSS px on
    narrow screens and 24 CSS px at the existing `sm` breakpoint, before the existing centered
    max-width columns. This covers intro, active/loading, paused/error, result, past-score list
    and read-only result detail without duplicating padding or changing the button hierarchy.
    Native continues using its existing 16 dp `PAGE_PADDING` on all five screen branches. The real web route was checked in Chromium at 390, 820 and 1440 CSS px using an isolated guest saved-run fixture: intro, resumed question and progress bar, final answer/result chart and controls, history list/detail, and simulated network-error UI. Phone controls and columns were 358 px wide (16 px each side); tablet/desktop kept the 576 px question and 672 px result caps, with equal 332 px side-by-side result actions at wider widths and stacked 358 px actions on phone. No horizontal overflow; native-device/Safari-engine rendering was not separately exercised.

   

## Open questions

1. **Cognates (hybrid screening, 2026-12-22).** English-transparent heads are now *filtered*, for
   every L2 except English (§ *Item eligibility* rule 9): the entry's English gloss is compared with
   the head, and a head that is either a common English word ("technique", "option") or a close
   subsequence of its gloss ("journaliste" → journalist, "gouvernement" → government) never becomes
   an item. That closes the bridge-language inflation the first live result showed (a Chinese L1
   sitting French C1 partly on "parc", "calme", "journaliste").
   The deterministic server prefilter remains unchanged. Before adapting over the candidate pool, the shared client additionally batches uncached candidates for the learner's actual L1/L2 pair. The model judges whether a learner could readily infer a supplied meaning from recognizable spelling, pronunciation, transliteration or loanwords without actually knowing the target-language word; historical etymology alone is insufficient. The source includes the authoritative first gloss and limited alternate dictionary glosses. It identifies a concrete closest learner-language equivalent and returns an explicit indexed pass/reject for every candidate; malformed, missing or ambiguous output is retried once without server caching and otherwise pauses/retries the run. Unknown verdicts never pass. Both pass and exclusion are persisted in bounded device-local cache keyed by version, L1/L2, head, POS and hash of source glosses; candidate screening does not touch exposure/history. Initial pool and subsequent refills are screened before selection; a refill consisting only of rejected candidates is retried with those heads excluded, then other eligible bands can be tried. Limit all-transparent refills to two per band and four total per advance before using already-screened eligible candidates or pausing. A saved, already-shown question remains unchanged; unshown legacy candidates are screened on resumption. No extra model call per individual question: the existing blinded verifier additionally rejects if the correct rendered choice gives away the answer from the headword's transparent resemblance. A narrow supplementary positive signal normalizes accents, ph/f, y/i and doubled letters; for words at least four characters, within four characters of each other, reject a direct English gloss synonym or actual displayed answer token if its ordered shared letters cover at least 60% of the longer and 75% of the shorter. This is not a general translation/cognate algorithm; the independent verifier still checks uncaught clues, requiring an empty clue phrase and an explicit affirmative no-clue flag. Cached question format is bumped to verified-v4; prior history is immutable.

   Limitations of the deterministic prefilter, which the probabilistic model screen mitigates but cannot fully eliminate:
   - **It biases the other way.** Removing easy items leaves harder ones, so a cognate-rich learner
     is placed slightly *low*. Simulated ⟨sim⟩, the original effect was +0.13 of a level at a 25 %
     cognate share and +0.37 at a pessimistic 50 %; the filter trades that for a smaller, uniform
     downward bias, which is the safer direction for a placement that selects content.
   - **The deterministic spelling check only covers English.** The batched LLM screen now uses the actual language pair, including Russian and Korean transliterations; this is a probabilistic quality guard, not a calibrated L1-specific difficulty adjustment.
   False friends ("pain", "chat", "même") are filtered too, on purpose: an English reader believes
   they know them, so their difficulty is not the band's difficulty either.
   The same idea now runs on **script** for Japanese (rule 10): katakana words for an English L1,
   kanji-only words for a Chinese one. Both were live-run reports, and together they show the rule
   generalises: transparency is a property of *(L1, item)*, not of the test, so any future filter
   belongs in the same place — the item pool, selected per learner.
2. **Polysemy.** Partly addressed: the key is now the plainest sense (dictionary order, idioms
   skipped), so `tête` no longer asks about "a bright spark". It is still one sense, and a learner
   who knows a different one is marked wrong — "any listed sense counts" needs answer-capture UI
   and is deferred.

### Result history access (2026-12-22)

Expose Past scores on the Study → Level Test start/resume and completed result screens, but not while an assessment is active. Show the existing device-local saved results for the selected L2 newest first, identified by completion date/time and level. Selecting a result displays its original score, range, band chart and saved answers without applying a level, starting a retake or altering the current assessment. Back returns to the history list, then to the unchanged current screen. Show an empty state when no result is stored. Preserve the existing per-L2 twenty-result retention; do not fabricate results or introduce server sync.

## Expanded CEFR rollout (2026-12-22)

Enable the level test with the Word List for the 27 additional tracked CEFR languages in SPEC-126. Verify the existing production `/dictionary/level-test/items` endpoint without generating any AI choices: one English-L1 sample of up to five eligible items per band from all seven bands for each language. All 27 returned available with seven band rungs and at least 30 eligible items: 25 languages returned 35; Bengali returned 31 (4 Pre-A1, 2 A1, 5 each higher band); Slovenian returned 30 (1 Pre-A1, 4 A1, 5 each higher band). These are capped sample counts, not calibrated bank sizes or evidence of successful end-to-end tests. Both sparse samples exceed the 24-item baseline, but especially at the easiest bands and on retakes the eligible pool may exhaust. Keep the existing exposure and no-repeat guards; do not manufacture items or claim precision unsupported by the actual responses.

### Cross-device completed result history (2026-12-22)

Completed attempts sync to the learner's authenticated account through Flask, not directly to Supabase. Each attempt carries a stable ID (the run ID for new attempts, a deterministic fingerprint of the stored result for legacy attempts), per-L2 scope, completion time, original chart/outcome, and answered-question data. The server inserts append-only records idempotently and returns the latest 20 completed attempts per account and L2, newest first. No test is rerun, rescored, or applied as a profile level. The table uses owner-scoped RLS and account-deletion cascade.

Web localStorage / mobile AsyncStorage maintain account-scoped result caches. A completed attempt is saved locally first and sync retried on reconnect while Level Test is open, finishing another attempt, or opening History (network failure leaves cached results readable). Sync requests carry the expected authenticated account identifier to reject account-switch races; response IDs and namespaces are account-bound. New device/server and existing client results merge by attempt ID; selection of prior results remains read-only. Unowned historical device results are not automatically uploaded to whichever account next signs in: an explicit Import results from this device action associates them with the current account, once per L2, while preserving original data. Existing anonymous results remain device-local. In-progress runs and level selection remain independent of completed-result synchronization; no account's in-progress run is reattributed to another.
A pre-sync in-progress device test can be resumed explicitly using Resume test from this device when no account-scoped run exists. Copy it to the selected account scope before clearing the obsolete local run key; never silently adopt it or show a different authenticated account's run.

### Rejected questions must not stall a test (2026-12-22)

Korean band 6 candidate 제치다 exposed a long immutable English dictionary definition (roughly 75 characters). Both generated sets contained far shorter options; the length-cue validator correctly rejected them, but the model's rejected responses were cached and Retry replayed them indefinitely. Give the writer the approximate target length of the fixed English key, include measured lengths on rejection, and bypass the server cache on the automatic second generation. Retain the existing validity checks and canonical English key. A twice-rejected question is never shown or counted: persist its head as a run-local exclusion and replace it from the queue or refill, with at most three automatic replacements in one advance before pausing. A transient API failure retries the same candidate; Skip explicitly discards it and excludes it for the duration of the run. If initial item fetching failed before a run was persisted, Retry starts the fetch again. Rejected heads are not added to the learner's exposure/history. The question count, scoring and previous answers remain unchanged.

### Consistent phrasing with a verified answer key (2026-12-22)

The learner should not identify the correct option by its dictionary-style formatting: e.g. 수취인 previously showed “beneficiary, payee, receiver” among three verbose “a person who…” options. Both English and non-English L1s now use one generation request to phrase all four answer choices in the same grammatical construction, length, register and degree of precision. The supplied selected primary dictionary gloss remains authoritative, without truncating punctuation-separated senses or parenthetical qualifiers (overlong glosses are replaced rather than truncated); the writer may rephrase or translate it, never substitute a new sense, add a restriction, or omit a distinct sense. A separate blinded model verification request receives the original gloss and shuffled anonymous choices, not the proposed correct ID. Accept only if it identifies exactly one matching choice, confirms equivalent meaning including all distinct senses, consistent language/style/POS, and that every other option is definitely wrong for the headword. Its sole match must equal the writer's proposed key. Require a complete structured verdict (no guessing on malformed or unavailable validation); use the existing two-attempt/replacement budget and never display an unverified rewritten key. Deterministic length, duplication and headword guards remain, with symmetric short/long key and whole-set length checks. Version the local generation cache to prevent older unverified option sets from being reused; cache only validated questions. Existing completed test answer records, profile level and SRS records are not rewritten.

### Result action layout (2026-12-22)

On a newly completed result, group the actions directly beneath the chart: equally wide outlined See word list (BookText icon) on the left and primary Use level (checkmark) on the right at the shared small/tablet breakpoint and above; on narrower phones both stack full width in reading order. Show answers is a simple centered text/chevron disclosure with accessible expanded state and its answer rows directly below, with no surrounding card. Past scores and Retake test appear as quiet text actions together at the bottom, not as competing primary buttons. Long localized labels wrap and touch targets remain at least 44 px. The Past scores action no longer floats separately above the result, but remains reachable before starting a test. Historically selected results remain read-only with disclosure only. Applying the level, history navigation, retake and word-list routing are unchanged.

### Keep assessment controls focused (2026-12-22)

Past scores is available from the start/resume screen and the completed result screen, not from an active assessment (answering, loading/generating, or paused/error Retry/Skip). This avoids distracting the learner during test-taking. History navigation itself remains read-only; a stored resumable run is not changed by browsing past scores before resuming.

### Adaptive pool implementation (2026-12-22)

The earlier client consumed ordered six-question FIFO blocks before recalculating and could exceed the five-question band cap through adjacent-band entries. A 4,000-learner seeded comparison per scenario using the existing estimator and actual FIFO ordering found within-one-level accuracy of 99.5% vs 99.2% for near-correct priors, 91.1% vs 93.7% for arbitrary start levels, 41.7% vs 74.8% for a Pre-A1 learner starting at C1, and 65.2% vs 84.3% for a C2 learner starting at A1 (FIFO vs per-answer adaptive pool). Pure guessers starting at C1 landed at Pre-A1/A1 in 60.0% vs 93.0% of simulations. This supports faster adaptation without altering scoring or the prior; extreme starting-level errors still impair calibration. The local Russian endpoint served 35 candidates in roughly 0.33–0.38 s (47 KB) versus six in 0.15–0.19 s (9 KB). The pool eliminates typical repeat dictionary fetches, not model verification calls.

## Chinese level-label consistency (2026-12-22)

Chinese and Literary Chinese numeric level 7 always displays **HSK 7-9**, including level-test result titles, interval, past scores, answer review, actions, and the compact chart label `7-9`. The learner's stored level remains integer 7, and historical results retain their original scale, ladder band values, scoring, and provenance. The 2010 syllabus still has only six levels: the display fallback comes from the 2025 scale and does not invent a seventh 2010 roster or exam. Other languages keep their own current labels, including CEFR C2 and the Japanese level-7 CEFR fallback.

### Hybrid cognate screen live check (2026-12-22)

An initial evidence-grounded prompt excluded 12 of 24 reported Spanish heads, including aplicar, grandioso, recientemente, investigador, asfixiar, preciosidad, fotocopia, sexo, batalla and calidad. After strengthening evidence language validation, repeated model-only runs excluded 9–10, consistently retaining the core non-cognate controls, but sometimes missing batalla/destinatario and excluding borderline items like rastreador. A seeded 35-head Spanish endpoint holdout completed in one or two batch requests (typically around one second per request); repeated runs excluded 12–17, with some borderline cognates or overly broad derivatives and some missed obvious cognates. Cached re-screening used zero additional model requests. Russian restaurant/computer/football loanwords and Korean 아이스크림/컴퓨터/택시/커피 were excluded consistently; Russian мэр was caught in some runs, missed in others. All seven available Russian/Korean non-cognate controls were retained. The stricter verifier sometimes identified asfixiar/asphyxiate but inconsistently marked the clue flag; the narrow deterministic actual-answer guard now catches that example and batalla/battle. French→Spanish classification varied across runs, confirming that pair-specific screening is not guaranteed. The last full hybrid run rejected 10/24 reported Spanish heads (including asfixiar, preciosidad, batalla and destinatario but retaining calidad), 10/35 held-out candidates in one batch, all eight Russian/Korean loans (including мэр), and retained all seven available cross-script controls. The actual-option guard rejected asfixiar in one writer call, before needing the verifier. These are sample observations, not a population-wide false-positive estimate or promise of perfect detection. Cache is per device/browser, shared across that device’s learner tests but contains no learner responses or account records. Existing backend prompt cache may also serve an identical batch; no new server per-item cache or database migration.

### Norwegian route compatibility (2026-12-22)

SPEC-124 defines `no` → `nb` for lexical data only. The same seven-band Bokmål Word List supplies Norwegian Level Test candidates, with existing `nb` compatibility. Keep `no` in test attempts, exposure, progress, routes and history. The alias does not relabel prior results or merge accounts' language histories.

### Literary Chinese assessment exception (2026-12-22)

Retain Literary Chinese CEDICT lookup, HSK reference Word List, level selection and existing saved/test history, but disable new Level Tests: the modern-Mandarin HSK vocabulary rosters do not establish a valid historical-language placement. The `supportsLevelTest` gate, not the Word List gate, controls all entry points. Direct `/dictionary/level-test/items` requests for `lzh` (including locale suffixes) return `available: false`, empty bands and no items. Existing history sync/storage remain unchanged. Modern Chinese (`zh` and its script variants) continues to support HSK tests.

### Partial-screen recovery (2026-12-23)

Two French live pools each returned all 35 indexed verdicts, yet the entire batch was rejected twice: English has borrowed forms with the same spelling as French (e.g. plume, disposition, tableau, habitation), and the evidence string could repeat the head even when the first English gloss used a different synonym. The English evidence sanity check therefore over-invalidated the whole pool. Validate verdicts individually: keep a structurally valid, unambiguous decision, never trust duplicate IDs, missing or malformed rows, copied unsupported heads or incorrect-script evidence as a pass, and retry only unresolved indices once with fresh model output. Reindex the retry subset to prevent mapping a verdict to another item. If a few rows remain unresolved, omit those candidates for this run (not a durable cognate decision); retain and cache confirmed passes/rejections only. If no candidate in the entire batch has a usable verdict, surface a retryable screening error rather than treating unknown words as safe. Existing adaptive refill and failure bounds remain unchanged. Confirmed cognate rejections and the narrow deterministic positive clue guard still apply, including on ambiguous model rows with independently recognizable direct English glosses.

**Live smoke after recovery:** exact 35 non-experimental targets, one fully generated and independently verified first item each (English L1 except English L2 with Spanish L1), plus two additional French seeds, using actual local dictionary/model endpoints and current adaptive initial-band selection. All 37 passed; the 35-language median was 2.50 s, range 2.08–4.70 s including endpoint, screening, generation and verification, on this local concurrent run. The two failing French seeds recovered to sœur (3.23 s) and laver (3.47 s); ordinary French sample derrière (2.89 s). This is a smoke test, not exhaustive per-band or production-user validation. Exact pre-hybrid verified-v3 generation also passed 3/3 French seeds locally and 3/3 directly against the production API; the external user report on old web could not be reproduced, so do not attribute it to the new-screen issue without logs.

| Target | Verified first item | Wall time (s) | Model calls |
|---|---|---:|---:|
| ar | دولي | 4.70 | 6 |
| bg | сър | 2.92 | 3 |
| ca | darrere | 2.28 | 3 |
| cs | hodiny | 2.44 | 3 |
| da | blandt | 2.11 | 3 |
| de | gelingen | 2.83 | 4 |
| el | σκέψη | 2.47 | 3 |
| en | letter | 3.49 | 4 |
| es | edificio | 2.46 | 3 |
| fa | جای | 2.31 | 3 |
| fi | ampua | 2.62 | 3 |
| fr | derrière | 2.89 | 4 |
| hu | lépés | 2.50 | 3 |
| id | harga | 2.36 | 3 |
| is | handa | 2.08 | 3 |
| it | noto | 2.44 | 3 |
| ja | 比べる | 2.12 | 3 |
| ko | 돌리다 | 2.21 | 3 |
| lt | kartas | 2.08 | 3 |
| lv | atcerēties | 2.40 | 3 |
| mk | приказна | 2.24 | 3 |
| ms | oleh | 2.53 | 3 |
| nb | nevne | 2.58 | 3 |
| nl | naartoe | 2.90 | 3 |
| pl | obraz | 2.69 | 3 |
| pt | mentir | 2.72 | 3 |
| ro | supăra | 2.58 | 3 |
| ru | выбирать | 2.67 | 3 |
| sk | nájsť | 2.30 | 3 |
| sl | tam | 2.45 | 3 |
| sv | sanning | 2.74 | 3 |
| tr | sanmak | 2.71 | 3 |
| uk | право | 2.71 | 3 |
| vi | hãy | 3.29 | 3 |
| zh | 洗衣机 | 2.34 | 3 |

The actual picker code `no` was also smoke-tested against the running backend alias (not only canonical `nb`): 35 candidates, 26 passed screening, verified first question **bein**, 2.35 s and three model calls. Both `no` and `nb` returned an available ladder; `lzh` returned unavailable with zero test items, confirming the running local Flask includes the latest backend gates.

### Full local browser E2E harness

`scripts/level-test-browser-smoke.py` is an opt-in, live Playwright test, not part of the normal unit test suite. With local web running at `http://localhost:3000`, Flask at port 5001, and Python Playwright plus Chromium installed, run from the repository root:

```sh
python3 scripts/level-test-browser-smoke.py --concurrency 4 --output /tmp/level-test-browser-results.jsonl
```

It enumerates the non-experimental vocabulary-test picker codes (including actual Norwegian `no`), creates a separate guest browser context for each, refuses non-local dictionary/model requests, and uses the actual UI's radio controls rather than mocking responses. Each run checks four nonempty, distinct choice texts, progress 1 through 24, 24 distinct words, the result heading and measured count, and exact 24-word review; it then reopens Past scores and verifies the same result and review. It neither signs into a real account nor applies a level. A rotating choice index simulates arbitrary responses; this is a completion/recovery test, not an estimate of learner ability. A genuine application error triggers at most two actual Retry clicks per question and is recorded separately. JSONL records per-question timings, local test network outcomes and app console messages, with guest-only failure screenshots/state for investigation; a completed result is distinguishable from history-only failures. Real model calls are incurred, so run deliberately, optionally with `--languages fr,no` first.

**Actual local full run:** web build `6ae93d9cf`, local Flask, isolated Chromium guest sessions, five concurrent contexts. All 35 picker routes reached their result after all 24 answers (840 answered items); all 840 had four distinct choices and 24 distinct heads per attempt, and all completed result reviews contained 24 corresponding answer rows. Median time to the final UI answer was 51.87 s (45.36–92.75 s). No question-24 generation/answer/result error reproduced. One recoverable Catalan Q6 transport timeout (camí, “signal is aborted without reason”) was repaired by clicking Retry and the attempt completed. All other runs finished without an explicit UI retry. The initial five runs hit a test-harness consent-banner interception only when attempting the Past scores button after the completed review; they were not regenerated. After correcting consent dismissal, all 30 remaining runs successfully reopened Past scores and verified the corresponding complete 24-answer review, including French and actual Norwegian picker `no`. These are full live guest browser runs, not signed-in account synchronization or exhaustive combinations of prior level/answers. Diagnostic logs counted 934 writer, 865 verifier, 127 screening responses, 126 dictionary requests and one aborted request in the 35 completed runs; no HTTP error responses. These counts are not total billing usage (pilot and interrupted partial setup runs are not included). No real user's history was touched.

| Picker target | Completed answers | Final answer at (s) | Past scores reopened | Explicit retry |
|---|---:|---:|---|---:|
| ar | 24 | 75.77 | Not checked (consent overlay) | 0 |
| bg | 24 | 66.27 | Not checked (consent overlay) | 0 |
| ca | 24 | 92.75 | Not checked (consent overlay) | 1 |
| cs | 24 | 73.04 | Not checked (consent overlay) | 0 |
| da | 24 | 68.37 | Not checked (consent overlay) | 0 |
| de | 24 | 53.37 | Yes | 0 |
| el | 24 | 51.32 | Yes | 0 |
| en | 24 | 58.35 | Yes | 0 |
| es | 24 | 55.80 | Yes | 0 |
| fa | 24 | 52.82 | Yes | 0 |
| fi | 24 | 50.76 | Yes | 0 |
| fr | 24 | 59.84 | Yes | 0 |
| hu | 24 | 48.27 | Yes | 0 |
| id | 24 | 52.31 | Yes | 0 |
| is | 24 | 50.22 | Yes | 0 |
| it | 24 | 55.32 | Yes | 0 |
| ja | 24 | 46.31 | Yes | 0 |
| ko | 24 | 49.84 | Yes | 0 |
| lt | 24 | 45.66 | Yes | 0 |
| lv | 24 | 47.74 | Yes | 0 |
| mk | 24 | 47.21 | Yes | 0 |
| ms | 24 | 47.85 | Yes | 0 |
| nl | 24 | 51.74 | Yes | 0 |
| no | 24 | 56.84 | Yes | 0 |
| pl | 24 | 50.80 | Yes | 0 |
| pt | 24 | 55.33 | Yes | 0 |
| ro | 24 | 51.87 | Yes | 0 |
| ru | 24 | 56.23 | Yes | 0 |
| sk | 24 | 47.81 | Yes | 0 |
| sl | 24 | 48.27 | Yes | 0 |
| sv | 24 | 56.13 | Yes | 0 |
| tr | 24 | 47.99 | Yes | 0 |
| uk | 24 | 51.94 | Yes | 0 |
| vi | 24 | 45.36 | Yes | 0 |
| zh | 24 | 50.50 | Yes | 0 |
