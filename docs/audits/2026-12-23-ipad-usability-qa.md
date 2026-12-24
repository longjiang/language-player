# Physical iPad 10 usability and regression pass — 2026-12-23

## Scope

Physical iPad 10, portrait (820 × 1180 logical points), iPadOS 27.2.1, English UI,
native Debug 68 built from `a4ac93d7d` and independently verified against the
development-build ledger. Metro served current JS; this is not a TestFlight
or App Store release. Tested actual screens, not simulator-only snapshots.
No new release was submitted. Existing vocabulary and level selections were
not explicitly modified, and no review rating/new completed test was submitted.
Spanish was restored after Chinese checks.

## Cosmetic and usability backlog (initial observations; approved for follow-up)

| ID | Priority | Screen and reproduction | Observed / suggested direction | Private screenshot |
|---|---|---|---|---|
| UI-01 | P2 | User menu → Support → Getting Started | The floating table-of-contents control partly covers the right edge of Ask AI. Reserve space in a shared action row so both controls remain visible and independently tappable. | `support-title.png` |
| UI-02 | P3 | Same Support article | “Getting Started” appears twice, first as the page title and again as the Markdown H1. Render one title with the intended hierarchy; retain navigation and article identity. | `support-title.png` |
| UI-03 | P2 | Language picker → I'm learning → search Hebrew | The on-screen keyboard obscures the full-width Start Learning button. Keep the footer above the keyboard, or clearly dismiss keyboard on choosing a result, while retaining scroll access. | `hebrew.png` |
| UI-04 | P2 | EPUB → tap saved `campo` with multiple dictionary results | Re-inspected during implementation: the screenshot actually contains exactly three definition lines, and all seven meanings fit. No Show more is needed here. Keep this as a passing fixture and verify actual overflow on a longer entry such as pasar; SPEC-148 is line-based, not meaning-count-based. | `saved.png` |
| UI-05 | P3 | Dictionary → pasar → Examples from Videos → ellipsis → select only pasé → Apply | Results correctly narrowed from 50 to 2, but the adjacent inactive chip still reads All forms and only the ellipsis changes color. Consider a clear custom-selection summary (e.g. “1 form” or the chosen form), keeping one-tap reset available. | `form-result.png`, `formselected.png` |
| UI-06 | P3 | Dictionary entry with many meanings (pasar) | The 21-definition detail card occupies nearly the full iPad viewport above example tabs. Consider an optional compact/expandable definition section or sticky jump links, so video and conjugation tools are easier to reach. This is a design suggestion, not the popup clipping rule. | `form-result.png` |

Accessibility follow-up: Hebrew has the correct muted flask visually, but the
visible iOS accessibility source for its row read only “Hebrew, HE”, not
“experimental”. Confirm with VoiceOver and add a row-level localized spoken
label if missing. The app displays codes on the physical right and badges
immediately before them as intended. Do not infer a visual issue from the
absence of an accessibility node without a VoiceOver check.

## Functional findings (separate from cosmetic backlog)

1. Native EPUB location restore: on a book with forced line breaks, the
   visible page total changed as layout/translation measurement refined
   (967 → 520; another reopen initially 904). After closing on the paragraph
   beginning “Entonces Eva”, reopening twice showed the preceding paragraph.
   No duplicate shelf entry was observed. Re-test with a synthetic EPUB,
   delayed progress requests and a stable layout; compare local lastLocation,
   portable syncLocation and the displayed anchor, not page number alone.
   The recent web resume fixes do not prove the native behavior. No root
   cause claimed. `beforeclose.png`, `reopenstable.png`.
2. Continuous speech: in the same forced-line-break EPUB, the source
   sentence highlighted purple but only the first translated fragment did.
   The owner confirmed the source inserts explicit breaks at wrapping lines.
   In a normally formatted EPUB, consecutive source/translation sentences
   highlighted together and Next advanced both. Treat forced-line-break
   alignment as an edge-case regression fixture rather than a broad speech
   failure. `speaking1.png`, `normal-speech.png`, `normal-next.png`.
3. Help content (not cosmetic): current live EPUB help and its Markdown
   source still describe single-book/local-only storage, inconsistent with
   the bookshelf and account sync. Getting Started also describes a two-column
   language picker, while the native UI has tabs. Update on a later docs pass;
   do not make unverified cross-device claims for older public native builds.

## Verified passes

- Debug native shell build, cryptographic artifact verification, installation,
  and Metro connection.
- Support entry, contact cards, embedded article and Ask AI dialog opening.
- Spanish Level Test intro, four existing past scores, result details and
  Show answers; Chinese Level Test entry opened from its dashboard.
- Spanish saved B2 level, Clear level control visible (not activated),
  language-picker badges HSK 7–9 / TOPIK 6 / CEFR, simplified footer and muted
  experimental Hebrew icon; Norwegian appears without flask.
- Saved `campo` noun first, alternate unsaved name selectable, reopened popup
  prioritizes saved noun; existing compact context with ellipses, expandable
  context; both words of `es que` resolve to saved phrase.
- PDF printed page 27 (file page 31): `alcanzar` underlined and exact saved
  verb opens in Page View; grouped Spanish conjugations and Gerundio /
  Participio separated. Spanish-specific groups are gated to Spanish in
  both clients; no French-specific pronoun grouping yet.
- PDF Clean Text View same source page, divider drag without page swipe,
  forward 31 → 32 and backward 32 → 31, round-trip to Page View page 31.
- Normal EPUB speech start, visual sentence alignment, Next, pause/resume
  controls and stop. Audio quality itself wasn't assessed by UI automation.
- Review: only the test target highlighted; learner selected an answer;
  exact saved dictionary card and rating choices displayed, aligned
  translation displayed. No rating submitted during automation.
- Spanish subtitle search: 40 conjugations separately selectable; pasé-only
  filter narrowed 50 → 2 results. Both Shows and Categories bulk-select /
  deselect independently checked and unchecked actual rows without collapsing
  either accordion, then restored defaults.
- Chinese subtitle search: 感觉 and 感覺 both checked by default, under Writing
  variants, not Conjugations. Traditional-only selection changed the list;
  the displayed subtitle script follows preference, so literal corpus
  exclusivity was not re-proven from the rendered text.
- Chinese Study Tools dashboard contains Apps and Grammar and launches Level
  Test. Spanish Study menu includes Apps.

## Not fully retested on physical hardware this round

No exhaustive 35-language complete retakes; no new completed attempt or
level-clear mutation on the owner account. Exact missing-cold-cache
`intrusa → intruso` and legacy AI-entry replay still rely on focused automated
regressions; the physical saved-entry priority path was verified with other
entries. Cross-device sync timing and signed-out/upload/limit branches need
isolated account/fixture checks rather than mutating the owner's library.
French grouping, all display sizes, landscape, dark mode, Android, and
real-world offline conditions were not included. No cosmetic fixes were made.

Private screenshot evidence is stored locally under the gitignored
`tmp/qa-ipad-2026-12-23/` directory; do not commit or publish user screenshots.

## Follow-up implementation (2026-12-23)

User approved cosmetic backlog and cross-platform search/filter standardization
with the magnifier and clear icons embedded in each field. Implemented all
applicable changes locally. On reinspection UI-04's photographed campo noun
was already within the three-line cap; true overflow behavior was hardened
and regressions added instead. The compact detail uses five complete definitions
and an expandable remainder. Distinct Support Ask AI and TOC controls and a
single article title were verified on iPad; Hebrew selection dismisses keyboard
and its row includes “Experimental” in accessibility text. Brave verified the
equivalent doc/picker flows and a selected pasé filter. The web Bookshelf's
existing cloud-only filtering bug was fixed and retested using local and
online-only titles; native shares name normalization. Follow-up screenshot
request: saved-word buttons now share theme-aware glyphs, hollow if unsaved
and solid if saved. Existing pasar and intruso were visually verified in
Brave dark and iPad light with no save/remove mutation. Functional EPUB
alignment/location findings above remain separate, not addressed in this
cosmetic pass. See SPEC-149 for verification and scope.

Before/after screenshot evidence retained privately in the gitignored QA
folder. No deploy or release build was performed.
