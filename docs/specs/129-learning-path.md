# SPEC-129: Learning Path — the route map, the HSK scale switch and "you are here"

## Metadata

- **Spec ID**: SPEC-129
- **Feature**: Study → Learning Path — a vertical "train route" of the seven proficiency
  stops. Each stop shows only the study activities (time investment, vocabulary &
  syntax, input, conversation) and its milestone — no phrasebook, course, video,
  iTalki or resource cards. Chinese gets an HSK 2025 / HSK 2010 switch; the
  learner's current stop pulses as "you are here".
- **Status**: implemented (2026-12-05; web and mobile; exams moved into code the same day; a live visual pass is open)
- **Created**: 2026-12-05
- **ROADMAP Phase**: Phase 5 — Content Features (Study)
- **See also**:
  - [SPEC-119 — Grammar Browser](119-grammar-browser.md) — the HSK 2025 / HSK 2010
    scale-pill pattern (query-string state, one scale at a time, 2025 default) this
    spec reuses.
  - [SPEC-126 — Word List](126-word-list.md) — the same scale switch, the HSK
    level bands (`7-9`), and the "Study" surface family.
  - [SPEC-127 — Vocabulary Level Test](127-vocabulary-level-test.md) and
    [SPEC-128 — Onboarding & Level Setup](128-onboarding-and-level-setup.md) — the
    `progress[l2].level` value (1–7) that drives the pulse, and the level picker
    the empty state links to.
  - [SPEC-071 — Classic Route Redirect Adapter](071-classic-route-redirect-adapter.md) —
    `/learning-path` is currently a Classic-only redirect; this spec removes that
    row (a web equivalent now exists).
  - [ADR-0051 — The `[l1]/[l2]` app shell is static](../adr/0051-cacheable-app-shell.md) —
    why the page is a client component: the shell stays static and the level
    comes from the client; exam names are code constants.
  - `zerotohero-nuxt/pages/_l1/_l2/learning-path.vue`,
    `zerotohero-nuxt/lib/utils/language-levels.js`,
    `zerotohero-nuxt/static/data/languages/hours.csv.txt` — the Classic
    implementation and the two data tables this spec ports.
  - **Hours methodology**: Red & North (2016), Jackson & Kaplan (1999), Vandergrift
    (2006) — see § *How the hours were estimated*.

## Overview

Every other Study surface answers a narrow question: what does this word mean, which
words are at this level, what grammar is in this syllabus. None of them answers the
question a learner actually asks before starting: **what does the whole road look
like, and where am I on it?**

This spec adds **Study → Learning Path**: one page per language pair showing the
seven proficiency stops as a vertical route, in the same visual language as Classic's
"train route map" — a coloured rail, a dot per stop, level-coloured segments.

The page deliberately shows **only the plan**, not a catalogue:

```
●  Beginner I — HSK 1 (2025)
│  Time investment: 50–200 hours
│  Vocabulary & Syntax: ≈50 hours
│  Input by Audio & Text: ≈25 hours
│  Conversation Practice: ≈25 hours
│  🏆 Milestone: Pass the Chinese Proficiency Test (HSK) Level 1 (2025) exam
│
◉  Beginner II — HSK 2 (2025)      ← pulses when this is the learner's level
│  ...
```

Every hour figure is an estimate: each stop's time investment and the total are shown
as ranges, and the activity split carries `≈` (D8).

Chinese learners can switch the syllabus the labels are drawn from — **HSK 2025**
(levels 1–6 plus the advanced `7-9` band) or **HSK 2010** (levels 1–6, with the
seventh stop shown as C2). The switch changes the labels and the milestones,
not the time estimate (see D3 and § *How the hours were estimated*).

The learner's own stop — `progress[l2].level`, the same 1–7 value every difficulty
surface reads — is marked by a pulsing halo and a "You are here" label, with a
non-animated fallback for reduced-motion users.

## What Classic does, and what this keeps

Reference: `zerotohero-nuxt/pages/_l1/_l2/learning-path.vue`.

| Aspect | Classic | This spec |
|---|---|---|
| Route | `/{l1}/{l2}/learning-path` | the same URL, now a web + mobile page |
| Stops | 7 (`LEVELS` 1–7) | 7, from the same scale registry |
| Stop title | `{category} ({exam}*) level`, links to level-filtered media | `{category} — {exam label}`, plain text (no card/link) |
| Hours | `l2.hours` from the Directus-era languages table, loaded from `hours.csv.txt` | a shared FSI-derived table, shown as ranges (§ *Data sources*, D8) |
| Activity rows | time investment, vocabulary & syntax, input, conversation | kept — these are the page |
| Cards | phrasebooks, courses, "watch videos", iTalki, books, resources | **removed** |
| Exams | Directus `exams` fetch at runtime; `level: "all"` rows repeat at every stop | shared code table (offline), i18n name keys, exact-level entries |
| HSK scale | none — Chinese level 7 always read "7-9" | HSK 2025 / HSK 2010 pills, year in the label |
| Current level | none | pulsing "you are here" dot |
| Hero image | per-language background image + flag | no hero; a title line only |

The cards are removed on purpose. They mixed a curriculum plan with affiliate and
product placements, so the page read as a storefront. This surface is the plan; the
dictionary, grammar browser, word list and explore page already exist for browsing.

## Follow-up amendment — recorded study effort (2026-12-27)

[SPEC-157](157-study-time-intervals.md) adds a small, separate current-L2
summary next to the existing language-specific estimated total investment.
Show measured V3 learning time, labeled legacy estimate where available, and
access to the measured-time detail. This is historical effort, not a
proficiency measure. Keep the plan's estimate, syllabus-specific labels,
seven stops and selected-level marker as defined below. Do not subtract
actual hours from the estimated time to mastery, display percent fluent,
allocate actual time to a level without evidence, or promote the learner
automatically. This scoped amendment allows the new internal detail link;
the non-goals against resource cards, affiliate placements and stop
completion tracking remain in force. See [the illustrative SVG](assets/study-time-learning-path.svg).

## Non-goals

- **No cards, links or affiliate placements.** No phrasebooks, courses, videos,
  iTalki, books, or "resources". The only external link is the milestone's exam.
- **No completion tracking.** The route does not record which stops are finished;
  "passed" is derived from the learner's level, not stored.
- **No per-scale hours.** HSK 2025 and HSK 2010 share one time model (D3); the
  syllabus switch does not re-estimate study time.
- **No DB dependency for exams.** Milestones are code constants; the `exams`
  table stays for Classic and is not read here.
- **No `level: "all"` exams.** They would repeat at every stop; the code table is
  keyed by exact stop level.
- **No changes to the level itself.** The page reads `progress[l2].level`; setting it
  stays on the level picker / Level Test.

## User stories

- As a learner, I want to see the whole road from beginner to mastery, so I know what
  I am committing to before I start.
- As a Chinese learner, I want to choose the HSK syllabus I am following (2025 or
  2010), so the level names and milestones match my exam.
- As a learner with a level set, I want the map to show where I am, so the plan feels
  like progress rather than a list.
- As a learner without a level, I want to be told why the map has no marker and where
  to set my level.
- As a mobile learner, I want the same map in the drawer, so I can check the road
  from my phone.

## Decisions

### D1 — Seven stops for every scale; Chinese level 7 displays HSK 7-9

The app's proficiency scale is 1–7 everywhere (level picker, Level Test, video
filter), so the route is always seven stops. For Chinese under HSK 2010 the seventh
stop has no 2010 HSK label and uses the newer **HSK 7-9 (2025)** display label via
`getLevelLabelWithFallback(7, 'hsk_2010')` — exactly what `LanguageLevelSelect`
shows for level 7. It still has no 2010 milestone, because HSK 2010 has no level 7
exam.

Under HSK 2025 the seventh stop is **HSK 7-9 (2025)**
(`SCALES.hsk_2025.labels[7]` plus the scale's version).

Keeping the geometry identical at seven stops means the pulse always lands on a
stop, and a level-7 learner under HSK 2010 is placed at HSK 7-9 rather than falling off
the end of the map.

### D2 — The scale switch is for modern Chinese only, default 2025

The pills follow the grammar browser and word list exactly:

- The switch appears only when `baseCode(l2) === 'zh'` (so `zh`, `zh-Hans`,
  `zh-Hant`); HSK is a modern-Mandarin exam. Literary Chinese (`lzh`) keeps the
  HSK 2010 labels and has no switch and no milestones.
- Default is **HSK 2025**, matching SPEC-119 and SPEC-126.
- On web the choice lives in the query string — `?scale=2025` / `?scale=2010`,
  omitted for the default — so a view is shareable and survives back/forward
  (the grammar browser's rule). An unrecognised value falls back to 2025.
- On mobile there is no shareable URL; the choice is local screen state, defaulting
  to 2025 on each open (the word-list screen's behaviour).

The labels come from the existing scale registry
(`formatNumericLevel` / `getLevelLabelWithFallback`), not from new strings. For
Chinese the label carries the year so the two syllabi never look alike:
**`HSK 3 (2025)`**, **`HSK 3 (2010)`**, **`HSK 7-9 (2025)`**. The 2010 seventh stop
uses the 2025 display fallback and reads **`HSK 7-9 (2025)`**, without inventing a 2010 level or exam. Other
languages use the scale prefix (`JLPT N5`, `TOPIK 2`, `IELTS 6.5`), with CEFR shown
bare (`B1`).

### D3 — One time model for both syllabi

The hour figures are a property of the **language**, not of the HSK revision: both
syllabi describe the same road from zero to C2. Changing the syllabus therefore
changes the edition-specific stop labels for levels 1–6 and the milestone rows, but not
the hours. Per-scale hours would need per-scale word/grammar counts and a second
estimate; that is a separate decision.

The C2 stage (stop 7) is **2× the C1 stage**. This is an extrapolation, not an FSI
finding — FSI's published course lengths stop at 3/3 (C1) — and is kept for now;
§ *How the hours were estimated* records it explicitly so it can be revisited when
better data exists.

### D4 — Milestones are code constants, not rows (revised 2026-12-05)

The first implementation read the `exams` content table through Flask. Exam names and
URLs change rarely, and that fetch cost the page its offline behaviour and left the
names as English rows. Milestones now live in
`packages/shared/src/learning-path-exams.ts`: a small table of
`{ l2, scale?, level, titleKey, titleValues, url }` covering HSK 2025 (1–6, 7-9),
HSK 2010 (1–6), JLPT (2–6) and the Cambridge exams (2–7).

The page resolves the name through translations — `exam.hsk_level`
(`… Level {level} ({year})`), `exam.jlpt` and `exam.cambridge` — so the milestone is
localised, and renders `Pass the {exam} exam`. No network request is involved: the
path works offline.

The DB `exams` table is **kept** because Classic still reads it; the `scale` column
and the 2025 rows added in the first pass remain but are no longer read by this
feature. Stops with no definition (most non-Chinese L2s, and the 2010 seventh stop) show
no milestone line — no placeholder, no "no exam" copy.

### D5 — "You are here" is the learner's level, and it is not the only cue

The marker is `progress[l2].level` (1–7). It is rendered only once that value is
loaded; before then, no pulse (never a pulse on the wrong stop). With no level set,
the page shows a quiet inline prompt linking to the level picker instead
(`/[l1]/[l2]/level-setup` on web, the `/level-setup` modal on mobile).

The pulse is never the only indicator:

- the dot is filled with the stop's level colour, and the "You are here" text sits
  beside it;
- `aria-current="step"` is set on the stop;
- `prefers-reduced-motion: reduce` (web) or `AccessibilityInfo.isReduceMotionEnabled()`
  (mobile) turns the animation off and keeps a static double ring.

Stops below the level are drawn as passed (solid dot, full-opacity rail); stops above
are ahead (hollow dot, dimmed rail). Both states are derived from the level, not
stored.

### D6 — Study → Learning Path, at the Classic URL

- Web route: `/[l1]/[l2]/learning-path` — a server page that hands the pair to a
  client view (the shell stays static per ADR-0051; `params` only on the server,
  `searchParams` read only on the client).
- Web nav: a new **Learning Path** item in the **Study** group
  (`apps/web/src/components/layout/header.tsx`), icon `Route` (lucide).
- Mobile route: `apps/mobile/app/(tabs)/(vocab)/learning-path.tsx`, a **Learning Path**
  item in the Study group on both mobile surfaces — the drawer
  (`apps/mobile/components/layout/HamburgerDrawer.tsx`) and the persistent header nav at
  ≥768 (`NavBar.tsx`) — both reading the shared
  `packages/shared/src/nav.ts` registry (ADR-0060), icon `Route`.
- `learning-path` is added to `UNIVERSAL_PAGE_PATTERNS` in
  `apps/web/src/lib/language-data.ts`, so switching L2 stays on the path instead of
  bouncing to Explore.
- `/:l1/:l2/learning-path` is removed from `CLASSIC_ONLY_PATTERNS`
  (`apps/web/src/lib/classic-route-redirect.ts`) and from its test, because the web
  now has the equivalent route (SPEC-071's rule). Without this the proxy redirects
  before the page renders.

### D7 — The stop is a plan line, not a link

The stop title is not a link. Classic linked it to level-filtered media, which would
require a new `level` query parameter on Explore; browsing already has its own
surfaces. The only interactive element inside a stop is the milestone's external
exam link.

### D8 — Hour figures are one-significant-digit ranges

The numbers are a rough budget, not a measurement, so the page does not print
`6,160`. Each stop's time investment and the total are shown as a range, derived
from the point estimate:

```
R    = round to one significant digit          // 6,160 -> 6,000; 1,540 -> 2,000
p    = 10^floor(log10(R))                      // the digit's place value
low  = max(R - p, p / 2)                       // floor avoids "0-200" for 100
high = R + p
```

| Unrounded stage | Shown as |
|---|---|
| 96.25 (stop 1) | 50–200 hours |
| 192.5 (stop 3) | 100–300 hours |
| 385 (stop 4) | 300–500 hours |
| 770 (stop 5) | 700–900 hours |
| 1,540 (stop 6) | 1,000–3,000 hours |
| 3,080 (stop 7) | 2,000–4,000 hours |
| 6,160 (total) | 5,000–7,000 hours |

The three activity lines keep Classic's point estimates (rounded to 10) prefixed with
`≈`: they are the split of the point estimate, not independent ranges, and a range on
each would not sum to the stop's range. The uncertainty lives on the stop and the
total, with a one-line "all hour figures are rough estimates" note under the header.

Stops 1 and 2 share the 50–200 band. A fixed ±25% band was compared on 2026-12-05
(it would show 72–120 for those stops, 1,200–1,900 for stop 6, and 4,600–7,700 for the
total) and rejected: the one-significant-digit rule keeps round endpoints and the
5,000–7,000 total, which is worth more than tightening the two smallest stops.

## How the hours were estimated

This is the part that needs the most care, because the page presents the numbers as
fact. They are an **estimate** built on FSI's published findings, with one explicit
heuristic and one allocation model. Everything below is reproducible from the
constants in `packages/shared/src/learning-path.ts`.

### 1. The anchor: FSI's 3/3 goal is CEFR C1

The US Foreign Service Institute trains officers to **ILR Speaking 3 / Reading 3**
("general professional proficiency"). The mapping used for this estimate:

> S/R-3 ≙ CEFR C1 (and JLPT N1, HSK 6) — Vandergrift (2006), *Proposal for a common
> framework of reference for languages for Canada*.

That gives the model a fixed point: **level 6 (C1) is the FSI endpoint**.

### 2. How long FSI takes to get there

Red & North (2016), *Language learning at the Foreign Service Institute*, p. 174 ([DOI](https://doi.org/10.1057/9781137528506_9)):

> Category IV languages, the "super hard languages", require 88 weeks of study for a
> 3/3 — double the time of Category III languages. Four languages fall in this group —
> Arabic, Japanese, Chinese, and Korean.

The four categories and their weeks to 3/3 (the same figures FSI publishes on its
website; the paper is cited here as the source of record):

| FSI category | Weeks to 3/3 | Languages (examples) |
|---|---|---|
| I — world languages | 24–30 (French reclassified to 30 in 2011) | Spanish, Portuguese, Danish, Swedish, French |
| II | 36 | German, Indonesian, Malay, Swahili |
| III — hard | 44 | Hungarian, Finnish, Vietnamese, Hindi, Turkish, Russian |
| IV — super hard | 88 | Arabic, Japanese, Chinese, Korean |

### 3. How many hours a week

Jackson & Kaplan (1999), *Lessons learned from fifty years of theory and practice in
government language teaching*, p. 76 ([GURT 1999 PDF](http://sealang.net/archives/sla/gurt_1999_07.pdf)):

> At FSI, we have found that it requires at least four class hours a day — usually
> more — for five days a week, plus three or more additional hours a day of
> independent study.

The **lower bound** of that sentence is 4 class + 3 independent = **7 hours a day,
35 hours a week**. (Red & North p. 175 independently say "five hours of instruction
a day, five days a week" and "several hours a day" outside class; using five class
hours would give ~3,520 hours to C1. The estimate deliberately uses the smaller
number so it is not inflated.)

### 4. The formula

For a language with `W` FSI weeks:

```
C1 hours      = W × 35
base hours    = C1 hours / 2                    // the C1 stage is half of the total to C1
stage hours   = base × [1/16, 1/16, 1/8, 1/4, 1/2, 1, 2]   // stops 1..7
point hours   = ceil(stage / 10) × 10           // the activity split uses this
shown range   = one-significant-digit range (D8)
```

Why the stages halve: FSI reports a **total** to 3/3, not a per-level breakdown. The
model treats the seven stops as a geometric ladder anchored at C1: the C1 stage is
half of the cumulative 3/3 time, each stage below halves again, and C2 (stop 7)
doubles the C1 stage. Stops 1 and 2 share the `1/16` step so the first stop is not a
~50-hour fragment.

Cumulatively, stops 1–6 therefore sum to exactly `W × 35` = the FSI time to 3/3
(before the per-stop rounding, which only affects the point estimates).

### 5. Worked example: Chinese (FSI Category IV)

`W = 88` → C1 = 88 × 35 = **3,080 hours**; base = 1,540.

| Stop | Label (2025 / 2010) | Stage (unrounded) | Point estimate | Shown as |
|---|---|---|---|---|
| 1 | HSK 1 (2025) / HSK 1 (2010) | 96.25 | 100 | 50–200 h |
| 2 | HSK 2 (2025) / HSK 2 (2010) | 96.25 | 100 | 50–200 h |
| 3 | HSK 3 (2025) / HSK 3 (2010) | 192.5 | 200 | 100–300 h |
| 4 | HSK 4 (2025) / HSK 4 (2010) | 385 | 390 | 300–500 h |
| 5 | HSK 5 (2025) / HSK 5 (2010) | 770 | 770 | 700–900 h |
| 6 | HSK 6 (2025) / HSK 6 (2010) | 1,540 | 1,540 | 1,000–3,000 h |
| 7 | HSK 7-9 (2025) | 3,080 | 3,080 | 2,000–4,000 h |
| total | — | 6,160 | — | 5,000–7,000 h |

Notes:

- The total is `2 × C1` = 6,160 (stops 1–6 are the C1 half, stop 7 is the C2 doubling).
  It is shown as **5,000–7,000 hours** (D8), not as a sum of the rounded stops — the
  rounded stops sum to 6,180, which is exactly the kind of false precision this
  avoids.
- **Stop 7 is an extrapolation.** FSI's published course lengths stop at 3/3 (C1);
  doubling the C1 stage is the heuristic stated in this spec, not an FSI finding.
- FSI's 88 weeks include the second year at a field school abroad; the 35 h/week figure
  is the FSI classroom year. The estimate treats both years as 35-hour weeks.
- The point estimate and the range are shown for every stop; the activity lines
  under it use the point estimate (§ 7).

### 6. Other languages

The same formula runs from each language's FSI weeks. `hours.csv.txt` (the table
Classic loaded into `l2.hours`) already encodes exactly `weeks × 35 / 2` in its
`hours` column, which is why the Chinese base is 1,540:

| Language | FSI weeks | C1 hours | Base (stage 6) |
|---|---|---|---|
| Spanish | 24 | 840 | 420 |
| French | 30 | 1,050 | 525 |
| German | 36 | 1,260 | 630 |
| Hungarian, Russian, Vietnamese, Hindi, Turkish | 44 | 1,540 | 770 |
| Arabic, Japanese, Chinese, Korean | 88 | 3,080 | 1,540 |
| English (as an L2) | 70 | 2,450 | 1,225 |

Languages with no row default to **FSI Category III** (44 weeks → C1 1,540, base
770), decided 2026-12-05. Classic's 1,100-hour fallback is dropped because it was not
an FSI figure.

### 7. How the stage hours split into activities

The four activity lines are Classic's split of the stage, preserved verbatim:

```
vocab        = ceil(stage × 0.5 / 10) × 10
if stop >= 3: vocab = ceil(vocab × 0.7^(stop-2) / 10) × 10
conversation = ceil(vocab / 2)  for stops 1–2;  = vocab  from stop 3 on
input        = stage - vocab - conversation
```

For Chinese stop 1: vocabulary 50, conversation 25, input 25 — the numbers in the
screenshot, shown with `≈`. For stop 4: vocabulary 100, conversation 100, input 190.
The activities split the stop's **point estimate**; the stop's range expresses the
uncertainty around it (D8).

This split is a heuristic about how the time is spent (vocabulary-heavy early,
input-heavy late), not an FSI finding. It is kept because it is the shape Classic
shipped, so the numbers match what learners have already seen.

### 8. What the numbers are not

- They are not a promise or a prediction for an individual learner. FSI students are
  adults in small classes, in an immersion environment, with an assignment waiting;
  a self-directed app learner's hours-to-level will differ.
- They are not CEFR's official hour guidance (CEFR does not publish one).
- They are not per-scale: HSK 2025's bigger vocabulary does not raise the estimate
  (D3).
- They are not cumulative per stop; each stop shows its **stage** hours, and the
  total is `2 × C1` (the C1 half plus the C2 doubling), shown as a range.

## Data sources

### Level spine

`packages/shared/src/levels.ts` is already the single source of truth for the 1–7
scale, labels and the legacy rail/text colours (`SCALES`, `getLevelLabelWithFallback`,
`LEVEL_HEX_COLORS`, `LEVEL_TEXT_HEX_COLORS`, `primaryScale`). No new level data.
Semantic level badges and filter pills use `level1`–`level7` /
`level1Text`–`level7Text` in `tokens.ts` (SPEC-142; ADR-0011 § Level badge palette) and
are separate from the learning-path rail palette.

For the route's stop label, start from
`getLevelLabelWithFallback(numeric, scaleId).label` → `"3"`, `"7-9"`, `"C2"`, `"B1"`,
`"N3"`. For Chinese, compose it with the scale's `version`: `HSK 3 (2025)`,
`HSK 3 (2010)`, `HSK 7-9 (2025)`; the 2010 seventh stop also uses `HSK 7-9 (2025)`. For other languages
use the scale's short prefix (`JLPT N3`, `TOPIK 2`, `IELTS 6.5`), except CEFR, which is
shown bare (`B1`) — matching the level picker's labels. The stop title reads
`Beginner I — HSK 1 (2025)`.

`level.name` (existing ICU key) localises the category.

### Base hours

A new data module in shared, `packages/shared/src/learning-path-hours.ts`:

- `FSI_WEEKS_BY_L2: Record<string, number>` — ported from
  `zerotohero-nuxt/static/data/languages/hours.csv.txt` (81 rows), keyed by the app's
  L2 code (the CSV is keyed by ISO 639-3; `zho → zh`, `jpn → ja`, `kor → ko`,
  `yue → yue`, `lzh` not present, …). The `hours` column equals `weeks × 35 / 2` and
  is the value Classic used; store the weeks and derive the base so the FSI
  relationship stays visible.
- `DEFAULT_FSI_WEEKS = 44` — FSI Category III for languages with no row (2026-12-05
  decision, replacing Classic's 1,100-hour fallback).

The module exports `baseHours(l2)`, `stageHours(l2, numeric)`,
`stageRange(l2, numeric)`, `activityHours(l2, numeric)` and `totalRange(l2)` so web
and mobile compute identically.

### Milestones

`LEARNING_PATH_EXAMS` in `packages/shared/src/learning-path-exams.ts` is the only
source. `learningPathExamForStop(l2, numeric, scale)` maps the stop to the
`exams.level` key and returns `{ level, titleKey, titleValues, url }`, or `null`.

Stop → level mapping:
- Chinese 2025: `1..6` → `"1".."6"`, stop 7 → `"7-9"`.
- Chinese 2010: `1..6` → `"1".."6"`, stop 7 → none.
- Other L2s: `String(numeric)`; the table decides which stops have an exam.

No fetch, so the page has no loading or error state for milestones and works offline.

### The learner's level

`useProgress(l2).level` / `useProgressLevel(l2)` (web), `useProgress(l2Code)` (mobile).
`parseLevel` already rejects `0`, `8` and junk.

## The `exams` table (kept for Classic, no longer read by this feature)

### Migration (applied 2026-12-05, now legacy)

`supabase/migrations/202612050001_exam_scale.sql` was applied during the first pass
and is retained: it adds `exams.scale`, retitles the six 2010 rows and seeds the
seven 2025 rows. Classic still reads the table; the Learning Path does not. The 2025
rows are unused by any client today and can be removed later if desired.

```sql
begin;

alter table public.exams add column if not exists scale text;

alter table public.exams drop constraint if exists exams_scale_check;
alter table public.exams
  add constraint exams_scale_check
  check (scale is null or scale in ('hsk_2010', 'hsk_2025'));

-- The six existing Chinese HSK rows are the 2010 syllabus.
update public.exams
   set scale = 'hsk_2010'
 where scale is null
   and title ilike '%HSK%';

-- Year in the title, so the two syllabi are distinguishable in editorial views
-- as well as on the page (2026-12-05 decision).
update public.exams
   set title = title || ' (2010)'
 where scale = 'hsk_2010'
   and title not like '%(2010)%';

-- The 2025 syllabus: levels 1-6 plus the advanced 7-9 band.
insert into public.exams (status, created_by, created_on, title, l2, level, url, scale)
select 'draft', 1, now(), v.title, 'zh', v.level,
       'http://www.chinesetest.cn/gosign.do?id=1&lid=0#', 'hsk_2025'
  from (values
    ('1',   'Chinese Proficiency Test (HSK) Level 1 (2025)'),
    ('2',   'Chinese Proficiency Test (HSK) Level 2 (2025)'),
    ('3',   'Chinese Proficiency Test (HSK) Level 3 (2025)'),
    ('4',   'Chinese Proficiency Test (HSK) Level 4 (2025)'),
    ('5',   'Chinese Proficiency Test (HSK) Level 5 (2025)'),
    ('6',   'Chinese Proficiency Test (HSK) Level 6 (2025)'),
    ('7-9', 'Chinese Proficiency Test (HSK) Level 7-9 (2025)')
  ) as v(level, title)
 where not exists (
   select 1 from public.exams e
    where e.l2 = 'zh' and e.level = v.level and e.scale = 'hsk_2025'
 );

commit;
```

`exams.l2` stores the language **code** (`'zh'`); the content API converts it to the
legacy numeric id in responses, so seed rows use the code. `status = 'draft'` matches
the existing rows (the content API does not filter drafts). The backend role's grants
are table-level, so the new column needs no extra `grant`.

### Content API (legacy)

`zerotohero-python-server/utils_content.py` still exposes `scale` in
`CONTENT_COLUMNS["exams"]` from the first pass. It is harmless and retained for
Classic/other callers; the Learning Path no longer requests exam rows, so there is no
deploy-order dependency between the migration, Flask and the clients.

## Web

### Route and composition

`apps/web/src/app/[l1]/[l2]/learning-path/page.tsx` — a server page that hands the
pair to a client view; no server `searchParams`, no request-time API, no network for
milestones.

```
LearningPathView (client)
├─ reads useSearchParams().scale, useProgress(l2).level
├─ header: flag + "{l2} Learning Path" + HSK pills (zh only)
├─ <RouteMap>
│   └─ <LevelStop> ×7      — dot, title, four activity lines, milestone
└─ summary: total hours + HSK footnote (zh only)
```

Components live in `apps/web/src/components/learning-path/`:
`learning-path-view.tsx` (header, data + state), `route-map.tsx` (the rail, the
stops and the pulse), `hsk-scale-pills.tsx` (the two pills).

Rail design (ported from Classic):

- the rail is a 8px (`0.5rem`) line on the inline-start side; each stop's segment is
  the legacy `LEVEL_HEX_COLORS[numeric]` rail fill, dimmed for stops ahead of the
  learner;
- the stop dot is 32px (`2rem`), filled for passed/current stops, hollow otherwise;
- milestone dots are 20px (`1.25rem`);
- text and icons use semantic tokens (`text-foreground`, `text-muted-foreground`);
  the rail/dot use the shared level fills (`LEVEL_HEX_COLORS`), while the stop
  heading uses the brighter **text** palette (`LEVEL_TEXT_HEX_COLORS`, ported from
  Classic's `[data-level]` colours, e.g. HSK 5 `#2c6acd` instead of the rail navy).
  These legacy rail/text palettes are separate from the semantic `level1`–`level7`
  badge tokens (SPEC-142; ADR-0011 § Level badge palette);
- use logical CSS (`border-inline-start`, `inset-inline-start`) so RTL mirrors;
- the page column is `max-w-3xl`; on mobile it fills the width.

Motion: add a `@keyframes path-pulse` to `apps/web/src/app/globals.css` (two expanding
rings, 2s loop) and a `@media (prefers-reduced-motion: reduce)` rule that disables it.
The "You are here" chip stays visible in both cases.

### States

| State | Behaviour |
|---|---|
| Progress loading | No pulse, no prompt |
| No level (guest or never set) | No pulse; inline prompt "Set your level to see where you are" + link to `/[l1]/[l2]/level-setup` |
| Level set | Pulse on that stop, passed/ahead styling, `aria-current="step"` |
| No exam definition | Milestone line omitted |
| Invalid `scale` | 2025 |

### Nav

Add to the Study group in `header.tsx`:

```ts
{ key: 'title.learning_path', href: 'learning-path' },
```

and `'learning-path': <Route className="h-4 w-4" />` to `NAV_ICONS`.

### i18n keys

All 18 locales, added through `scripts/add-translation-key.mjs` (one payload at a
time) and `scripts/sync-translations.mjs csv-to-json`:

| Key | English |
|---|---|
| `title.learning_path` | Learning Path |
| `path.title` | {l2} Learning Path |
| `path.level_title` | {category} — {level} |
| `path.time_investment` | Time investment |
| `path.vocabulary_syntax` | Vocabulary & Syntax |
| `path.input_audio_text` | Input by Audio & Text |
| `path.conversation_practice` | Conversation Practice |
| `path.milestone` | Milestone |
| `path.pass_exam` | Pass the {exam} exam |
| `exam.hsk_level` | Chinese Proficiency Test (HSK) Level {level} ({year}) |
| `exam.jlpt` | JLPT {level} |
| `exam.cambridge` | Cambridge {name} |
| `path.hours_approx` | ≈{num} hours |
| `path.hours_range` | {low}–{high} hours |
| `path.estimate_note` | All hour figures are rough estimates. |
| `path.you_are_here` | You are here |
| `path.set_level` | Set your level to see where you are |
| `path.total` | From zero to {l2} mastery: {low}–{high} hours |
| `path.note_2025` | HSK 2025 is the new syllabus: levels 1–6 plus the advanced 7–9 band. |
| `path.note_2010` | HSK 2010 has six levels. The final stop uses HSK 7-9 (2025); there is no level 7 exam in the 2010 edition. |
| `path.hsk_definition` | HSK (汉语水平考试, hànyǔ shuǐpíng kǎoshì) is the Chinese Proficiency Test. |

`{category}` is passed already-localised from `t('level.name', { level })`; `{level}`
is the stop's label (`HSK 3 (2025)`, `HSK 3 (2010)`, `HSK 7-9 (2025)`, `B1`, `JLPT N4`). `{low}`
and `{high}` are the range endpoints (D8).

The footer's methodology note is the one English-source string that is **not** a
translations.csv key (2026-12-05 decision). It has two parts:

- the **method sentence** ("88 weeks × 35 h/week ≈ 3,080 h to C1 …"), which is
  translated by the existing `/translate` LLM endpoint once per locale and cached for
  30 days (localStorage on web, AsyncStorage on mobile); offline, in Offline Mode, or
  on any failure it stays English;
- the **sources line**, always English and linked: Red & North (2016, pp. 174–175) →
  `https://doi.org/10.1057/9781137528506_9`; Jackson & Kaplan (1999, p. 76) →
  `http://sealang.net/archives/sla/gurt_1999_07.pdf`. Citations and links are not sent
  through the LLM.

That keeps the note out of the 18-locale CSV workflow without breaking the offline
guarantee.

## Mobile

`apps/mobile/app/(tabs)/(vocab)/learning-path.tsx`, with components in
`apps/mobile/components/learning-path/`:

- same shared `learningPathStops()` output as web — no platform-specific hours or
  labels;
- `View` rail (width 8) with `position: 'absolute'` dots using `stop.hexColor` from
  the shared `learningPathStops()` output (sourced from `LEVEL_HEX_COLORS`);
- pulse: `Animated.loop` on opacity/scale, `useNativeDriver: true`, stopped and
  replaced by a static ring when `AccessibilityInfo.isReduceMotionEnabled()` is true;
  cleanup on unmount;
- the same heading text palette and the same cached LLM-translated methodology note
  as web (the note stays English when `getConnectivity()` is offline or Offline Mode
  is on);
- scale pills as a two-`Pressable` segmented row (local state, default 2025);
- drawer item + `Route` icon in `HamburgerDrawer.tsx`;
- level prompt uses `router.push('/level-setup')`;
- no URL state and no deep-link mapping in v1 (the Study screens are not in the
  universal-link table).

## Edge cases

| Case | Behaviour |
|---|---|
| `level` 7 under HSK 2010 | Pulse on the HSK 7-9 (2025) stop; no milestone; footnote explains |
| `level` 7 under HSK 2025 | Pulse on HSK 7-9; milestone "…Level 7-9 (2025)" |
| No level | No pulse; prompt; map still complete |
| Guest with a local level | Pulse works (localStorage/SecureStore) |
| `level` stored as `"4"` | Parsed; pulse on 4 |
| `level` 0 / 8 / junk | Treated as unset |
| `?scale=x` | 2025 |
| `zh-Hans` / `zh-Hant` | Switch shown; labels identical (same HSK) |
| `lzh` | 2010 labels, no switch, no milestones |
| L2 switch | Stays on the path (`UNIVERSAL_PAGE_PATTERNS`), level is per-L2 |
| Exams 400/500/timeout | No milestones; map intact |
| Reduced motion | No pulse; static ring + text |
| RTL UI | Rail on the inline-start side |

## Testing and verification

1. **Shared unit tests** (`packages/shared/src/learning-path.test.ts`):
   - Chinese point estimates `[100, 100, 200, 390, 770, 1540, 3080]`;
   - ranges: stop 1 `50–200`, stop 6 `1,000–3,000`, stop 7 `2,000–4,000`,
     total `5,000–7,000`;
   - activity split for stop 1 `50/25/25` and stop 4 `100/100/190`;
   - labels: `HSK 3 (2025)`, `HSK 3 (2010)`, 2025 stop 7 `HSK 7-9 (2025)`,
     2010 stop 7 `HSK 7-9 (2025)`;
   - other languages (ja → N-labels, en → C2 with Cambridge milestone mapping);
   - unknown L2 → Category III (44 weeks, 770 base).
2. **Exams in code**: the shared table has 7 HSK 2025 + 6 HSK 2010 entries, the
   level lookup handles the 2010 seventh stop, and JLPT/Cambridge stops resolve to their
   name keys. No network call is made (offline-safe).
3. **Web**: component test for pulse target given `level` and scale; manual pass at
   `/en/zh/learning-path` and `/en/ja/learning-path`, with and without a level.
4. **Mobile**: simulator pass on the drawer item, both scales, level set/unset,
   reduced motion.
5. **Redirect**: `/en/zh/learning-path` renders the page (not v2) and
   `classic-route-redirect.test.ts` no longer lists it.
6. `npx turbo typecheck`; `npm run build:check -w apps/web` (web change); mobile
   typecheck per AGENTS.

## Rollout checklist

- [x] `packages/shared/src/learning-path-hours.ts` + `learning-path.ts` + tests;
      export from `packages/shared/src/index.ts`.
- [x] Migration `202612050001_exam_scale.sql` applied.
- [x] `utils_content.py` exposes `scale` (retained for Classic; the path no longer
      calls it).
- [x] i18n keys added and locale JSONs regenerated.
- [x] Web page, components, nav item, `UNIVERSAL_PAGE_PATTERNS`, redirect removal,
      pulse keyframes.
- [x] Mobile screen, drawer item, animation.
- [x] SPEC-071 row removed; this spec status → implemented; ROADMAP Phase 5 entry.

## Open questions

1. **C2 extrapolation** — doubling the C1 stage is the decision for now (2026-12-05),
   documented in § *How the hours were estimated*. Revisit only if a source publishes
   hours beyond FSI's 3/3 goal; do not silently change the multiplier.
