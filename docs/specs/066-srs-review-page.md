# SPEC-066 — SRS Review Page (Web + Mobile)

> **Implemented follow-on (release verification pending):** [SPEC-153](153-saved-word-context-sources.md) governs navigable saved-word source identifiers, unified attribution cards, legacy resolution and occurrence identity migration.

When a saved AI entry has a validated snapshot, it is used as the exact
saved-ID card if the dictionary cache cannot resolve that entry. The Saved
bookmark reflects and removes the actual persisted ID, even when the response
uses an equivalent scoped hash spelling. It never bookmarks a regenerated ID. Current-L1
exact dictionary responses still take priority; if the original snapshot is
the only available definition in another L1, show its original language code
rather than presenting it as a translation. Existing records without snapshots
still use exact lookup and cannot be silently mapped to another sense.


## Metadata

- **Spec ID**: SPEC-066
- **Feature**: SRS Review Page
- **Status**: complete (2026-08-11); `dailyNewLimit` semantics corrected
  to match Anki/FSRS (2026-08-13), with reversible limit changes (2026-08-21);
  single-character answers in inflecting languages route to spell mode instead
  of phonetics-scrabble (2026-09-10); the spell answer is resolved through the
  context highlight's own phrase merge so it can no longer be graded as a
  fragment (2026-09-10); spell/scrabble card fronts show the quick gloss after
  the blank and the entry's definitions under the translation (2026-09-10);
  the mobile spell answer row is pinned above the software keyboard instead of
  sitting at the end of the card's scroll content (2026-09-17, ADR-0047);
  the session deck is frozen against background syncing so a sync can no longer
  swap or remount the card being answered (2026-10-06); the new-card deck is
  selected and served **most-frequent-first** by dictionary difficulty level
  instead of newest-saved-first (2026-11-08); the next-review label is localized
  on every runtime and its sentence is composed inside the message so zh/ja
  punctuation and spacing stay correct (2026-12-10); the app header gains a
  global Review button (2026-12-16), replaced by the always-available Saved
  Words bookmark with a numeric due-card badge (2026-12-27)
- **Created**: 2026-08-11
- **ROADMAP Phase**: Phase 6: User Features

## Overview

The Review page is the spaced-repetition (SRS) flashcard surface for saved
words. It turns the user's saved vocabulary into a per-language deck of due
cards, shows each word's context and dictionary entry, lets the user rate how
well they recalled it, and schedules the next review with FSRS — Anki's
current spaced-repetition algorithm — via the `ts-fsrs` package. The page
exists in both `apps/web` (route `/[l1]/[l2]/review`) and `apps/mobile` (tab
route `(tabs)/(vocab)/review`). This spec documents the intended behavior on
both platforms and records the current web ↔ mobile disparities.

## User Stories

- As a learner, I want to review the words I've saved so that I remember them.
- As a learner, I want to see the word in its original context, plus its
  definition, translation, and pronunciation, so I can recall it accurately.
- As a learner, I want to rate each card (Again / Hard / Good / Easy) so the
  app can schedule my next review.
- As a learner, I want to undo a mis-clicked rating so my schedule isn't
  corrupted.
- As a learner, I want a daily limit on new cards so the deck doesn't become
  overwhelming.
- As a free user, I want to be told why I can't introduce more than 20 new
  cards a day — while still being able to review every card I've already got.

When a learner opens Review for a language, they see the words they've saved,
presented one card at a time, starting with the ones due for review. Each card
first shows the word as it appeared in real content — the sentence it was saved
from, along with where it came from and when it was saved — so the learner can
try to recall the meaning before flipping the card over. Flipping reveals the
full picture: a dictionary-style entry with the definition, examples,
pronunciation, and related information, plus the translation of the original
sentence, with the target word highlighted. The learner then says how well they
remembered it using four choices — Again, Hard, Good, Easy — and the app
quietly adjusts when that word should come back: words that were forgotten
return sooner, while words recalled easily come back later. A rating can be
undone right away if it was a mistake. The session ends with a simple
"no more cards to review" message and the next review time. If there are no
words saved yet, the page explains how to build a deck by saving words while
watching videos; if nothing is due, it shows how many cards are waiting and
when the next review will be. Free users can review up to a daily limit before
being invited to upgrade, and learners control how many new words join the deck
each day.

## Review identity and target isolation (2026-12-22)

### Review-only surface matching and aligned translation (2026-12-22)

The review target is a word/phrase, not a general substring search. For
space-delimited scripts an unrelated token containing the target letters
(e.g. Spanish `par` inside `transparentes`) is never highlighted or blanked.
Allow exact surface or lemma and exact/lemma dictionary-ID matching; retain
compound matching for unsegmented scripts. Other saved words remain plain.
For the translated context, premark only complete occurrences of the saved
surface (or a verified inflected surface) before sending the sentence to
the translation endpoint, omitting its general-purpose substring `form`
argument. This uses a distinct cache key from earlier incorrectly marked
sentences and keeps the translated equivalent alone emphasized. Saved
translation text is plain fallback while the target-aligned response loads.
Same-language rephrasing uses the existing contextual term request.



### Recovering a missing legacy popup-generated entry

Popup-generated IDs hash the exact Python JSON array
`["popup-v2", proposed_head, saved_surface]`, not bare word text. For a
missing generated ID, derive plausible proposal/surface pairs from the saved
record and retry only the one whose computed hash equals the persisted ID.
Accept the returned entry only if the API returns that same ID, not the
ordinary text lookup's different hash. Mark a newly recovered snapshot as a
regenerated definition of the same saved identity. Never recreate or rebind
a different vocabulary item. For example, the saved Spanish `fincada` ID
`es-4a98503a68a2` is reproducible with proposal and surface both `fincada`,
while plain lookup returns `es-d93278563e48`.



AI dictionary lookup responses may use the bare language-prefixed hash
(`es-d93278563e48`) while older clients persist `llm-` plus that ID.
Resolve both spellings to the same scoped LLM endpoint; retain the original
saved ID for bookmark actions and SRS history. Never infer equivalence
between two different hashes merely from their shared headword.

The review card owns the saved dictionary entry ID, not whichever text
lookup result ranks first for its inflected surface. Use matching canonical
or exact-ID entries; if the ID cannot be resolved, show the missing-definition
state rather than an unrelated entry. A contextual surface remains the
question target even when the chosen entry has a different lemma. Other
saved words in that sentence have no saved-word highlighting on review.
An unsave of the active exact ID advances the frozen session deck; rating
and undo must not recreate an unsaved entry. Other senses remain intact.

## Intended SRS Algorithm

The scheduling target is FSRS (Free Spaced Repetition Scheduler) — Anki's
model-based scheduler — implemented with the maintained `ts-fsrs`
package (installed version 5.4.1, FSRS-6). The four rating buttons map one-to-one onto FSRS's Again / Hard /
Good / Easy, and every card moves through the same states as Anki:
**new** → **learning** → **review**, with failed review cards dropping back
into **relearning**.

Each saved word owns exactly one review card. The card tracks its state, the
current learning step, an FSRS memory state (difficulty + stability), the
desired-retention target, a due time, review/lapse counters, and timestamps
for when it was created and last reviewed. There is no ease factor.

### SM-2 (background)

SM-2 is the spaced-repetition algorithm introduced by Piotr Woźniak in 1987
for the SuperMemo program. Its core idea is that the best time to review a
word is just before you're about to forget it: the better you remember
something, the longer the wait until the next review; the worse you remember
it, the sooner it comes back. SM-2 tracks a per-item "ease factor" and a
repetition streak, and after every review it uses a 0–5 quality rating (0 =
complete failure, 5 = effortless recall) to decide the next interval.

Anki's classic scheduler was a modified SM-2, and Anki's current scheduler
(FSRS) is a different, model-based algorithm. This feature follows Anki's
current algorithm, described below.

### Target: FSRS (Anki's current scheduler)

FSRS is based on the "Three Component Model of Memory". Each card has:

- **Difficulty (D)** — how inherently hard the word is to retain.
- **Stability (S)** — how long the memory lasts: the time for recall
  probability to fall from ~100% to 90%.
- **Retrievability (R)** — the estimated probability of recalling the card
  today, which decreases as time passes.

A rating updates D and S through FSRS's learned parameters, and the next
interval is the time until R is expected to fall to the **desired retention**
target (default 90%). `ts-fsrs` ships with well-tested default parameters
(trained on hundreds of millions of real reviews) and owns the whole state
machine; the app persists the card state it returns.

**Card states**

- **New** — never rated; due as soon as it enters the deck.
- **Learning** — working through the initial steps (default `1m`, `10m`).
- **Review** — graduated; scheduled in days.
- **Relearning** — a graduated card that was failed; works through the
  relearning step (default `10m`) before returning to Review.

**New / learning cards**

- First appearance: due immediately at step 1 (`1m`).
- **Again** — back to the first step (`1m`).
- **Hard** — stays on the current learning step; the installed
  `ts-fsrs` 5.4.1 strategy schedules `6m` (the rounded average of `1m`
  and `10m`) at both learning steps. The Anki manual specifies `10m`
  on the second step instead; Language Player retains the package's
  behavior rather than introducing a custom learning-step strategy (see
  [upstream v5.4.1 strategy](https://github.com/open-spaced-repetition/ts-fsrs/blob/v5.4.1/packages/fsrs/src/strategies/learning_steps.ts)).
- **Good** — advances one step; on the final step the card graduates to
  Review.
- **Easy** — graduates immediately.
- Learning-stage ratings also update the FSRS memory state; the explicit
learning steps control the short-term due times, not the memory calculation.

**Review cards**

| Rating | Effect |
|---|---|
| Again | Fail — enter Relearning (`10m`); stability drops significantly, difficulty increases |
| Hard | Pass — stability increases slightly (or stays the same); difficulty increases moderately |
| Good | Pass — stability increases; difficulty changes very little |
| Easy | Pass — stability increases significantly; difficulty decreases moderately |

The next interval is derived from the updated stability and the desired
retention target, not from interval multipliers.

**Relearning**

- A failed review card enters Relearning at the first step (`10m`).
- Again returns to the `10m` step; Hard stays on that step with a
  `15m` delay (1.5 times the single step).
- Good (or Easy) exits Relearning back to Review with a day-scale interval
  calculated from the updated memory state.
- All relearning ratings update the FSRS memory state.

**Late reviews**

FSRS handles late reviews natively: retrievability is computed from actual
elapsed time, so returning after a break naturally reschedules the card
without resetting it.

**Queue order**

- Learning / relearning cards are time-critical and are served as they become
  due.
- Due Review cards are served oldest-due-first, so the most overdue word
  appears before anything scheduled later.
- New cards enter through the daily budget below and are interleaved with due
  cards during a session. Among themselves they are served
  **most-frequent-first** — ascending dictionary difficulty level, with
  unclassified words after the classified ones and newest-saved as the
  tie-break (`compareReviewQueueEntries`) — while learning/review/relearning
  cards keep their due order.

**Settings**

The shared scheduler explicitly uses desired retention 90%, learning
steps `1m`/`10m`, relearning step `10m`, short-term scheduling enabled,
fuzz disabled, and a maximum interval of 36,500 days. The only user-facing
scheduling setting is the daily new-card limit
(`SettingsContext.review.dailyNewLimit`, default 20). Per-user FSRS parameter
optimization is a future enhancement, not required initially.

### How this differs from the SM-2 variants and the former app

| | Textbook SM-2 | Anki classic SM-2 | Anki FSRS | Former app (`sm2.ts`, retired) |
|---|---|---|---|---|
| Answer scale | 0–5 quality | 4 buttons | 4 buttons | 4 buttons mapped to 0 / 2 / 4 / 5 |
| Hard on a review card | fail (quality < 3) | pass with slower growth | pass with a small stability gain | fail — same as Again |
| Again on a review card | reset to 1 day | relearn (`10m`), ease −20, interval × 0.5 | relearn (`10m`); stability drops sharply | re-show in 1 minute, ease unchanged |
| Core variable | ease factor | ease factor | difficulty + stability | ease factor |
| First intervals | 1 day then 6 days | learning steps (`1m`, `10m`), graduate at `1d` | learning steps (`1m`, `10m`), graduate per FSRS | 1 day then 6 days |
| Retention tuning | none | interval modifiers / easy bonus | desired retention target | none |
| Relearning | none | `10m` step; interval × 0.5 after a lapse | `10m` step; memory state already reduced | none |
| Progress counter | consecutive-success streak | lifetime review count + lapse count | lifetime review count + lapse count | consecutive-success streak |

### Current implementation (as of 2026-08-11)

FSRS-6 via `ts-fsrs` is implemented in `packages/utils/src/fsrs-scheduler.ts`
and wired into both review pages (Phase 2). The textbook SM-2 implementation
was retired in Phase 6; deprecated `ease` / `interval` / `repetitions` /
`nextReview` fields are still written on every card for the legacy-client
compatibility window.

> **Correction (2026-08-13):** The original wording of this section was
> wrong. It described `dailyNewLimit` as a rolling deck-size cap that refills
> during a session. The correct Anki/FSRS behavior is a daily quota: up to
> `dailyNewLimit` new cards per local day, with no refill until the next day.
> The code (`planNewDeck`, both review pages, and the
> `remainingNewCardsToday()` helpers) still implements the old incorrect
> behavior and must be updated to match this spec.

> **Correction (2026-08-13):** The day boundary was originally UTC midnight.
> Anki uses a **local** day that starts at a configurable hour (default
> 4 AM, "next day starts at"). This spec now matches Anki: the new-card
> budget, the free-review counter, and the backend cap all roll over at
> `review.dayStartHour` (default 4) in the device's local timezone. This was
> implemented the same day (`localDayStartMs()` / `msUntilNextDay()` in
> `packages/utils/src/day-boundary.ts`, and the backend's `_day_start_ms()`).

> **Correction (2026-08-13):** The original wording of the header-counts step
> below was also wrong. It described the blue/red/green numbers as an
> inventory of the whole deck (`countDeckStates()`), which is why a deck can
> show 33 red/green cards while nothing is due. Anki/FSRS show **due-today**
> counts: blue = today's remaining new-card budget, red = learning/relearning
> cards due on a step right now, green = review cards due now (including
> overdue). This spec was corrected and implemented today:
> `countDeckStates()` and both review pages now match this definition.

### New-deck budget

New words enter the deck through a daily budget. Each local day (Anki "next
day starts at", default 4 AM), up to `dailyNewLimit` unrated saved words are
made available as new cards (default 20).

**Selection is most-frequent-first (2026-11-08).** The budget is filled with
the unrated words whose dictionary difficulty level is **lowest** (level 1 =
the most common words), so a learner meets the words they are most likely to
encounter before rarer ones. Newest-saved is only the tie-break: it decides
between words of the same level, and orders unclassified words among
themselves. See [Level-first new-card ordering](#level-first-new-card-ordering-2026-11-08).

~~The "new" deck always holds the
`dailyNewLimit` most recently saved
words that haven't been rated yet; newer saves displace older unrated words
when the budget is full. A card entering the deck is due immediately, and as
soon as a rated word leaves the new deck, the next newest unrated word takes
its place — the deck refills during the session rather than waiting for the
next day.~~ Rated cards (whether passed or failed) are never displaced.

A card entering the deck is due immediately. Once today's new-card budget is
used up, no more new cards are introduced until the next local day — the deck
does **not** refill during the session.

**"No more new cards today"** — this state means today's new-card budget is
exhausted (or every saved word has been rated at least once). ~~Because the
deck refills during a session, the daily limit caps the deck size, not how
many new cards can be reviewed today.~~ The message is shown in the all-done /
no-due states (with the blue count at 0). SPEC-023 R6 is updated to this
definition.

`remainingNewCardsToday()` counts the remaining daily budget: `max(0,
dailyNewLimit − cards introduced today − older unrated cards still in the blue
deck)`. It drives both the blue count and the "no more new cards today"
message. "Older unrated cards still in the blue deck" means cards that were
in the blue deck at the start of the local day — a pre-existing blue card
keeps occupying its slot for the whole day even after it is rated, so rating
it does not open a slot for a replacement card (`getNewCardBudget()` counts a
card minted before today if it is still new or has been rated at any point
today, keeping the budget monotone for the local day).

### Level-first new-card ordering (2026-11-08)

The blue deck is ordered by how common each unrated word is, not by when it
was saved. This applies to **both** which words fill today's budget and the
order the session serves them.

**Level source.** A word's level is the one the dictionary already carries
(ARCH-004 § "Frequency → level"): `frequencyLevel` (derived from the entry's
Zipf score) or the canonical exam level (`levels[].numeric`, e.g. HSK / JLPT /
TOPIK / CEFR), both normalized to the same 1–7 scale. The lowest value across
an entry's levels and across the entries returned for a word wins. This is the
same derivation the "Hard Words Only" phonetics gate uses
(`packages/utils/src/word-level.ts` — `entryDifficultyLevel` /
`lowestEntryLevel`), so the two features can never disagree.

**Where the level comes from.** Saved words do **not** store a level
(`SavedLexicalItemRecord` is id/forms/date/instances), so the review page
resolves it when the deck is planned:

- only **unrated** saved words are resolved (words with a learning/review card
  never re-enter the new deck);
- the pool is bounded to the **200 newest** unrated words
  (`NEW_CARD_LEVEL_LOOKUP_LIMIT`, shared by both apps), so a large backlog can
  never turn a review-page load into dozens of batch requests; words outside
  the pool are unclassified (after the classified ones) and join it as the
  newer words get rated;
- the shared dictionary cache is checked first (entries already looked up by
  another surface);
- remaining words go through a batched `POST /dictionary/lookup-batch` for
  the language (the shared lookup queue flushes in chunks of 100), and the
  returned entries are matched to the saved word by entry id
  (`isSameEntryId`), then by head;
- mobile also uses the saved word's `canonicalEntry` and the offline dictionary
  (entry by id) before the network, and skips the network entirely in Offline
  Mode.

**No level = unclassified.** A word with no `frequencyLevel` and no numeric
level (a language with no frequency data, an LLM-generated entry, or a lookup
that missed) cannot be placed on the scale. Classified words always come
first, ascending by level; unclassified words follow, newest-saved first —
mirroring the phonetics gate's "unknown → treat as hard".

**Failure and gating.** For a language with frequency data the auto-init loop
waits for the level lookup to settle (or time out) before minting today's
cards, so the budget is never spent on the wrong words; if the lookup fails,
the page proceeds with the newest-saved-first fallback. Languages with no
frequency data skip the lookup entirely and keep the historical behavior. The
same fallback keeps the deck usable offline.

**Consequences.**

- The blue window (`getActiveNewCardIds`) is level-ordered, so a rare word
  minted earlier can be soft-deactivated (not deleted) when lower-level words
  become available — the existing reversible-window mechanism from
  [Deck construction](#deck-construction) step 3 is unchanged.
- Within a session, new cards are served most-frequent-first
  (`compareReviewQueueEntries`); learning/relearning/review cards keep their
  due order.
- Level resolution is per device and per session (the shared cache is in
  memory). A second device with a cold cache re-resolves the same levels; it
  never re-mints or modifies cards to do so.

### Undo and the free allowance

Undo restores the card to exactly the scheduling state it had before the last
rating (including its memory state and current step) and returns it to the
front of the session with its already revealed answer, test responses and
suggested rating intact. Undo reverses the rating, not the answer: no test
is regenerated or timed again. The card stays in the deck, so undo releases nothing
against the free allowance — only the rating record is voided
(`state.voidRatingId`). Both
platforms share this algorithm through the same utility implementation, so a
card rated on web and a card rated on mobile follow identical scheduling.

The rating buttons and the post-rating toast show the rating label on the first
line and the newly scheduled interval on the second line. The interval rounds
up and uses minutes, hours, or days as appropriate. The **toast** keeps the
full form ("Next review in 3 days"); the **mobile rating buttons** use the
compact form without the prefix ("1 minute", "3 hours", "2 days" —
`msg.next_review_minutes` / `msg.next_review_hours` / `msg.next_review_days`,
2026-08-24).

## Routes

- **Web**: `apps/web/src/app/[l1]/[l2]/review/page.tsx` (+ `loading.tsx`,
  `layout.tsx`); settings at
  `apps/web/src/app/[l1]/[l2]/settings/review/page.tsx`.
- **Mobile**: `apps/mobile/app/(tabs)/(vocab)/review.tsx` (Vocab tab);
  settings at `apps/mobile/app/(tabs)/(me)/settings/review.tsx`.

## Data Model

Store shapes and sync flows follow [ARCH-011 — Settings
Architecture](../arch/011-settings-architecture.md) and [ARCH-014 — Saved Words
Data Flow](../arch/014-saved-words-data-flow.md).

### Card fields

The current `SrsFields` (in `packages/utils/src/sm2.ts`) predates the FSRS
target. Intended: persist the card state returned by `ts-fsrs`, plus deck
bookkeeping:

| Field | Meaning |
|---|---|
| `state` | `new` / `learning` / `review` / `relearning` |
| `step` | Index of the current learning / relearning step |
| `difficulty` | FSRS difficulty (D) — how hard the word is to retain |
| `stability` | FSRS stability (S) — how long the memory lasts (days) |
| `due` | When the card becomes due (minutes for learning steps, days for reviews) |
| `lastReview` | Unix-ms timestamp of the last rating |
| `reps` | Lifetime review count |
| `lapses` | Times a review card failed and entered relearning |
| `createdAt` | Unix-ms timestamp of card creation (new-deck budgeting) |

The classic SM-2 fields (`ease`, `interval`, `repetitions`) are replaced by
the FSRS memory state. The persisted card stores the **full ts-fsrs `Card`**
(`state`, `due`, `stability`, `difficulty`, `elapsed_days`, `scheduled_days`,
`learning_steps`, `reps`, `lapses`, `last_review`) with dates as Unix ms, plus
the app fields above — not just the reduced table below.

**Phase 0 decision — legacy compatibility window.** Deprecated `ease`,
`interval`, `repetitions`, and `nextReview` fields are also written on every
card for one release cycle so old installed clients can still read them. New
code ignores them; removal is scheduled for the release after this one.

### Ratings → scheduling effects

Implemented FSRS-6 behavior (both learning steps and memory-state
updates applied by `ts-fsrs` 5.4.1):

| Rating | New / learning card | Review card |
|---|---|---|
| Again | Back to first step (`1m`) | Relearning (`10m`); stability generally drops and difficulty rises |
| Hard | Stays at current step, due in `6m` | Pass: slower interval growth than Good |
| Good | Next step (`10m`); final step graduates | Pass: model-derived interval |
| Easy | Graduates immediately at model-derived interval | Pass: longest model-derived interval |

**Interval verification (2026-12-26).** A Learning card with three Hard
ratings and a 33-day gap can legitimately offer Again `1m`, Hard `6m`,
Good `10m`, Easy `61d`. A Relearning card with five ratings, the most recent
Again, and a 33-day gap can offer `10m`, `15m`, `5d`, `8d` respectively.
These exact examples are reproduced by synthetic regression histories in
`fsrs-scheduler.test.ts`; the real intervals depend on the card's persisted
difficulty, stability, step and elapsed time, not review count alone.
Web and mobile use the same shared `rate` function to preview and persist
the due time. The rating toast formats the actual saved due/last-review pair
without rerating; otherwise a second scheduler call crossing UTC midnight
could contradict the persisted interval. A button preview is calculated as
of its render time; the actual rating uses the real review time. See the [Anki deck options](https://docs.ankiweb.net/manual/deck-options#learning-steps)
for the reference learning-step rules. No custom algorithm or parameter
change was made.

A failed card leaves the current queue and becomes due at the scheduled
learning or relearning step; the UI
recomputes the session deck when the learner **advances** (rating, undo, the
displayed card's word being unsaved, a language change) or on page reload — not
on an arbitrary store change, because a background sync must never swap the card
on screen (see [Session deck
isolation](#session-deck-isolation--syncing-never-disturbs-the-card-on-screen)).

### Deck construction

1. `planNewDeck(savedWords, cards, dailyNewLimit, now, dayStartHour, levels)`
   computes the blue ("new") deck for today: the unrated words that have no
   card or an unreviewed blue card, **most-frequent-first** by dictionary level
   (classified words ascending by level, then unclassified words, newest-saved
   as the tie-break — see [Level-first new-card
   ordering](#level-first-new-card-ordering-2026-11-08)), but never more than
   today's remaining new-card budget. Without a `levels` map the order degrades
   to newest-saved-first.
2. Words in `toCreate` get a brand-new card with `due = Date.now()`
   (due immediately) and count against today's budget.
3. Blue cards outside today's level-ordered `dailyNewLimit` window are
   soft-deactivated for review selection. They remain persisted as unrated
   cards, so changing the limit does not issue one DELETE request per card and
   raising the limit later can restore them without recreating their state. The
   review window (`getActiveNewCardIds()`) selects only saved words that
   already have a `state: new` card — a cardless saved word is a creation
   candidate, never a window occupant, so cardless words cannot push real blue
   cards out of review selection.
4. Rated cards (green/red) are never displaced.
5. Due cards = saved words whose card has `due <= now`; review/learning cards
   sort by `due` ascending (oldest due first), and new cards among themselves
   sort most-frequent-first (`compareReviewQueueEntries`).
6. The header shows three counts:
   - blue = unrated (`state: new`) cards in the blue deck — the deck is
     prefilled with today's new-card budget, so this is the remaining budget:
     it counts down as each new card is rated and does not refill until the
     next local day (`countDeckStates()` caps it at `dailyNewLimit`);
   - red = again — learning / relearning cards currently due on a step
     (`due <= now`);
   - green = review — `state: review` cards currently due
     (`due <= now`, including overdue).
   Counts are due-today counts (Anki parity), not whole-deck state
   inventory: cards waiting on a future learning step or scheduled for a
   later review do **not** appear until they become due. The count matching
   the current card's state is underlined (Anki-style).

The classification follows the card's state (new / learning / review), not a
success streak, and red/green are only counted while their card is actually
due. The current streak-based counts are a by-product of the textbook
implementation and disappear with the FSRS migration.

~~Note: the "no cards due" copy says queued words are "for tomorrow's batch",
but the deck actually fills as soon as a blue slot frees up — `planNewDeck`
reruns after each rating and introduces the next-newest unrated word as a
due-now card.~~

Note: once today's budget is exhausted, `planNewDeck` must not create another
card until the next local day, even after a rated card leaves the blue deck.

~~The `remainingNewCardsToday()` / `countNewCardsToday()` helpers exist in
`packages/utils/src/sm2.ts` but are not currently rendered anywhere in either
app.~~ The local-day budget helpers (`remainingNewCardsToday()`,
`countNewCardsToday()`) drive the blue count and the "no more new cards
today" message.

### App-header Saved Words bookmark (2026-12-27)

Both platforms show a bookmark icon immediately left of Search in the app
header at every width (replacing the 2026-12-16 Review deck with colored dots).
It opens the current language's Saved Words page, including when there are
no cards due; Review remains directly accessible through Study and the
dashboard widget. No separate sync cloud icon occupies the header
(SPEC-053). The bookmark uses the existing header icon treatment, never a
disabled placeholder.

The badge in the lower/right vicinity of the bookmark is the sum of the
same due-today counts used by Review and the dashboard:

| Count | Meaning |
|---|---|
| `newCount` | unrated cards in today's new-card budget |
| `againCount` | learning/relearning cards due now |
| `reviewCount` | review cards due now (including overdue) |

Hide the badge at zero or before the stores are hydrated. Display the exact
count for 1–99 and **99+** for larger counts. Announce the localized Saved
Words name and the full due count in its accessible name (not capped);
badge text is decorative to assistive technology. Navigation remains enabled
before hydration; current-route state is exposed where the platform supports
it. The badge and icon form one navigation target, not two overlapping
controls. Use semantic tokens and a compact fixed-width hit area that does
not consume another header slot.

**A save updates the badge immediately.** Saving a word only adds it to
the saved-words store — the review page's auto-init mints its SRS card later.
The count includes pending unrated saved words with no card, capped by the
remaining new-card budget (`countDeckStates(..., { includePendingNew: true,
dayStartHour })` and `effectiveDailyNewLimit`). Un-saving stops counting
the word immediately. The header does not mint cards, resolve dictionary
levels, sort the deck, or fetch anything. A save after today's budget
is exhausted does not increment the badge until the next local day.

**Live data.** The header consumes the same app-wide SRS store, saved words,
review settings and subscription state as the Review page through
`useReviewCounts`, not a separate deck fetch. Rating the last due card hides
the badge while retaining Saved Words navigation. The shared store is owned
by one SrsProvider in the per-language shell on web and the root layout on
mobile, above the navigator and portal host (ADR-0064).
Tapping a saved word in tokenized text opens its dictionary card with the
same review status as the saved-words page. Opening the popup does not
trigger another `GET /srs` (ADR-0040).

### Storage & sync

**Web**

- `useSavedWordsContext()` — saved words in localStorage, hydrated from
  `GET /saved-words` row API.
- `useSrs()` — `zthSrsProgress` in localStorage, hydrated from `GET /srs`,
  mutations via `PUT/DELETE /srs/cards`; writes go through the durable SRS
  pending-op queue (`zthSrsProgressPendingOps`, ADR-0040).
- `useSettingsContext()` — `display.translation` for the translation toggle.
- `useSubscriptionContext()` — `isPro` for the free cap.
- `useCloudUserData()` — guards against a misleading "no cards" flash while
  cloud hydration is pending.
- **Server-deck reconciliation (2026-09-07):** after hydrating from
  `GET /srs`, `useSrs` merges the server deck over local state **and then drops
  local-only cards that are neither on the authoritative server deck nor backed
  by unsynced local work (a pending/error op in the SRS pending-op queue)**,
  via `reconcileCardsToServer` (`packages/utils/src/fsrs-scheduler.ts`).
  `mergeSrsCards` alone keeps every local card, so a browser whose localStorage
  carries cards the server never persisted (a stuck/cleared pending op, a stale
  session) kept an inflated deck — the new/again/review header counts then
  diverged between two browsers/devices on the same account, in the same class
  as the saved-words divergence SPEC-062 identified. The reconcile is skipped
  per-language until that language's server deck has loaded, so legitimate
  local-only work is never dropped before cloud hydration. This is platform
  parity with the mobile pull-merge reconcile below.

**Mobile**

- `SavedWordsContext` — SecureStore `zthSavedWords`, hydrated from
  `GET /saved-words`, writes through the durable sync-engine outbox.
- `useSrs()` — SecureStore `zthSrsProgress`, hydrated from `GET /srs`, writes
  through the sync-engine outbox (`srs_card` upserts/deletes,
  `srs_settings`).
  The SecureStore deck is a recovery snapshot, not the outbox. Enqueue only
  committed React state for snapshotting; coalesce bursts, serialize writes,
  and flush on background. Account-data cleanup drains/discards pending
  snapshots before deleting SecureStore values. The durable per-card outbox
  and authenticated reconciliation are unchanged.
  A physical Android heap sample found eight queued review snapshot values,
  approximately 0.85 MiB each, on the SecureStore bridge. A fresh-launch sample
  after coalescing found one queued review snapshot, not eight. This confirms
  the duplicate-write pressure; it does not attribute all app memory to SRS.
- `useSettingsContext()` — `review.dailyNewLimit` and `display.translation`.
- `useSubscription()` — `isPro` for the free cap.
- `useOfflineDictionaryAvailable()` / `getOfflineEntryById()` — offline
  dictionary resolution.
- **Pull-merge reconciliation (2026-08-30; session-confirmation keep added
  2026-10-06):** `useSrs.refreshFromCache()` merges offline `entity_cache` rows
  back into the deck so another device's changes apply on load, but it now keeps
  an `srs_card` row only if the authoritative `GET /srs` deck contains the card
  **or** a pending/error outbox op exists for it (unsynced local work) **or** the
  server confirmed a push for it this session. Rows that are none of the three —
  stale local-only cards never persisted to the server and with nothing queued to
  push them — are dropped (and logged). This stops mobile from retaining
  server-absent cards that web (server-authoritative) never shows, so the
  new/again/review header counts converge between platforms after hydration. The
  server deck is captured during row-API hydration and the reconcile re-runs right
  after it; it's skipped per-language until that language's server deck has
  loaded, so legitimate offline cards are never dropped before cloud hydration.
  - **Why the third keep-condition (2026-10-06):** the sync engine runs
    pull → merge → push, and `POST /sync/push` appends every applied op to
    `user_sync_log`, so **this device's own acked writes come back on its own
    pull** and fire `notifyEntity('srs_card')` → `refreshFromCache()`. The deck
    the reconcile compares against is the hydration snapshot, which predates any
    card minted later in the session — and that card's outbox row is already gone
    once the push is acked, so both original keep-conditions were false and the
    card was dropped from local state on the next sync action. The review page's
    auto-init then re-minted it (a fresh `newCard()` with a newer `lastReview`,
    which could overwrite the real server row), so the deck churned on every
    sync. `pushOutbox` now emits an accepted (non-dropped) upsert through
    `subscribeEntityConfirmed(entity, entityId)` — server presence as a fact,
    distinct from the pull path's "a change arrived" event — and `useSrs` keeps
    those cards. The set is cleared when a fresh server deck is captured and when
    the authenticated user changes.

## Intended Page Behavior (both platforms)

### Session / deck entry

- The page is per L2 language pair.
- On load it hydrates saved words + SRS cards, auto-creates missing new cards
  up to today's remaining new-card budget, and reconciles cards for words that
  are no longer saved. For credentialed users reconciliation happens **on the
  server** (`POST /srs/cards/reconcile`): the server owns both `user_srs_cards`
  and `user_saved_words`, so it compares a given l2's cards against its saved
  words and deletes only true orphans, returning the `deletedWordIds` so the
  client drops them from local state. Words with a pending (unsynced) saved-word
  PUT are passed as `protectedWordIds` and are never deleted. The client-side
  prune is kept only as a hardened anonymous/offline fallback (see
  [Orphan reconciliation](#orphan-reconciliation)) and never purges an entire
  deck, because an empty-but-loading list must never be treated as "no saved
  words" (this previously wiped the whole deck when the page opened before
  hydration finished).
- Due cards are served oldest-due-first and new cards most-frequent-first, with
  a small reveal delay so the previous card settles before the next appears.

### Session deck isolation — syncing never disturbs the card on screen

Review is a foreground, stateful task: the learner may be mid-question, with a
generated test, a typed answer, or an arranged scrabble word on screen.
Everything that can change the deck in the background — a saved-word pull, an
SRS card merge from another device, orphan reconciliation, and the auto-init
loop minting today's new cards — must therefore never touch the card already
shown. Implemented on both platforms (2026-10-06) as a **session deck
snapshot**:

- The deck the session walks (`dueCards` / `cards`) is a snapshot of the live
  deck, not a live derivation. The live deck still updates continuously from the
  stores, and with it the blue/red/green header counts (progress information is
  live on purpose).
- The snapshot is re-derived from the live deck **only when the learner
  advances**:
  - a rating (`advanceDeck()` in `handleRate`) or an undo (`handleUndo`);
  - the displayed card's word is no longer saved (an unsave from another
    surface) — the card drops out and the test resets to the front;
  - the language pair changes;
  - the session deck was **empty** and cards appeared (first hydration, or new
    cards becoming due after the all-done state). The day's first new card still
    starts a session — it just cannot interrupt one in progress.
- Each snapshot entry carries the card's **SRS state** as well as its word:
  mixed mode resolves the test from `reps`/`state`, so a background merge that
  rewrote a card mid-test would otherwise swap the test out from under the
  learner. The rating is applied to the state the learner actually saw.
- `initializing` (the auto-init loop minting cards) gates the loading state only
  while there is **nothing to show**. It used to gate unconditionally, so a
  background sync that minted a card replaced the whole review surface with a
  spinner and unmounted the card.
- **Consequences (accepted):** a learning/relearning card that becomes due
  *during* a card is served at the next advance rather than instantly (Anki
  behaves the same way between reviews per card; previously any store change —
  including a sync — could inject it); and a card whose SRS state a concurrent
  device rewrote is still rated from the state on screen, so last-write-wins
  applies as usual when the rating is pushed.
- **Diagnostics:** both pages log one `[SRS] session deck` line per session/live
  deck **shape change** (session and live count/first/current card, generation,
  adoption, `held`) — not on every store update, because a background sync that
  leaves the shape identical is the expected case. `held: true` is the reported
  bug's input: the live deck's card at the current index differs from the one
  being walked and the session kept it (grep `'[SRS] session deck'` together
  with `'"held": true'`).

### Card front

- Context sentence(s) from the saved word, tokenized and tappable.
  The saved target is highlighted by surface form **or lemma**, so inflected
  forms (e.g. 押し切られ → 押し切る) stay highlighted even when the tokenizer
  splits the surface form. Multi-token selections saved from the web text
  selection feature (e.g. "got even with me" saved under the canonical "to get
  even with someone") are merged into atomic tokens and highlighted from the
  per-instance surface forms. Since 2026-09-02 (SPEC-033 cross-boundary
  retokenization) a saved form that starts or ends **inside** a token — e.g.
  掘藏 in 想掘｜藏 — is also highlighted: the web review context runs the
  same split stage as the source text, splitting the straddled tokens into an
  atomic phrase token plus re-lemmatized fragments. The highlighted keyword
  gets a **text background** for notability, matching the rest of the app
  (both apps: the shared highlight tokens `bg-highlight text-highlight-foreground`,
  SPEC-046 §1.4; web in `token-span.tsx`, mobile in every `TokenizedText`
  render path, parity added 2026-08-24; the cross-boundary split is web-only
  for now — see SPEC-033 Open Questions).
- A text-action menu (copy / speak / AI explain / translate) on the context.
- Source attribution (video/book title + localized date). Attribution is
  resolved by the shared `resolveSavedWordSource()`
  (`packages/shared/src/saved-word-context.ts`) so web and mobile agree: a
  stored video title is rendered **even when the context carries no
  `youtube_id`** (a Netflix page saved through the Chrome extension, or the web
  player's overlay band), the book/reader title is the fallback when no video
  title is stored, and the date alone is shown when neither exists. The play
  affordance is independent of the title and appears only with a `youtube_id`
  (see [Context playback](#context-playback-2026-09-xx)).
- Mobile places the date next to the source title and uses a primary play
  button for YouTube. New reader saves carry `readerKind` for image, note,
  EPUB, web or PDF icons. A title alone gets a generic file icon.
- Attribution is only as good as what the saving surface stored, so every
  video surface supplies it at save time (2026-12-11): the web
  `SubtitleDisplay` passes `context={{ starttime, youtube_id, videoTitle }}`,
  and the mobile `SubtitleDisplay` passes the same three through
  `TokenizedText`'s `ctx` to the save button. Before that fix the mobile video
  surfaces passed **no** `ctx` at all, so a word saved on mobile carried neither
  a title nor a `youtube_id` — its review card could only ever show the date,
  and its source line had no play affordance. Mobile reader surfaces were
  already covered (`ctx.textTitle`).
- SRS info line: "new" before first review; otherwise lifetime review count, previous recorded rating colored red (Again), orange (Hard), green (Good), or blue (Easy), and last-reviewed date/time as one combined phrase, with only the exact localized rating button label colored. Omit unknown historical rating; do not show a redundant due countdown.
- A "Show Definition" action to flip the card.
- No tap-to-rate zones on the card — rating is only via the explicit buttons
  ([SPEC-049 §6](049-mobile-feature-parity.md#6-review-flashcards)).

### Text selection (2026-10-28)

Everything inside the review card is **selectable and copyable** again: context
sentence, revealed definition, examples, translations, and the failed-test
diagnostic. The card carried `select-none` since 2026-07-18 (`821e570b`), added
only so the then-existing tap gestures (tap front to reveal, tap the left/right
half to rate) could not select text. Those gestures were removed on 2026-09-02
(`aacce97a8`, reveal is button/keyboard-only), which left the class suppressing
selection with nothing left to protect.

Decorative annotations keep their own `select-none` — ruby readings (`rt`),
the inline quick gloss, the byeonggi reading, and the blanked-token underscores
in quiz/spell mode — so a copied passage contains the readable text only.
Selecting across tokenized words also re-enables the selection UI those
surfaces already provide (`useSelectionPopup` in `TokenizedText`, the
text-action menu on the context).

### Context playback (2026-09-xx)

When a saved word's context is from a YouTube video (its `SavedWordContext`
carries a `youtube_id`), the **source attribution line** becomes a tappable
control (a small play affordance is shown). Tapping it opens the shared
subs-search playback modal (`SubsSearchPlaybackModal` — the same modal the
subs-search result rows and the DeepSeek "Examples from Videos" chips open),
**cued/paused at the saved `starttime`** so the learner can replay the exact
scene the word came from. The context sentence is passed as the single subtitle
line and the target form (`context.form`) is highlighted, mirroring how a
subs-search result opens at its match line. Autoplay is disabled (cue & pause),
matching the modal's default.

This behavior applies wherever the saved-word source line is rendered, not just
Review: the **web + mobile `DictionaryEntryCard`** saved-metadata line and the
**`SavedWordSource`** component (used on the review card front and the
saved-words entry cards). The tokenized context sentence itself stays fully
interactive — every word tap still opens the dictionary popup; only the source
line carries the play action, so a tap on the sentence never conflicts with a
tap on a word.

The replayable video is built from the context with the shared
`buildPlaybackVideoFromContext()` helper (`packages/shared`) — it turns a
`SavedWordContext` into a single-video `SubsSearchVideo` (`youtube_id` → video,
`text` → the one subtitle line, `starttime` → cue point, `matchLineIndex` →
`0`), returns `null` for non-video (book/reader) contexts, and is reused by
both apps. No new player was added — the existing subs-search modal is
refactored/reused as-is.

**A title does not require a `youtube_id`.** Attribution and replayability are
decided separately by `resolveSavedWordSource()`: the source line shows the
stored video/book title with the localized date even when the context cannot be
replayed (no `youtube_id` — e.g. a streaming-site page saved by the Chrome
extension, which stores the page title but no video id, or the web player's
overlay band). Only the play affordance depends on `youtube_id`. Mobile
previously required both fields and dropped the title, showing the date alone
(fixed 2026-12-10).

### Card back (after flip)

- The full dictionary entry with tabs (definition, examples, inflections,
  AI explanation, corpus/images where available).
- Phonetics on the highlighted word (revealed on flip).
- Context translation below the context sentence when the
  `display.translation` setting is on.
- Target form emphasized in the review translation; markdown rendered
  ([SPEC-049 §6](049-mobile-feature-parity.md#6-review-flashcards)).

### Dictionary entry lookup

**Web**

- All due cards are enqueued through the shared batched lookup
  (`enqueueLookupWords` → `POST /dictionary/lookup-batch`, English
  definitions).
- The current card is resolved reactively from the shared cache, trying every
  saved form (`forms[]`) and matching by entry id.
- On reveal, if the exact saved entry is not in the cache yet (common for
  LLM-generated entries), it is fetched by its id
  (`GET /dictionary/entry?dict=&id=`) and cached; the back side shows a
  spinner until the exact entry arrives instead of a mismatched one.
- If the exact saved ID no longer resolves after a dictionary update,
  preserve the saved identity and show the missing-definition state; do not
  substitute an unrelated or unverified text-lookup entry.
- For non-English L1, the card back additionally fetches an L1-translated
  entry via `lookupL1Text` (deduped and cached per entry id).
- If no entry is available, show `review.no_definition_available`.

**Mobile**

- Current card resolves from the entry-by-id cache, the saved word's
  `canonicalEntry` (only when its id matches the saved word id), or the
  offline dictionary. On reveal, the exact entry is fetched by id if missing
  (offline first, then network), so a saved LLM-generated entry never shows a
  different entry as "not saved".
- The exact-entry fetch requests L1 definitions (`l1` param) and promotes the
  result to the L1 entry, so the back side shows translated definitions as
  soon as the saved entry loads instead of falling back to English.
- The next 3 cards' context sentences are pre-tokenized and their lemmas
  pre-looked-up while the user reviews the current card.
- The current word's entry is enqueued through the same shared batched lookup.
- No entry → spinner while offline lookup runs, then
  `msg.offline_dictionary_required` / `msg.no_definition_offline` when the
  offline dictionary can't resolve it.

The last-reviewed rating history label uses localized elapsed time (just now, whole minutes, hours, or days since the last review), not the absolute next-due date formatter. Pass the existing review rating label and color only the rating; retain the lifetime review count independently. All 18 UI locales supply elapsed-time messages so web and native/Hermes use the same formatting; next-due date labels remain unchanged.

### Context translation

**Web**

- Fetched only after reveal (see [SPEC-021 §Pattern 3 —
  Context Translation](021-unifying-translation-display.md#pattern-3-context-translation--srs-review)),
  via `POST /translate` with `text`, `l1` (base),
  `l2`, and `form` so the server wraps the target term in `**bold**`.
- A skeleton is shown while translating.
- Saved translations render as plain text; on-the-fly translations render as
  markdown with `strong` → primary color.

**Mobile**

- Fetched as soon as `display.translation` is on (even before reveal), the
  same pattern as [SPEC-021 §Pattern 3 —
  Context Translation](021-unifying-translation-display.md#pattern-3-context-translation--srs-review),
  via `POST /translate` with `text`, `form`, `l1` (base), `l2` — matching web.
- No skeleton while translating.
- On-the-fly translations render the server's `**bold**` marker in primary
  color inside the sentence; saved translations render as plain text (web
  parity). The manual prepend/echo-strip behavior was removed (2026-08-11).
- Superscript footnote runs in the translation (for example `²⁷`) render as
  one explicit system-font run on mobile, so iOS does not draw the digits
  from different fallback fonts when the marker sits in CJK text. This
  applies to saved, on-the-fly, and same-language rephrasing translations.

**Same-language pairs (L1 == L2, 2026-09-xx).** When the learner's L1 and L2 are
the same language — `baseCode(l1.code) === baseCode(l2.code)`, so `zh` /
`zh-Hans` / `zh-Hant` are equivalent — a sentence "translation" is the same
language, and with the target term bolded it would leak the blanked word in
spell mode. In **spell mode** the context-translation slot therefore shows a
**contextual rephrasing of the target word** instead of a sentence translation:
the client calls `POST /translate` with `rephrase_term: true` (plus `text`,
`form`, `l1`, `l2`), and the server (`chatgpt_translate_text`,
`rephrase_term`) prompts the model to explain what the term *means* in this
sentence, in the same language, **without repeating the term**. Any saved
sentence translation is ignored in this case. The rephrasing renders as **plain
text** (no markdown, no bold) on both platforms. Other modes (recall / choose)
are unaffected — the word is already visible there, so the bolded sentence
translation is not a leak.

### Rating

- Four buttons: Again (red), Hard (orange), Good (green), Easy (blue), each
  with a hint.
- **Buttons appear only after the card back is revealed** — never while the
  front is showing. Recall mode reveals via Show Definition; choose mode reveals
  after the final question is answered; spell mode reveals after the answer is
  submitted. (Web gates on `showDefinition`; mobile gates on the back being
  shown, parity added 2026-08-24.)
- After a rating: `ts-fsrs` updates the card's memory state, the card leaves
  the due queue, and a colored toast offers Undo for 3 seconds.
  On both platforms, replace the rated sentence immediately. While tokenizing
  the next card, show its own loading state. Never display the previous
  sentence with the new card’s highlights. Undo follows the same rule.
- Undo restores the card's previous scheduling state (memory state and step),
  clears the completed state if it was the last card, and returns the undone
  card to the top of the queue immediately, even if another card now sorts first.
  Restore the answered back, choice selections/correctness or submitted
  spelling, selected review mode and original recommendation, without a new
  test or timer. The temporary answer snapshot is scoped to the current
  account, language pair and exact saved card; never restore it to another
  card or after an account/language change. On web and mobile, pressing Undo visibly dims the button. A successful undo
  replaces the rating toast with a brief localized “Rating undone” confirmation.
  The web keyboard shortcut gives the same confirmation.
- When all due cards are rated, show "No more cards to review" plus the next
  review time (current behavior).

### Choose mode

Choose mode (formerly **test mode**) asks one multiple-choice question per
aspect — a **definition question** and, for deep-orthography L2s
(`needsPronunciationTest`, e.g. ja with kanji), a **pronunciation question** —
generated from the context sentence via `buildSrsQuestionPrompt` (shared
`packages/utils/src/srs-test-mode.ts`). Questions render one at a time;
answering the final question reveals the card back and the rating buttons.

- **Start Test gate (2026-08-25)** — in choose mode the card front shows the
  context sentence plus a "Start Test" button; no question is shown
  (and no questions are generated for the current card) until the user taps
  it, so they can read the context and reflect on the word's usage first.
  Pressing Space/Enter also starts the test.
  **Reveal is button/keyboard-only (2026-09-02):** tapping the card no longer
  reveals the back (recall mode) or starts the test (choose mode) — accidental
  taps revealed the answer before the learner was ready. The explicit "Show
  Definition" / "Start Test" buttons and the Space/Enter shortcuts are the
  only reveal paths.
- **Progress bar (2026-08-25)** — after Start Test, a progress bar counts
  down a total budget of **T = 10 s × totalTests** (totalTests = the number
  of test slots for the card, 1 or 2). It is **blue** while more than
  **5 s × totalTests** remain — i.e. still inside the fast window that earns
  the +1 bonus — and **green** once past that threshold (racing the
  10 s/test slow mark). The bar follows the same session timer
  (`testSessionStartRef`) used by `scoreTestResult`, so per-test
  regeneration restarts it.
- **Pronunciation targets the lemma (2026-08-25)** — the pronunciation test
  asks for the reading of the **lemma** (dictionary/head form, e.g. 押し切る),
  never the inflected surface form (押し切られ). The definition test keeps the
  surface form as its target. Shared helpers: `lemmaFormOf` (lemma) and
  `surfaceFormOf` (surface). Both the current-card generation and the
  prefetch use the same target, so prefetched pronunciation tests are cache
  hits when the card is tested.
- **Question and answer name the same word (2026-09-02 fix)** — the lemma was
  previously inferred from `forms[0]` of the saved record when no explicit
  head exists, but `forms[]` is length-sorted at save time, so `forms[0]`
  can be a kana/inflected variant (研ぎすまし, 見せつけ) while the ground-truth
  reading comes from the resolved entry's true lemma (研ぎ澄ます → とぎすます,
  見せつける → みせつける) — the question probed one word and the correct
  answer belonged to another. The pronunciation target is now the **resolved
  dictionary entry's headword** whenever an entry resolves (`pronunciationTargetOf`
  in `packages/utils/src/srs-test-mode.ts`, used by both loadSlot and the
  prefetch on web and mobile); the record inference remains only the
  fallback for cards whose entry cannot be resolved. Cache keys include the
  word form, so previously-generated mismatched questions regenerate once.
- **Japanese surface-form gate (2026-08-25)** — for Japanese, the
  pronunciation test only appears when the **surface form as it appears in
  the context sentence** contains kanji (e.g. 然るべき). A kana-only surface
  (しかるべき) suppresses the test even when the lemma (然るべき) contains
  kanji — the learner reads the surface, which already reveals the reading.
- **One test at a time (2026-08-25)** — tests are handled **strictly
  sequentially, both generated and answered one at a time**: the pronunciation
  test is loaded (from the cache or fresh) and answered first; the definition
  test is only loaded after the pronunciation one is answered, then answered
  itself; only then can the card be rated. Only ONE generation
  request is ever in flight for the card, so an error in one test is
  isolated to that test — the other test's loading/answering is never
  blocked by it (and no tokens are wasted on a parallel request that would
  be discarded). A test that fails after the automatic retry shows its error
  box and must be retried (or skipped) before the card can be rated; the
  already-answered pronunciation test is not affected.
- **Error display (2026-08-25)** — on a generation error the UI
  automatically shows "There was a problem, trying again…" and retries
  **exactly once**. If it still fails, the test shows a generic error
  (no error specifics) with a **Retry** button and a **Skip** button, plus a
  very small **Diagnostic** link that reveals — in plain text — the test kind,
  the word, how many attempts were made, the prompt sent to the LLM, the raw
  LLM response, and the error (`formatSrsTestDiagnostic` in
  `packages/utils/src/srs-test-manager.ts`, so both apps render the same
  report). The expanded block carries a **Copy** action that copies that
  plain-text report (the button flips to "Copied" for 1.5 s), so a failure can
  be pasted into a bug report without transcribing the screen. On mobile the
  programmatic fallback ([Offline test generation](#offline-test-generation-programmatic-confounders))
  runs between the retry and the error box: when it can build a valid question,
  the error box never appears for that test.
- **Skip (2026-08-25)** — a failed test can be **skipped** instead of
  retried. The skipped test is excluded from the flow and **does not count
  toward the scoring** (`totalTests` is the number of non-skipped tests), so
  the card can be rated on the remaining tests alone. Skipped slots render a
  "Skipped" label.
- **Terse language-specific prompts (2026-08-25)** — `buildSrsQuestionPrompt`
  is kept short and names the L2 in the opening line ("…tests the
  pronunciation of a Japanese phrase"); the answer notation is chosen from
  the L2 (hiragana for Japanese, pinyin for Chinese), so a Japanese prompt
  never mentions Chinese rules and vice versa. Each client-side rejection
  (bad JSON, wrong kind, blank question, non-hiragana, duplicate choices,
  substring "obvious wrongs", derived/inflected forms) is prevented by one
  short directive. The auto-retry hint in the manager is equally terse and
  language-specific.
- **Pronunciation question is app-owned (2026-08-26)** — for the
  pronunciation test the app composes the question text and, when the
  dictionary has a kana reading, the correct answer; the LLM supplies only
  distractor candidates (5 are requested; the app validates them and picks the
  3 choices). The question text is deterministic via
  `buildPronunciationQuestionText` (always the headword, L1-localized via
  `PRONUNCIATION_QUESTION_I18N`), so it can never drift into asking about a
  compound's components (e.g. 「手」和「落ち」 for 手落ち). The correct answer is
  the headword's ground-truth reading from `pronunciationReadingOf` — for EDICT
  it reads `alternate` / `phonetic_detail.kana` (the `pronunciation` field is
  romaji like "soru", not the kana the test needs); CEDICT uses pinyin. The
  manager assembles `correctAnswer` from the supplied reading and `prompt` from
  `buildPronunciationQuestionText`.
- **Pronunciation hybrid (2026-08-26)** — when a Japanese word has NO kana
  reading (e.g. an LLM entry whose only reading is romaji, like 羽交い締め), the
  app cannot supply a ground-truth answer, so the model generates BOTH the
  `correct_answer` and the confounders — still anchored to the lemma headword
  (the prompt always names the lemma, never the surface form or a compound's
  sub-components). This keeps a pronunciation question for every deep-orthography
  word instead of dropping it. The manager keys the test cache on the
  ground-truth mode (`gt=<reading>`) so a grounded and an ungrounded question
  never collide. The definition test is
  unchanged — the model still returns question + correct answer + confounders,
  since a word has several definitions and the model must pick the
  contextually appropriate one.
- **Definition confounders confound answer length (2026-08-30)** — the
  definition prompt (`buildSrsQuestionPrompt`, definition branch) adds a
  **length-mixing directive**: each option must be comparable in length and
  precision, and no single option may be noticeably longer, shorter, or more
  precisely worded than the rest, so answer length cannot reveal the correct
  answer. The manager additionally runs a conservative client-side guard
  (`validateSrsDefinitionChoices` in `packages/utils/src/srs-test-mode.ts`)
  that rejects — triggering the existing one-shot auto-retry — only the
  egregious case where the correct answer is the **unique longest** option and
  at least **1.5×** the length of the next-longest. This stops the learner from
  cheating by always picking the longest/precisely-worded option.
- **Card-test cache + prefetch (2026-08-25)** — all test generation,
  regeneration, and retry requests route through the shared
  `SrsTestManager` (`packages/utils/src/srs-test-manager.ts`): a
  **single-flight priority queue** (one LLM call at a time; precedence
  user-initiated regeneration > current card > prefetch), a **per-card test
  cache** (keyed `l2:l1:cardId:kind`, persisted per platform — localStorage
  on web, AsyncStorage on mobile) used throughout, **automatic one-shot
  retries**, and **prefetching of the next two cards' tests** whenever test
  mode is active, so the next Start Test is instant. Stale prefetches for
  cards the user has left behind are cancelled instead of burning tokens.
- **Owner-approved demand amendment (2026-12-25, SPEC-154 §5c; verified local implementation):** supersedes the historic next-two-cards/all-test-kinds prefetch behavior above. Before active explicit Start Test intent, mount/reveal/recall must not enqueue speculative future choice questions. In an eligible visible active choice test, prefetch only the first required test kind for the next likely eligible choice card; preserve SrsTestManager exact per-card cache, single-flight priority, validation/diversity/retry/fallback, current test and manual regeneration. Invalidate/cancel queued speculative jobs on focus/visibility loss, unmount, rate/advance, recall/mode/account change, checking generation/lease after asynchronous hydration and before dispatch; already-dispatched work may complete. Mixed mode only prefetches actual choice-eligible cards. This policy changes prefetch volume, not grades, ordering, question quality or user choices. Test no speculative calls before Start Test, one likely next choice only, stale cancellation and authorized current test behavior. Historical implementation checklists below describe the earlier policy. Local implementation `4ad6f6400` waits for the final current choice question to be ready, prefetches only the immediate next eligible first kind, and skips speculative pronunciation without exact saved-sense reading. The independent Review/dictionary validation passed 64 focused regressions (including 29 SRS manager and two Review demand checks) and the previously run 112 SRS mode checks; full web/mobile TypeScript passed. No native device/release or production savings claim.

- **Marking rules (2026-08-25)** — `scoreTestResult(correctCount,
  totalTests, totalMs)` (shared `packages/utils/src/srs-test-mode.ts`):
  - each test scores **0 (wrong) / 1 (right)**;
  - the total is **scaled so a perfect score would be 2**
    (`round(correctCount * 2 / totalTests)`), so single- and multi-test cards
    share one 0–2 scale;
  - a scaled score above 1 (all tests correct) is **time-adjusted**:
    slower than **10 s × totalTests** deducts a point (slow), faster than
    **5 s × totalTests** adds one point (fast);
  - map the points → **again (0) / hard (1) / good (2) / easy (3)**.
- **Regeneration (2026-08-25)** — each question block carries its own
  "Regenerate" control (web + mobile). Tapping it replaces **that** test
  (definition or pronunciation) with a fresh cache-busted variation, clears
  the regenerated question's answer and every later answer/score, restarts
  the test from that question, and hides the revealed back so the user
  re-answers before rating. The whole-test retry (Try Again) remains for
  generation failures.
  **Web and native question layout (2026-12-26)** — the prompt uses the full
  card width with relaxed line spacing on both surfaces. Its own right-aligned, localized
  "Regenerate question" action appears on a separate row below it, leaving
  long multilingual prompts room to wrap naturally. This is presentational
  only; per-question regeneration, loading/disabled states, and rating
  behavior remain unchanged.
  **Avoid duplicate context in definition questions (2026-12-27):** when
  the full saved context is already displayed above a Choose-mode (including
  Mixed-mode Choose) definition question, and the generated question simply
  quotes that same sentence and asks about the target, display the existing
  localized `review.test_definition_prompt` with the exact contextual surface
  form. Match the actually displayed sentence, allowing quote styles, whitespace
  and terminal sentence punctuation differences. Preserve questions with a
  different or additional quoted passage and questions without a displayed
  context; do not alter pronunciation questions. This is a presentation-only
  shared web/native rule for fresh and cached questions: keep the original
  question, full context supplied to generation, answer choices, grading,
  cache keys, retry and regeneration unchanged; never request another question
  merely to shorten its display. The web and native question-layout
  regression checks assert that the full-width prompt row calls the shared
  projection with the current displayed context, actual surface form and
  localized template (not the unprojected cached prompt).
- **Pronunciation confounders (2026-08-25; repaired instead of rejected
  2026-10-21)** — confounders are validated against
  `isObviousPronunciationWrong()` / `validateSrsPronunciationChoices()`:
  a confounder that contains the correct reading as a substring (e.g.
  `つきものぬ`/`つきものだ` from `つきもの`) or is a truncated fragment is
  unusable. The prompt additionally instructs: for **mixed kana/kanji words**
  the written-kana part is fixed — confounders must keep it identical and vary
  only the kanji readings with real or plausible readings of the same kanji
  (e.g. `憑き物` = `つきもの` → `つきぶつ`, `つきもつ`, `つきもち`), and must
  never extend/truncate/reorder the correct reading.
  **The model is asked for 5 candidate readings, and the app builds the
  4 choices itself** (`selectPronunciationConfounders` in
  `packages/utils/src/srs-test-mode.ts`): candidates that repeat the correct
  reading, are a fragment/extension of it, or use the wrong script are dropped
  — a duplicate of the correct answer is no longer fatal — and a Japanese set
  still short of 3 is topped up with deterministic kana variants
  (`japaneseReadingVariants`: 促音 insertion, voicing swaps, and gojūon vowel
  swaps such as あんたん → あんてん). Asking for exactly 3 made one bad
  candidate fail the whole question; for a two-kanji word like `暗澹` the
  model's most natural "near-miss" IS the correct reading `あんたん`, so the
  old prompt failed repeatedly no matter how many times it was regenerated.
- **Retry carries the rejection back (2026-10-21)** — a retry (the automatic
  second attempt and a user-initiated retry after a failure) sends the model
  the rejected output plus the concrete reason ("only 1 of 3 usable confounders
  … duplicate of the correct reading "あんたん""), the correct reading named as
  forbidden, and asks for 5 different candidates. This makes a retry a
  different request rather than a resample of the same prompt, which is what
  made the same bad candidate set come back on every regeneration.

### Offline test generation (programmatic confounds)

Choose mode is the one review mode that needs the LLM: definition confounders
must be plausible-but-wrong *for this sentence*, which needs a model. Offline
(Offline Mode, or a dead/failing `/chatgpt`) generation fails and the card shows
the error box with Retry/Skip — so an offline learner can only rate new cards by
skipping every test. Since 2026-09-16 a failed generation falls back to a
**programmatic** question built from data the device already has.

- **Trigger** — the fallback runs when generation fails after the manager's one
  automatic retry, whatever the reason (Offline Mode, no network, a failing or
  slow endpoint), so one code path covers all of them. The mobile transport
  rejects immediately when the app already knows it is offline, so the fallback
  is reached without waiting for a request timeout.
- **Never cached** — a fallback question is not written to the card-test cache.
  Coming back online must produce a real LLM question, not replay the offline
  one. The manager logs `fallback-question` / `fallback-unavailable` /
  `fallback-failed`, and the request result carries
  `source: 'llm' | 'fallback'` so the review pages can log which one answered.
- **Pronunciation (Japanese)** — the correct answer is the headword's kana
  reading, which the app already owns (`pronunciationReadingOf`). The
  confounders are **readings of other offline-dictionary entries that share a
  kanji with the headword** (real readings a learner would actually weigh),
  best-first by shared characters then `stringSimilarity`, topped up when needed
  by deterministic kana variants of the correct reading (voicing/rendaku swaps,
  促音 insertion, gojūon vowel swaps) — the same `japaneseReadingVariants` the
  LLM-response repair uses. The existing validity rules apply unchanged: hiragana only,
  every choice distinct, and no choice that contains or is contained by the
  correct reading (`isObviousPronunciationWrong`) — which is why
  appended-long-vowel variants are never used. An entry with **no** kana reading
  (the LLM-hybrid case) has no fallback: offline the app cannot know the answer,
  so the error box stays.
- **Definition** — the correct answer is the target's own first definition
  (resolved entry / offline dictionary), and the confounders are the **first
  definitions of the most similar saved words** (shared characters first, then
  `stringSimilarity`), resolved through the offline dictionary by entry id. The
  target word is excluded, candidates are deduped, and only definitions whose
  length is comparable to the correct answer are used so the answer-length guard
  (`validateSrsDefinitionChoices`) still holds. **At least two confounders are
  required**: if the saved-word pool cannot supply them, no question is built
  and the normal error box is shown instead of a 2-option quiz.
- **Deviation from the online contract** — a programmatic definition confounder
  is not *contextually* wrong for this sentence; it is wrong because it belongs
  to a different word. That is a weaker distractor than the model's, and it is
  the price of a usable card offline. The online path (prompt, validation,
  caching) is unchanged.
- **Platforms** — mobile only, the offline-capable client
  ([SPEC-053](053-mobile-offline-mode.md)). Web is online-only (disparity 7) and
  keeps the error box.
- **Question text** — app-owned and localized, like the pronunciation question:
  the definition fallback question comes from `review.test_definition_prompt`
  (`What does "{word}" mean in this sentence?`), never from the model.

### Spell mode

Spell mode asks the learner to **type the exact word that was blanked** in the
context sentence — the surface/inflected form as it appears there (e.g.
押し切られ, not the lemma 押し切る). It is graded by string similarity, then
time-adjusted by the countdown, then mapped to the same four rating buttons as
choose mode.

- **Pre-test state** — the card front shows the context sentence with the
  target term rendered as a **blank** (the highlighted term's text is hidden,
  replaced by a width-matched blank), plus the context translation with the
  target term bolded (identical to the other modes). This is the only review
  mode where the translation is shown *before* the card back is revealed. When
  L1 == L2 the target term is blanked *and* the context-translation slot shows a
  contextual rephrasing of the target word (see [Context
  translation](#context-translation)) so the blanked word never appears there.
  - **Meaning aids (2026-09-10).** These modes test the word's *written form*,
    never its meaning, so the card front also carries the meaning:
    - the **quick gloss** renders right after the blank, exactly as it does for
      any other saved word, gated by the learner's own quick-gloss setting
      (`tokenizedText.quickGloss`) — a learner with quick gloss off sees nothing
      new. Implemented as `quickGlossOnBlank` on both `TokenSpan`/`TokenizedText`
      (web) and `TokenizedText` (mobile); it only lifts the *blank* suppression,
      so a quiz blank (`mode: 'quiz'`) still hides its gloss and every other mode
      keeps the reveal-gated behavior. The blank still hides the spelling **and**
      the reading — a meaning gloss reveals neither.
    - a **definitions line** under the context translation lists the resolved
      entry's definitions, joined by the shared `formatDefinitionList` (fullwidth
      `；` for zh/ja/ko L1s, ASCII `; ` otherwise) in the same muted small text as
      the translation. It is skipped when the entry carries no definitions, and
      **suppressed when L1 == L2**: the rephrasing guard above exists so the
      target word never appears, and a definition written in the target language
      (言い出す → 言い始める) would give the spelling away. To have the line in the
      learner's language rather than the batch lookup's English, the per-card
      L1-translated entry fetch also runs before the reveal for spell/scrabble
      cards (same request, earlier).
  - Both aids disappear with the blank on submit: the term is revealed and the
    gloss/definitions return to the normal reveal-gated path (the card back shows
    the full dictionary entry).
- **Start Test gate** — a "Start Test" button (Space/Enter also works) begins
  the session. Until it is pressed the input is not shown, so the learner can
  read the sentence and reflect first (matching the choose-mode gate).
- **Countdown progress** — after Start Test the same blue/green progress bar
  from choose mode counts down a budget of **T = 20 s** (spell mode has exactly
  one test, and the allowance is **doubled** from the choose-mode 10 s because
  typing the exact blanked surface form — often through a CJK IME — is much
  slower than tapping a choice), blue while more than **10 s** remain.
- **Input + hint** — a segmented character-count input (the number of boxes =
  the correct answer's character count) with a **Submit** button, plus a muted
  hint underneath. The prompt label, the character boxes, the Submit button, and
  the hint are all **horizontally centered** (the Submit button width is clamped
  to a max so it reads as a centered action rather than a full-width banner).
  The hint is the **first character of the answer or its reading**, with a
  label that names its kind. The hint's KIND drives both the label and the
  source (shared helper: `spellHintInfo`, returns `{ char, kind }`):
  - **phonetic / reading hint** (`kind: 'phonetic'`) — for languages that
    support phonetic ruby/annotation (`isPhoneticsEligible`; e.g.
    Japanese/Chinese/Korean, where the orthography doesn't reveal the reading;
    the canonical list is [SPEC-136](136-ruby-pronunciation-guides.md))
    **when the matched dictionary entry exposes a reading**: the first
    character of `pronunciationReadingOf` (EDICT kana / CEDICT pinyin /
    romanization), taken from the **dictionary entry**. Labeled *reading
    starts with* (e.g. 读音以…开头 / `review.spell_hint_phonetic`).
  - **orthographic / spelling hint** (`kind: 'orthographic'`) — otherwise:
    phonetics-suppressed languages (Latin-script, Burmese) or a phonetic-ruby
    language whose entry has no reading. The character is the first character
    of the **answer** (`spellBlankText` — the exact surface form blanked in the
    sentence), **never the dictionary lemma**, so it always matches the surface
    form the learner must type. Labeled *spelling starts with* (e.g.
    书写以…开头 / `review.spell_hint_orthographic`).
  - **No hint** — when the answer is a single character (its first char IS the
    whole word and would give the answer away) and no pronunciation hint is
    available; `spellHintInfo` returns null.
  When the hint is the **orthographic** (answer-first-char) type, it is also
  shown as a **muted type-over placeholder in the first character box**
  (`SpellCharInput` `firstCharPlaceholder`), so the learner sees the first
  character and types over it. A phonetic/reading hint (e.g. kana `お` for a
  kanji surface) is a different script from what is typed in the kanji-surface
  case and is never used as a placeholder — it stays hint-only.
  The input is a **single real text field** whose characters span across the
  boxes (one character per box, left to right), so IME composition works
  normally — the native control owns the value and composition, and the boxes
  are a pure visual distribution of it. **Enter-to-submit with IME safety
  (web):** the web input submits on Enter
  only when the browser's `KeyboardEvent.isComposing` is false *and* the
  legacy `keyCode === 229` IME indicator is absent, so an IME's "enter to
  confirm" never fires an early answer. **Mobile** stays button-only (React
  Native's `TextInput` does not expose `isComposing`, so Enter is left off to
  avoid the same accidental submission). Only the **Submit** button is the
  always-available submit path on both platforms.
- **Where the input lives (mobile, 2026-09-17, ADR-0047)** — the answer row
  (prompt, character boxes, Submit, hint) is **not** part of the card's scroll
  content. It is a sibling of the card in one column, and an `Animated.View`
  whose height is the keyboard height closes the bottom of that column, so the
  answer row sits directly on top of the software keyboard and the card region
  (`flex-1`) shrinks into what is left. It was previously the last item inside
  a scroll view whose viewport was the full window height: iOS does not resize
  the window for the keyboard, so the maximum scroll offset placed the answer
  row *underneath* the keyboard and there was no scroll range left to reveal it
  — "scrolling doesn't help" was the symptom, not the bug. Pinning it is the
  only arrangement that holds for any context length, any IME size, and both
  platforms; the card above stays fully scrollable, so nothing else can hide
  behind the keyboard either. Submitting the answer dismisses the keyboard
  explicitly, so the graded feedback and the rating buttons are readable in the
  space it vacated.
  - **The lift is the keyboard's height, never an inferred frame.** A first
    attempt wrapped the column in `KeyboardAvoidingView`, which derives its
    padding from `frame.y + frame.height - keyboardTop`; the frame is
    parent-relative whenever its native `viewPositionInWindow` lookup fails
    (a failure the library swallows), which left the padding short by the app's
    chrome — the prompt and boxes cleared the keyboard while Submit and the hint
    did not. The spacer has no frame to get wrong (ADR-0047).
  - **The rating buttons sit in the same column**, above the spacer. They are
    still pinned to the bottom (below), but a submit no longer leaves them
    behind a keyboard that is still up.
  - **Scrabble is deliberately unchanged** — its tiles are dragged, not typed,
    and its hidden field never summons the soft keyboard, so it stays inside the
    scroll view with the card's native scroll-gesture blocking intact
    ([disparity 20](#web--mobile-disparities)).
  - **Diagnostics** — `[LP Mobile] [srs]` logs the answer row's pinned state, the
    keyboard height the library reports, the row's bottom edge measured against
    the keyboard's top edge (`clearance`, where `>= 0` means it clears), and
    React Native's own keyboard height as a cross-check of the height the spacer
    is built from. A library height of `0` is the one failure
    mode that looks identical on screen to a covered layout (missing
    `KeyboardProvider`, or a dev build older than the library), so it is logged
    rather than inferred.
- **Correct answer derivation (2026-09-06; highlight-aligned 2026-09-10)** — the
  correct answer is the exact text blanked in the context sentence, derived with
  the **same forms the context highlight matches** (`spellBlankText` in
  `packages/utils/src/srs-test-mode.ts`): among the word's matchable forms
  (saved forms, context/instance surface forms, head, the resolved entry's
  head/alternate/kana/han_script variants) the **longest form that actually
  appears in the context** wins — so `たじろかせる` is the answer, never the
  reduced record form `たじろか`. For Japanese the context is folded to
  hiragana to find the form but the returned text is the exact substring as it
  appears in the sentence.
  - **The token-resolved path must return the highlighted span, not a
    fragment.** When a recorded form cannot be matched as a literal substring
    (a lemma-only record such as 傾げる/かしげる for the surface かしげた) the
    surface is resolved from the tokenized context instead — via
    `spellSurfaceInContext`, which **runs the highlight's own merge first**
    (`mergePhraseTokens` with the word's matchable forms) before reading the
    matching token. Reading the **raw** token stream was a bug: a lemmatizer that
    fragments an inflected surface (`そぐわなかった` → `そぐわ` + `なかっ` + `た`)
    lets the first fragment win whenever it is itself a saved form, so the card
    that highlights `そぐわなかった` graded the learner's typed
    `そぐわなかった` against `そぐわ`. The merge collapses that span into one
    atomic token — exactly as the highlight does — so the answer, the character
    box count, the hint, and the scrabble blocks all describe the text the
    learner sees highlighted. When the tokens do not tile the context text the
    merge bails and the previous raw-token behavior is kept.
- **Script-tolerant matching (2026-09-06, option C)** — the comparison is
  script-forgiving, so a learner is not penalized for typing the other script:
  - **Japanese** folds hiragana ⇄ katakana (`scriptVariants` / `kanaVariants`,
    synchronous Unicode math in the shared utils);
  - **Chinese (zh/yue)** compares simplified & traditional variants, built by
    the app via the same lazy OpenCC conversion the render layer uses
    (`toTraditional`/`toSimplified`, ADR-0019), so the matcher agrees with what
    is shown in the context sentence. `scoreSpellResult` takes the variant
    arrays and takes the **best `stringSimilarity` across every variant pair**
    (`bestScriptSimilarity`).
- **Grading (2026-09-06 tightened)** — on submit, the best script-folded
  similarity maps to a base of 0–2, then the countdown only moves a *correct*
  answer, so a wrong or typo'd answer can never be rescued by typing fast:
  - **≥ 0.9** → 2 (correct — essentially exact, any script);
  - **0.7–0.9** → 1 (close — a small typo), regardless of time → hard;
  - **< 0.7** → 0 (wrong), regardless of time → again;
  - for a **correct** answer (base 2) the countdown applies the doubled
    spell-mode bands: **faster than 10 s → easy (3)**, **slower than 20 s →
    hard (1)**, otherwise **good (2)**;
  - map points → **again(0) / hard(1) / good(2) / easy(3)** — the same button
    mapping as choose mode. Shared helper: `scoreSpellResult`
    (`packages/utils/src/srs-test-mode.ts`).
- **Reveal** — submitting reveals the card back (the dictionary entry) and the
  rating buttons. When the answer is **incorrect** it shows both the learner's
  typed answer (`review.spell_your_answer`) and the correct answer
  (`review.spell_correct_answer`); when correct it shows a single
  Correct line.
- **Mark as correct override (2026-09-xx, both review pages)** — when spell or
  scrabble mode judges an answer incorrect, the learner can tap a small
  **Mark as correct** button (`review.mark_correct`). It flips the result to
  correct and promotes the suggested rating to **Good** (matching a correct
  answer), so an accepted variant the similarity grader rejected (e.g. 締め付け
  vs 締めつけ) can be rated as Good directly rather than through a rating override. The override
  applies only before the learner rates the card.

### Scrabble mode

Scrabble mode is a second "type/arrange the word" variant, added alongside
spell mode. It is **exactly** spell mode except for how the learner produces the
answer:

- **Block pool** — the answer's characters are shuffled into letter blocks (one
  block per Unicode code point, same size as the spell character boxes). The
  block order is randomized once when the test starts (it is not re-shuffled on
  every render). Duplicate characters are distinct blocks (each carries a stable
  identity) so a word like いって shows two っ blocks.
- **Interaction** — the learner fills a row of empty slots by dragging/tapping
  letter blocks into the slot row:
  - a block taken from the **pool** goes into the slot it is dropped on, or into
    the **next empty slot** when released off the slot row; and
  - any interaction with a block **already in a slot** returns it to the pool.
  Because a short click that drifts a few pixels still places the block (it is
  not mistaken for an aborted drag), a misplaced block can be fixed before the
  last slot auto-submits.
- **Gesture layer (mobile)** — the tiles are driven by
  `react-native-gesture-handler`, **not** `PanResponder`. The card body is a
  `ScrollView`, and on iOS the JS-responder route cannot win against it:
  `onShouldBlockNativeResponder` is a no-op there (RN's `PanResponder.js` marks
  it Android-only and Fabric's `RCTMountingManager.mm` only calls
  `setIsJSResponder:`), `RCTScrollViewComponentView` disables scroll interaction
  only for a JS responder that is an *ancestor* of the scroll view, and a
  `PanResponder` grants the ScrollView's termination request by default. In
  practice the tiles took no taps at all and a drag was terminated into a "tap"
  as soon as the card scrolled (commit `475653ff`'s flag fixed neither). The
  current wiring is `Gesture.Exclusive(Pan().minDistance(8), Tap())` per tile
  (two recognizers because a pan only reaches ACTIVE on a touch-move, so a
  pan alone drops a tap that never moves), with `runOnJS(true)` (no worklets —
  ADR-0016) and the card's `ScrollView` declared as a native gesture
  (`Gesture.Native()` inside a `GestureDetector`, the `PaginatedReader`
  pattern) that each tile gesture `.blocksExternalGesture()`-es. The host also
  disables the card's scrolling for the duration of a tile gesture.
  A cancelled drag snaps back and never places or clears a block.
- **Tile classes must not carry `cursor-*` / `active:` / `hover:` / `focus:`**
  (mobile). Those are web-only, and on native a pseudo-class makes css-interop
  upgrade the `View` to a `Pressable` — which is safe during the initial render
  but fatal after it. A slot starts empty (`cursor-default`) and gains
  `active:cursor-grabbing` when a block lands on it, so the first successful tap
  triggered that late upgrade, and css-interop's warning called
  `stringify(props)`, whose recursive walk reached the navigation context and
  threw `Couldn't find a navigation context`, unmounting the review page
  (fixed 2026-09-15, commit `0baabcc1`). Any dynamic class swap on a mobile
  `View` has to stay inside plain utilities. The same trap exists in
  `components/dictionary/DictionaryEntryCard.tsx:283`, which swaps its root
  between `View` and `Pressable` on `isHeadOnly` while adding ` active:bg-muted`
  in the same branch.
- **Auto-submit** — filling the **last** slot automatically submits the arranged
  word. There is **no submit button** (unlike spell mode, which has one).
- **No hints** — scrabble mode shows **no** first-character hint (neither the
  `spell_hint_phonetic` nor the `spell_hint_orthographic` line) and no
  placeholder in the first box. This suppresses the *reading/spelling* hints
  only: the meaning aids shared with spell mode (the context translation, the
  quick gloss after the blank, and the definitions line) still apply — see
  [Pre-test state](#spell-mode).
- **Physical-keyboard fill (non-IME only, 2026-09-xx)** — for L2s that do not
  require an IME (`supportsScrabbleKeyboard`: every language except
  Chinese/Japanese/Korean and the Han-script varieties), the learner can also
  fill the slots by typing on a **physical keyboard** in addition to dragging/
  tapping blocks. A hidden focused text field (web `<input>`; mobile `TextInput`
  with `showSoftInputOnFocus={false}` + `caretHidden`) captures keystrokes
  without summoning the soft keyboard or IME. Each printable keystroke moves a
  matching pool block into the next empty slot (**case-insensitive**), and
  Backspace returns the rightmost filled block to the pool. The block pool stays
  the **source of truth** — typing drives the same placement + auto-submit as a
  tap/drag, so no new answer string or grading path exists. This feature is
  absent for IME-required L2s (CJK), which stay arrange-only. The existing "no
  submit button / no hint" behavior is unchanged. On **mobile** this targets a
  hardware keyboard (the on-screen keyboard is suppressed); reliability depends
  on the device/OS hardware-keyboard support (see the Web ↔ Mobile disparities
  note). The review page's rate/reveal/undo shortcut listeners ignore keystrokes
  that originate in this hidden field, so typing is never mistaken for a rating.
- **Single-character answers (2026-09-xx; typology split 2026-09-10)** — a
  one-character answer can never be *arranged* meaningfully (the learner would
  tap the lone block to submit), so it is decided by the language's
  **morphological typology** (`isInflectingLanguage` /
  `NON_INFLECTING_LANGUAGES` in `packages/utils/src/srs-test-mode.ts`):
  - **Inflecting language** (every language not in the analytic set — ja, ko,
    ru, bg, uk, be, mk, sr, el, hy, ka, ar, fa, he, hi, bn, ta, te, ml, …) → the
    card runs as **spell mode** and the learner **types** the single character:
    `scrabbleFallsBackToSpell` returns true and `scrabbleAnswerText` returns the
    blanked surface unchanged. Rationale: in an inflecting language the blanked
    surface is frequently a non-head form, and the **dictionary head's reading
    then disagrees with the word as written in the sentence** — the surface 渋
    (しぶ) whose saved entry is the lemma 渋い (しぶい) would ask the learner to
    arrange しぶい, a reading the context never shows. Typing the character is
    exactly "the form that was blanked", which is what spell mode grades.
    This override applies **regardless of how scrabble was selected**: Mixed
    mode's `reps === 1` step and an explicit **Scrabble** selection both route to
    spell, so an explicit selection can never start a one-block test.
  - **Non-inflecting (analytic) language** (Chinese and the other Han varieties,
    Thai, Khmer, Lao, Burmese, Malay/Indonesian, Vietnamese, …) → unchanged: the
    block pool is derived from the **matched dictionary entry's phonetics**
    (`scrabbleAnswerText`) — pinyin for zh/yue, romanization for the other
    phonetics-eligible L2s — so the learner arranges the reading (e.g. 我 → wǒ).
    The substitution applies only to **phonetics-eligible** languages
    (`isPhoneticsEligible`); if the matched entry exposes **no phonetics** (a
    phonetics-suppressed language such as Latin-script or Burmese, or an analytic
    entry with no reading) the card runs as **spell mode** instead
    (`scrabbleFallsBackToSpell`). The same resolved string is used both to build
    the blocks and to grade the arranged answer, so correctness compares the
    phonetics against the phonetics.
  - **Both paths derive from the blanked surface.** The answer comes from
    `spellBlankText` (preferring the token-resolved surface,
    `spellSurfaceInContext` — the highlight-aligned resolver, see [Correct answer
    derivation](#spell-mode)) — the exact text the context blanked, never from a
    reduced record form and, in the inflecting case, never from the entry's head
    reading.
  - **The entry (and its reading) must be loaded first — analytic languages
    only.** For a non-inflecting single-char card whose LLM-generated entry is
    not loaded, the exact-id fetch (the only path to that entry) would otherwise
    run only on reveal, *after* the test; so the card **waits**: it keeps
    scrabble mode, holds a **spinner** in place of the Start Test button, and
    fires the exact-entry lookup early (`scrabbleNeedsEntryFetch`), then
    re-evaluates reactively once the entry lands — phonetics →
    phonetic-scrabble, none → spell (`scrabbleFallsBackToSpell` is only evaluated
    *after* an entry is available, so "not loaded" is a wait, not a fall back).
    `scrabbleNeedsEntryFetch` is **always false for an inflecting language**: a
    single-char card there is spell mode, whose answer comes from the context
    sentence rather than the entry, so it must never hold the spinner. On
    **mobile + offline**, if the offline lookup tried and found no entry, the
    card falls back to spell instead of spinning.
  - **Single-char spell cards (the inflecting route).** The answer is one
    character, so the spell input shows **one box**; `spellHintInfo` returns a
    **phonetic** hint only when the entry exposes a reading (for ja, the head's
    kana first character — e.g. `し` for 渋い) and otherwise null (there is no
    single-character orthographic hint — see the no-hint rule above). Because the
    early exact-id fetch is gated on the analytic scrabble path, an uncached
    **LLM** entry loads on reveal like any other spell card, so a single-char
    inflecting card can show its hint only after the answer was submitted; a
    cached entry (EDICT/CEDICT, offline dictionary) is available immediately.

Everything else matches spell mode: the **Start Test gate** (context first, then
a Start Test button), the **blanked context sentence** with the bolded
translation, the **same-language rephrasing** for L1 == L2, the **20 s countdown
bar** (`SPELL_TEST_TOTAL_MS`/`SPELL_TEST_FAST_MS`), grading via
`scoreSpellResult` with the same script-tolerant similarity bands, and the same
reveal + correct/incorrect feedback on the back. Both share helpers
`scoreSpellResult`, `spellBlankText`, and `buildSpellVariants`; the block pool is
built with `shuffleScrabbleBlocks` in `packages/utils/src/srs-test-mode.ts`, and
the arrangement UI is a dedicated `ScrabbleCharInput` component on each platform
(web `apps/web/src/components/review/scrabble-char-input.tsx`, mobile
`apps/mobile/components/review/ScrabbleCharInput.tsx`).

### Mixed mode

Mixed mode is the **default** review mode. It is a per-card choice among the
test-backed modes, driven by how many times the card has been **reviewed**
(lifetime `reps` count on the card):

- **`new` card** (`reps === 0` or state `new`) → behaves like **choose mode**
  (multiple choice) — the extra scaffolding introduces freshly-saved words
  gently;
- **card reviewed exactly once** (`reps === 1`) → behaves like **scrabble mode**
  — the learner arranges the word's shuffled characters. **Exception:** a
  single-character answer in an inflecting language runs as spell mode instead
  (see [Single-character
  answers](#scrabble-mode)), so this step never starts a one-block test;
- **card reviewed more than once** (`reps >= 2`) → behaves like **spell mode** —
  the learner types the word.

The mode selector lists **Mixed / Choose / Scrabble / Spell / Recall** (Mixed
first, as the default). Internally the selector stores `'mixed'`; the review page
resolves the *effective* behavior mode per card via
`resolveReviewMode(mode, cardState, reps)` (shared `packages/utils/src/srs-test-mode.ts`),
so the choose/scrabble/spell UI, progress bar, prefetching, and rating dispatch
all key off the resolved mode rather than the raw selector value.

- **No user choice on a per-card basis** — the learner picks a single mode; the
  card's review count decides which test runs.
- **Scaffolding for new cards, arranging once, typing thereafter** — new cards
  use the choose-mode Start Test gate + multiple-choice questions; a card
  reviewed exactly once uses the scrabble block arrangement; everything else
  uses the spell-mode blanked sentence + type-the-answer input.
- **Prefetch** — choice tests are prefetched only for the cards that will be
  choice-tested (new cards in mixed mode; all cards in choose mode), so a
  review card in mixed mode never burns LLM tokens on an unused generated test.

### Interaction & input

**Web**

- Keyboard shortcuts: `Space` / `Enter` reveal; after reveal `1` Again, `2`
  Hard, `3` Good, `4` Easy (`Space`/`Enter` also rate Good); `Ctrl/Cmd+Z`
  undoes the last rating. (The `u` unsave shortcut was removed because it was
  dangerous in spell/scrabble modes.)
- Shortcuts are ignored while typing in inputs.
- **Recommended rating with confirmed override (2026-12-27, supersedes the
  2026-09-06 rating lock; owner-approved, web + mobile).** Once a test reveals
  the back, in Choose, Spell, Scrabble, or their Mixed-mode equivalents, keep
  the calculated `suggestedRating` at full opacity and dim the other three
  rating buttons, but do not disable them. Selecting the recommendation
  rates immediately. Selecting any other rating opens a localized confirmation
  naming the recommended and requested ratings; Cancel or dismissal keeps the
  revealed card, test feedback and schedule unchanged. Confirm records the
  requested rating exactly once through the existing FSRS/undo path, without
  rewriting the test score. A stale confirmation must not rate a different
  account, language, card or test session. No change to grading or intervals.
  Web number keys 1–4 use the same confirmation path as clicks, while
  Space/Enter still rate the recommendation. Recall (no suggestion) keeps
  all four ratings immediately available and Space/Enter rates Good.
  During a rating transition, the existing rated guard still applies.
  **Web Firefox resilience (2026-12-27, owner-approved):** a temporary
  rating guard must always release even when schedule preparation or the
  synchronous local rating write fails; keep the revealed card and avoid a
  success toast/advance when the write did not complete. Do not automatically
  retry a potentially partial write. Log a failure and show the existing
  localized generic error; preserve the normal 400 ms successful-transition
  guard, existing Undo and recommendation/override semantics. Apply
  `autocomplete="off"` to all four web rating buttons so Firefox does not
  restore stale dynamic disabled attributes. A fault-injection regression
  must verify release after an exception and successful advancement only
  after the write; verify the actual button attribute. This addresses a
  genuine exception path and a documented Gecko behavior, not a confirmed
  reproduction on the reported Samsung Firefox tablet. Native is unchanged
  for the owner-requested web-only scope; its analogous guard should be
  hardened in a separately authorized native change.
  Verification: actual handler fault-injection and rendered button regressions
  passed, including scheduler/write failures, stale card, post-write feedback
  failure and 400 ms unlock; related review/FSRS/outbox suite 206 tests.
  Gecko Android reload and the reporter's device have not been reproduced.
  Release verification remains pending.

  **Verification (2026-12-27):** Brave local Choose-mode test: alternative
  click/cancel kept the same card; keyboard override confirmed the requested
  rating and undo restored the original history. iPad Air M4 (retained debug
  build 69, live Metro): all four buttons enabled, recommendation emphasized,
  native alert named both ratings, Cancel preserved the revealed card, and
  Confirm applied the requested rating with its FSRS interval. Test-rating
  undo toast expired before device automation could tap it. Focused web/mobile
  regression tests plus shared grading/scheduler suites and seven typechecks
  passed. No new native build or deployment.

**Mobile**

- Touch only: no keyboard shortcuts; undo is available via the rating toast
  only.
- Rating buttons are pinned to the bottom with safe-area padding; the same
  recommended/confirmed-override behavior applies on touch. No plan-based rating gate.
- The card region, the spell answer row and the rating buttons are one column
  closed at the bottom by a spacer of the keyboard's height, so the card shrinks
  to the space above the software keyboard and both bottom surfaces stay above
  it (ADR-0047). The card's own scroll view stays a plain
  `ScrollView` — it participates in the scrabble tiles' gesture blocking, which
  a composite scroll component would disturb.

### Empty states

- **No saved words**: "No Words to Review" + guidance to save words while
  watching videos.
- **No cards due / all done**: reuse one unified completion-style empty state
  whether entering a deck with no due cards or finishing a review session.
  Show a green check, no-more-cards message, suggestion to save words and
  optional next review time on separate lines. No session stats or progress
  line; no Explore Videos action in this state. The outlined Saved Words
  and Dashboard links use bookmark and dashboard icons respectively and
  wrap on narrow screens. Dashboard opens the current learning language's
  dashboard on both web and mobile. Keep the genuinely empty saved-word
  discovery state, loading and error states separate.

**The next-review label is fully localized (2026-12-10).** `formatNextDueLabel`
(`packages/utils/src/format.ts`) renders a near day as the relative day word
plus the clock time. That day word is a translation, not something Intl can be
relied on to produce: Hermes (React Native) has no `Intl.RelativeTimeFormat`, so
the label used to fall back to English "today"/"tomorrow" inside an otherwise
Chinese/Japanese sentence. Both review pages now pass `time.today`,
`time.tomorrow` and `time.yesterday` into the util; `Intl.RelativeTimeFormat`
(browsers, Node) and finally the English word are fallbacks only.

The second half of the empty-state copy ("next review: …", or "save more words")
is a **placeholder inside** `msg.no_cards_due_desc` / `msg.all_done_desc`
(`{followUp}`), not a JSX sibling. Concatenating two translated sentences in
JSX hardcoded one separator for all 18 locales, which rendered
`…可供学习。 下次复习日期：…` in Chinese — a space Chinese typography does not
have, and the same padding appeared around the deck name
(`您的 法语 卡组`). `msg.next_review_date` is a label (`Next review: {date}.` /
`下次复习日期：{date}。`) so it reads correctly with either a relative phrase
(`今天 18:26`) or an absolute date, and the zh/ja values carry no spaces around
`{deck}` or `{total}`. See ARCH-009 § Composing sentences.

### Loading states

- **Web**: spinner while auth, settings, saved words, SRS, or cloud hydration
  are pending;
  unauthenticated users see "Sign in to review words" + a sign-in CTA.
- **Mobile**: spinner while settings, saved words, SRS, or initial deck
  creation load; there is no in-screen sign-in gate (auth is handled by
  app-level contexts).
- Mobile is fully offline-capable: saved words, SRS cards, settings, and
  dictionary entries come from SecureStore/SQLite, and rating changes queue in
  the outbox ([SPEC-053](053-mobile-offline-mode.md)).

### Layout & responsiveness

- **Web**: `max-w-2xl` container with `p-4 sm:p-8` card padding.
- **Mobile**: `PageContainer` capped at `2xl` (672px), `p-4` on phones /
  `p-8` at ≥640px.
- Both follow [SPEC-052 — iPad large-screen
  parity](052-mobile-large-screen-ipad-layout-parity-with-web.md).

### Daily new limit & free tier

- ~~The blue deck is capped at `dailyNewLimit` (default 20, range 1–200 from
  Settings → Review).~~
- Up to `dailyNewLimit` new cards are introduced per local day (default 20,
  range 1–200 from Settings → Review). The blue count shows how many of
  today's new cards remain; it drops as you work through them and does not
  refill until the next local day.
- The review day starts at `review.dayStartHour` (0–23, default 4, Anki's
  "next day starts at") in the device's local timezone — not UTC midnight.
- **Rating is never gated by plan** (2026-09-16,
  [ADR-0034 Revision 1](../adr/0034-pro-gating-freemium-strategy.md)). Review
  is a free feature: every card in the deck can be rated, and no review screen
  shows an upgrade banner. (Before this revision, free users were blocked at 20
  ratings per day with an upgrade banner — that gate is gone.)
- **Free daily new-card allowance = 20** (`FREE_SRS_DAILY_CAP = 20` backend,
  `FREE_SRS_DAILY_NEW_CARDS` client). It bounds how many *new* cards a deck may
  add per local day, **per language**. Once a free user has added 20 new cards
  today, the server refuses further *creations* — a rating that creates a card
  returns `403 {"code": "srs_cap_reached"}`. Reviews of cards already in the
  deck are unaffected, so working through a large deck is always possible.
- The effective daily limit is `effectiveDailyNewLimit(dailyNewLimit, isPro)`
  = the configured value for Pro/trial, and `min(configured, 20)` for free
  users; both clients drive deck construction (`getNewCardBudget`,
  `getActiveNewCardIds`, `countDeckStates`) from that effective value.
- The **only** Pro gate in SRS is the settings control: the slider keeps its
  1–200 range for everyone, but a free user's attempt to set more than 20 is
  denied — the value stays at the ceiling and
  `msg.free_new_cards_limit` explains why, next to an Upgrade to Pro link
  (Settings → Review on both platforms).
- The former per-user counter (`lpSrsReviewsDone:<userId>:<YYYY-MM-DD>`) is
  removed; the allowance is counted server-side from the deck itself.

**Backend allowance contract (revised 2026-09-16, ADR-0034 Revision 1).** The
free allowance counts cards the deck **adds** in the user's current local day —
`count_srs_new_cards_today()` counts `user_srs_cards` rows for `(user, l2)`
with `created_at` inside `[localDayStart, now]`. A write for a `(user, l2,
word_id)` that already has a row is a review and is accepted unconditionally;
only a write that creates the row is counted, and the 21st creation in the day
raises `SrsDailyCapExceeded` →
`403 {"code": "srs_cap_reached", "cap": 20}`. Both a rating and a card minted by
the deck's auto-init create a row, so both are counted; `state.voidRatingId`
(undo restore) is never counted. The upper bound on `created_at` keeps a
fast client clock from parking a card in the future (which would otherwise
count against every later day). `user_srs_review_log` remains the append-only
rating history: every rating is logged and undo voids its row, which is what
`repair_new_cards_with_review_log()` uses to heal cards reset to `new`.
Trial users are Pro-equivalent while active (mirroring the clients' `isPro`
logic from `user_subscriptions`). Pro detection mirrors `/user-subscription`:
lifetime is unconditional, and other types count while unexpired — there is no
`status` filter.

### Orphan reconciliation

Cards are only meaningful for words that are still saved, but unsaving a word
through any path (bookmark toggle, saved list, dictionary popup) can leave its
SRS card lingering and later "come back" as a stale "new" card. Historically the
review pages pruned orphans **client-side** (`pruneOrphans`): delete every card
whose id is absent from a client-local snapshot of saved words. When that
snapshot was partial — incomplete/empty hydration, id or l2 drift, a save still
pending from another device — it could delete cards for **genuinely saved**
words. The safest case, an empty-but-loading list, previously wiped the whole
deck on open.

Since 2026-09-06 reconciliation is server-authoritative for credentialed users:

- **`POST /srs/cards/reconcile`** — body `{ l2, protectedWordIds? }`. The server
  bulk-compares `user_srs_cards` for `(user, l2)` against `user_saved_words` for
  the same `(user, l2)` and deletes every card whose word has no saved-word row,
  honoring `protectedWordIds` (words with a pending unsynced saved-word PUT, e.g.
  saved offline on mobile). It returns `{ deleted, dropped, skipped,
  deletedWordIds }` so the client drops the reconciled cards from local state —
  the client must **not** enqueue its own `DELETE /srs/cards` for them (they're
  already gone server-side).
- **Client flow** — the review pages wait for both saved-word and server SRS
  hydration, then call `reconcileOrphans(l2, protectedWordIds)`. On failure
  (offline, endpoint not yet deployed) they fall back to a hardened local prune
  that never deletes a whole deck (`allowWholeDeckPurge: false`), so a partial
  view can never take out a real deck. Anonymous users (local-only data) use the
  same hardened prune.

The local prune remains as a safety net but is no longer the arbiter of what is
orphaned.

## Web ↔ Mobile Disparities

| # | Area | Web | Mobile | Impact / intended |
|---|---|---|---|---|
| 1 | Context instances | Renders only `word.context` (single context) | Rendered **all** `instances[]`; fixed (2026-08-13) to render only the latest context | Both now render a single context; multi-instance remains a future feature ([ADR-0006](../adr/0006-consolidated-lexical-data-types.md)) |
| 2 | No-context fallback | No visible word front (only SRS info + Show Definition) | Shows the headword centered as the card front | **Mobile is correct** — web should show the headword when a word has no context |
| 3 | Daily new limit source | Reads `SettingsContext.review.dailyNewLimit` (`settings_v2` / `GET /user-settings`) | Reads `SettingsContext.review.dailyNewLimit` (`settings_v2` / `GET /user-settings`) | **Resolved** — both apps read `settings_v2` since ADR-0037 (2026-08-13); the legacy SRS settings row is removed |
| 4 | Orphan reconciliation | Server-side `reconcileOrphans()` via `POST /srs/cards/reconcile`; hardened local prune only for anonymous/offline | Same | **Resolved** — both apps reconcile on the server (2026-09-06); the fragile client-side `pruneOrphans` is a hardened anonymous/offline fallback that never purges a whole deck |
| 5 | Keyboard shortcuts | 1–4, Space/Enter, Ctrl/Cmd+Z | None | Platform difference; mobile is touch-only |
| 6 | L1-translated definitions | Fetches L1-translated entry on reveal for non-English L1 | Uses cached/offline entries as-is | **Web is correct** — mobile should port the L1-translated entry lookup |
| 7 | Offline | Online-only: localStorage + row API + network fetches | Offline-first: SecureStore, SQLite dictionary, sync outbox | Intended per platform (SPEC-053) |
| 8 | Loading/flash guard | Guards authenticated hydration (`cloudLoaded`, `savedWordsEmpty`) to avoid a false "No words" flash | No equivalent guard; `loaded` is true after local load even while cloud hydration is pending | **Web is correct** — mobile should port the guard (commit `d2faf8f3` was never ported) |
| 9 | ~~Free-cap UI~~ | **Removed 2026-09-16** (ADR-0034 Revision 1): neither platform gates rating; the only SRS Pro gate is Settings → Review (new cards per day > 20 denied + explained on both) | Same | Resolved — was: web no-op'd `handleRate` at the cap, mobile disabled + dimmed the buttons |
| 10 | Rating settle delay | 400 ms before buttons re-enable | 600 ms | Minor timing difference |
| 11 | Entry-miss state | `review.no_definition_available` text | Spinner → offline-dictionary message | Web has no offline fallback, so states differ by design |
| 12 | Header | Back link to Explore + colored counts | "Review" title + colored counts (tab navigation) | Platform navigation difference |
| 13 | Auth gate | Explicit "Sign in to review words" screen | None in-screen | Web-only explicit gate |
| 14 | Empty-state CTA | Explore-videos button on no-words/no-due states | Text only, no CTA | Mobile missing the CTA |
| 15 | Language code | `baseCode(l2.code)` for SRS/saved-word keys | Raw `l2Lang.code` | No practical difference today (L2 codes are already base codes) |
| 16 | Unused/dead code | Cleaned up in Phase 6 (`fetchingEntries`, `handleSpeak`, unused imports removed) | `removeWord` intentionally unused: unsaving happens from saved-words/dictionary surfaces, not Review (2026-08-11) | Intended — no delete control on the card; orphan pruning removes the card (disparity 4) |
| 17 | `/srs/settings` row | `useSrs().updateSettings` exists but no UI calls it | `useSrs().setDailyLimit` exists but no UI calls it | Settings UI writes `settings_v2` on both; the SRS settings row is effectively orphaned (web still *reads* it for the deck limit — see #3) |
| 18 | Reconcile local-only cards | `useSrs` dropped local-only cards against the server deck (2026-09-07) | `refreshFromCache()` does the same, plus a session-confirmation keep (2026-10-06) | **Resolved (2026-09-07)** — web now reconciles stale server-absent local cards against the authoritative deck, matching the mobile pull-merge reconcile, so the new/again/review header counts converge across devices/browsers. Mobile additionally keeps cards whose push the server confirmed this session, because its reconcile re-runs on every pull (including this device's own acked writes echoed back through `user_sync_log`) while its snapshot is captured once at hydration |
| 19 | Offline test generation | LLM only; a failed generation shows the error box with Retry/Skip | Programmatic fallback: pronunciation confounders from offline-dictionary readings, definition confounders from similar saved words' first definitions | Mobile-only by design (offline-first client); web is online-only (disparity 7) |
| 19 | Scrabble keyboard-fill | Hidden `<input>`, reliable on any desktop keyboard | Hidden `TextInput` with `showSoftInputOnFocus={false}`; relies on hardware-keyboard support, whose availability/behaviour varies by device & OS | Both gate on `supportsScrabbleKeyboard` and use a hidden focused field that never summons the soft keyboard/IME; mobile is best-effort for physical keyboards (on-screen touch blocks remain the primary input there). Web's rate/reveal/undo shortcuts ignore this field's keystrokes. |
| 20 | Scrabble tap/drag layer | Pointer events with pointer capture + a 5px drag threshold | `react-native-gesture-handler` `Exclusive(Pan(8px), Tap())` per tile, composed with the card's native scroll gesture | **Resolved (2026-09-15)** — the mobile tiles previously used `PanResponder`, which iOS cannot shield from the card's `ScrollView`: taps never reached a tile and a drag scrolled the card. Mobile now uses native recognizers and blocks the card's scroll gesture. |
| 21 | Answer-input visibility with the software keyboard | Not applicable — a hardware keyboard has no overlay, and the browser scrolls a focused field into view | The spell answer row is pinned above the keyboard by a spacer of the keyboard's height (ADR-0047) | **Mobile-only by design.** The constraint only exists on touch devices: the mobile card's scroll viewport is as tall as the window, which the software keyboard overlays. Mobile no longer puts a typed answer at the end of scroll content for that reason; scrabble keeps its in-card placement because its tiles are dragged and it never summons the soft keyboard (disparity 20). |
| 22 | Source attribution with no `youtube_id` | Rendered the stored video title with the date (`youtube_id || videoTitle`) | Required **both** `youtube_id` and `videoTitle`, and only rendered the video branch when a replayable video existed — so a context saved from a streaming site via the Chrome extension (title, no video id) or from the web player's overlay band showed the date alone | **Resolved (2026-12-10)** — attribution now comes from the shared `resolveSavedWordSource()`: video title → book title → date, independent of replayability; only the play affordance depends on `youtube_id`. Both review pages log the resolution as `[SRS] context source` / `[srs] context-loaded`'s `source` block. |

## Implementation Status (2026-08-11)

- ✅ **FSRS scheduling via `ts-fsrs`** — implemented (Phases 1–2):
  `fsrs-scheduler.ts` owns the state machine; both review pages, both `useSrs`
  hooks, and the saved-words status dots use the shared wrapper.
- ✅ **Dictionary card review-status dot (2026-08-30)** — the shared
  `getSrsReviewStatus(card)` (in `@langplayer/utils`) maps a card to
  `new` / `learning` / `review` / `null` and is used by the `DictionaryEntryCard`
  on both apps to render the SRS status dot next to the level badges in **both
  compact and full** mode (blue = new, red = learning/relearning, green =
  review). Previously the web saved-words page had a page-local `getSrsStatus`
  (due/overdue/ok colors) shown only in compact mode.
- ✅ **"No more new cards today" message** — implemented (Phase 6): shown in
  the all-done / no-due states when today's new-card budget is exhausted
  (`msg.no_more_new_cards_today`); trigger updated with the local-day quota
  (2026-08-13).
- ✅ **Local-day new-card quota** — implemented (2026-08-13):
  `planNewDeck()` / `remainingNewCardsToday()` and both review pages now stop
  introducing new cards once today's budget is exhausted; the blue count
  counts down instead of refilling during a session.
- ✅ **Anki-style local day boundary** — implemented (2026-08-13): the
  new-card budget, the free-review counter, and the backend cap roll over at
  `review.dayStartHour` (default 4 AM) in the device's local timezone instead
  of UTC midnight (`localDayStartMs()` / `dayKey()` / `msUntilNextDay()` in
  `packages/utils/src/day-boundary.ts`; `_day_start_ms()` in the Flask
  backend). Web/mobile send `timezone` + `dayStartHour` with SRS card writes,
  and Settings → Review exposes the "next day starts at" slider.
- ✅ **Anki due-today header counts** — implemented (2026-08-13):
  `countDeckStates()` now counts red = learning/relearning cards due on a
  step right now and green = review cards due now (including overdue); blue =
  unrated new cards capped by `dailyNewLimit`. Future-dated learning/review
  cards no longer inflate the header, so an all-done deck shows 0 even when
  the language has future cards waiting.
- ✅ **L1 definition translation on reveal** — fixed (2026-08-13): an English
  cache hit no longer blocks the exact `/dictionary/entry` L1 fetch, and the
  L1 text lookup tries every saved form/head before giving up. Inflected
  surface forms (e.g. 顰めらせられる) previously resolved to a different LLM
  entry id, so the card back fell back to English definitions; it now shows
  the saved entry's translated definitions on both web and mobile.
- ✅ **Review front highlight by entry id (mobile)** — fixed (2026-08-13):
  mobile `TokenizedText` now supports `highlightEntryIds` and highlights any
  token whose lemma resolves to the saved dictionary entry, matching web.
  Inflected surfaces (e.g. 忠実な for a saved 忠実) now highlight on mobile
  review cards instead of only exact surface-form matches.
- ✅ **SRS hydration race guard** — implemented (2026-08-13): both review
  pages wait for `useSrs().cloudHydrated` before auto-initializing new cards;
  web retries failed `GET /srs` fetches.
- ✅ **Web SRS pending-op queue** — implemented (2026-08-13): failed
  `PUT/DELETE /srs/cards` writes are queued in localStorage, replayed before
  hydration, and retried every 10 seconds; 403 cap rejections still surface
  the upgrade banner.
- ✅ **Web saved-words hydration retry** — implemented (2026-08-13): hydration
  no longer completes on failure, retries every 5 seconds, filters server rows
  that have an unacked local delete, and retries pending saved-word ops every
  10 seconds.
- ✅ **Mobile SRS hydration retry** — implemented (2026-08-13): failed
  `GET /srs` fetches retry every 5 seconds when online; Offline Mode and
  detected-offline use the local store.
- ✅ **Mobile cap-rejection reconciliation** — implemented (2026-08-13,
  **re-scoped 2026-09-16**): `srs_cap_reached` now means "this write would ADD
  a card beyond the free daily allowance", so the rejection reverts the
  unsynced card (it isn't in the deck server-side) and logs the reason. Since
  the clients clamp the free new-card limit to 20, it only fires on a
  day-boundary/another-device edge. Before the revision the same path also
  surfaced the review-screen upgrade banner.
- ✅ **Reversible daily-limit changes** — implemented (2026-08-21):
  changing `dailyNewLimit` no longer deletes blue cards outside the active
  window. Both review pages soft-deactivate those cards during selection;
  orphan reconciliation still deletes cards whose saved words were actually
  removed (now server-side for credentialed users, hardened local prune for
  anonymous/offline — see [Orphan reconciliation](#orphan-reconciliation)).
- ✅ **Server-side tombstone guard** — implemented (2026-08-13): stale
  saved-word / SRS-card upserts are rejected against `user_sync_log` deletes,
  and direct web writes carry client timestamps for LWW.
- ✅ **Reset-card repair from review log** — implemented (2026-08-13):
  `GET /srs` rebuilds cards that are `new` but have unvoided review history
  as previously reviewed and logs the repair to `user_sync_log`.
- ✅ **Reviewed-card merge guard** — implemented (2026-08-13): a reviewed
  server card (`reps > 0`) can no longer be overwritten by a local unrated
  `new` card during hydration, and mobile merges cache rows instead of
  replacing the deck.
- ✅ **Duplicate-instance guard** — implemented (2026-08-13): saved-word
  instances dedupe by `form + context.text` regardless of save date, existing
  duplicates are cleaned up, and mobile renders a single context.
- ✅ **Backend free new-card allowance** — implemented (Phase 5; **revised
  2026-09-16**, ADR-0034 Revision 1): Flask counts the cards a deck *adds* per
  local day from `user_srs_cards.created_at`, per language. A write for a card
  already in the deck is a review and is always accepted, on every plan; only a
  write that creates the row can be rejected with
  `403 {"code": "srs_cap_reached"}`. Pro/trial are unlimited, and
  `user_srs_review_log` remains as the append-only rating history (it feeds
  `repair_new_cards_with_review_log`; undo writes a void event). The mobile
  outbox acknowledges `srs_cap_reached` as an expected rejection, so it never
  surfaces as a Sync Status error.
- ❌ **Undo decrements the free daily counter** — removed (2026-09-16): the
  free allowance counts new cards, and an undone card stays in the deck, so
  there is nothing to release. Undo still restores the card's schedule and
  voids the rating record.
- ✅ **Per-test regeneration** — implemented (2026-08-25, web `367f211e`,
  mobile `1d2f784f`): each test question (definition / pronunciation) has its
  own Regenerate control that replaces just that test.
- ✅ **Pronunciation confounder intelligence** — implemented (2026-08-25,
  `951f6f1d` + the two review pages): obvious-wrong confounders are rejected
  and auto-retried, and mixed kana/kanji words keep their written-kana part
  constant across choices.
- ✅ **Copyable diagnostic** — implemented (2026-10-21, web + mobile review
  pages): the Diagnostic disclosure has a Copy action using the shared
  `formatSrsTestDiagnostic` text (kind, word, attempts, prompt, response,
  error); mobile's report is also selectable.
- ✅ **Pronunciation confounders are repaired, not fatal** — implemented
  (2026-10-21, shared `selectPronunciationConfounders` /
  `japaneseReadingVariants` + manager): the model is asked for 5 candidate
  readings, unusable ones are dropped, and a Japanese set is topped up with
  deterministic kana variants, so a confounder that repeats the correct
  reading (暗澹 → あんたん) no longer fails the question; retries send the
  rejected output and reason back to the model.
- ✅ **Choose-mode marking rules** — implemented (2026-08-25, shared
  `scoreTestResult` + both review pages): each test 0/1, scaled so perfect = 2,
  time-adjusted via the 10 s/test slow and 5 s/test fast thresholds → again /
  hard / good / easy.
- ✅ **Start Test gate + progress bar** — implemented (2026-08-25, both review
  pages): the card front in choose mode shows the context + a "Start Test"
  button; after Start Test a blue/green progress bar counts down T =
  10 s × totalTests (blue while more than 5 s × totalTests remain).
- ✅ **Sequential one-test-at-a-time flow** — implemented (2026-08-25,
  both review pages); pronunciation-first ordering added 2026-08-26: the
  pronunciation test is loaded and answered first; the definition test is
  only loaded after it, then answered, then the card is rated. An error in
  one test is isolated to that test and never blocks the other's
  loading/answering.
- ✅ **Pronunciation targets the lemma; Japanese surface-form gate** —
  implemented (2026-08-25, shared `lemmaFormOf`/`surfaceFormOf` + both
  review pages): the pronunciation test asks for the lemma's reading, and
  for Japanese it only appears when the surface form in the context
  contains kanji.
- ✅ **Terse language-specific prompts** — implemented (2026-08-25, shared
  `buildSrsQuestionPrompt` + manager retry hints): prompts are short, name
  the L2 in the opening line, use L2-specific answer notation, and each
  short directive prevents one client-side rejection (including the
  "derived/inflected forms" confounder rule).
- ✅ **Skip a failed test** — implemented (2026-08-25, both review pages):
  the error box gains a Skip button next to Retry; a skipped test is
  excluded from the flow and from the scoring (`totalTests` counts only
  non-skipped tests).
- ✅ **Auto-retry-once + generic error + Diagnostic link** — implemented
  (2026-08-25, both review pages): on error, "There was a problem, trying
  again…" + exactly one automatic retry; a second failure shows a generic
  error + Retry and a tiny Diagnostic link (kind / word / attempts / prompt /
  raw response / error), whose report can be copied (2026-10-21).
- ✅ **Card-test cache, prefetch, single-flight queue** — implemented
  (2026-08-25, shared `SrsTestManager` + both review pages): all test
  generation/regeneration routes through one priority queue
  (user > current > prefetch), the card-test cache is used throughout
  (persisted per platform), the next two cards' tests are prefetched in test
  mode, and stale prefetches are cancelled.
- ✅ **test → choose rename** — implemented (2026-09-06, both review pages +
  i18n): the SRS "test mode" is renamed to **choose mode**; the mode selector is
  now Recall / Choose / Spell, and the previously stored `'test'` value is
  migrated to `'choose'` on read. The old `review.test_mode` label is replaced
  by `review.choose_mode`. The selector is a **dropdown on web** (shadcn
  `Select`) and a **native menu on mobile** (`@react-native-menu/menu`), each
  option carrying an icon (web: lucide `Brain` / `ListChecks` / `Keyboard`;
  mobile: iOS SF Symbols on the menu items + a lucide icon on the trigger).
- ✅ **Mixed mode + reorder** — implemented (both review pages + shared utils):
  added **mixed mode** (default), which behaves like **choose** for `new` cards
  and **spell** for every other state, resolved per card via
  `resolveReviewMode(mode, cardState)` in
  `packages/utils/src/srs-test-mode.ts`; the mode selector is now
  **Mixed / Choose / Spell / Recall** (Mixed first). New/unset users default to
  `mixed`; anyone who already picked a mode keeps their stored choice. The
  new `review.mixed_mode` label ("Mixed mode") is added, and the choose/spell
  UI, progress bar, prefetch, and rating dispatch all key off the resolved
  (effective) mode. Choice tests are prefetched only for cards that are
  choice-tested (new cards in mixed mode; all cards in choose mode).
- ✅ **Scrabble mode** — implemented (both review pages + shared utils): a
  second "type/arrange" variant that is identical to spell mode except the
  answer's characters are shuffled into letter blocks and the learner arranges
  them into slots by tap (first empty slot) or drag (specific slot), filling the
  last slot auto-submits, and there is **no hint**. `ReviewMode` gains
  `'scrabble'`; the block pool uses `shuffleScrabbleBlocks` in
  `packages/utils/src/srs-test-mode.ts`; each platform gets a `ScrabbleCharInput`
  component (web `apps/web/src/components/review/scrabble-char-input.tsx`, mobile
  `apps/mobile/components/review/ScrabbleCharInput.tsx`); the mode selector is
  now **Mixed / Choose / Scrabble / Spell / Recall**. Grading reuses
  `scoreSpellResult`, and the same-language rephrasing applies to scrabble too.
  New `review.scrabble_mode` ("Scrabble mode") and `review.scrabble_prompt`
  ("Arrange the letters") labels are added.
  **Fixed 2026-09-15:** the mobile tiles were unresponsive on iOS — tap did
  nothing and a drag scrolled the card — because the input used `PanResponder`
  inside the card's `ScrollView`, whose `onShouldBlockNativeResponder` is
  Android-only. Mobile now uses RNGH gestures and blocks the card's scroll
  gesture; see [Scrabble mode](#scrabble-mode) for the mechanism. The earlier
  comment in `review.tsx` claiming the JS responder addressed this was wrong on
  iOS and is corrected.
- ✅ **Scrabble physical-keyboard fill** — implemented (both review pages +
  shared utils): for non-IME L2s (`supportsScrabbleKeyboard`) a hidden focused
  field captures a physical keyboard (web `<input>`; mobile `TextInput` with
  `showSoftInputOnFocus={false}`), so each printable keystroke moves a matching
  pool block into the next empty slot (case-insensitive) and Backspace pops the
  rightmost filled block. The soft keyboard/IME is never summoned; CJK cards stay
  arrange-only. See the [Scrabble mode](#scrabble-mode) behaviour notes.
- ✅ **Scrabble single-character answers** — implemented (both review pages +
  shared utils; typology split 2026-09-10): a one-character answer is a
  trivially-solvable single block, so it is handled by **morphological typology**
  (`isInflectingLanguage` / `NON_INFLECTING_LANGUAGES`).
  - **Inflecting languages** (ja, ko, ru, ar, el, hi, …) run the card as **spell
    mode**: the learner types the blanked character
    (`scrabbleFallsBackToSpell` → true, `scrabbleAnswerText` → the unchanged
    blanked surface). The dictionary head's reading is not a safe answer there —
    surface 渋 (しぶ) with saved entry 渋い (しぶい). Applies to Mixed mode's
    `reps === 1` step *and* to an explicitly selected Scrabble mode.
    `scrabbleNeedsEntryFetch` is false for these languages, so the card never
    waits on the entry spinner.
  - **Non-inflecting (analytic) languages** (Han varieties, th, km, lo, my, ms,
    id, vi, …) are unchanged: the blocks come from the matched dictionary
    entry's phonetics (`scrabbleAnswerText` — pinyin for zh/yue, romanization for
    the other phonetics-eligible L2s) and the same resolved string grades the
    arrangement. Only for **phonetics-eligible** languages
    (`isPhoneticsEligible`); when the matched entry exposes no phonetics
    (phonetics-suppressed L2, or an analytic entry with no reading) the card runs
    as spell mode (`scrabbleFallsBackToSpell`). The card **waits** for the entry
    to load (`scrabbleNeedsEntryFetch`, un-gated exact-id fetch, spinner in place
    of Start Test) before deciding, so an unloaded LLM entry no longer wrongly
    downgrades to spell; on mobile + offline an entry that can't be loaded falls
    back to spell.
- ✅ **Mixed mode 3-way split** — implemented (both review pages + shared utils):
  mixed mode now keys off the card's **review count** (`reps`) instead of state:
  `new` → choose, `reps === 1` → scrabble, `reps >= 2` → spell
  (`resolveReviewMode(mode, cardState, reps)`). A single-character answer in an
  inflecting language overrides the `reps === 1` scrabble step to spell mode (see
  [Single-character answers](#scrabble-mode)). Choice tests are still
  prefetched only for the cards that end up choice-tested.
- ✅ **Spell mode** — implemented (2026-09-06, both review pages + shared
  utils): blank the term in the context sentence, show the bolded translation,
  then Start Test shows a countdown bar, a segmented character-count input +
  submit, and a muted first-char hint. Grading via
  `stringSimilarity`/`scoreSpellResult`
  (similarity → 0–2 base, countdown only moves a correct answer, mapped to
  again/hard/good/easy) and `spellHintOf` in
  `packages/utils/src/srs-test-mode.ts`. The context blanking uses a new
  `blankHighlighted` prop on both `TokenizedText` implementations (web
  `token-span.tsx`, mobile `TokenizedText.tsx`).
- ✅ **Spell correct-answer derivation + script tolerance** — implemented
  (2026-09-06, both review pages + shared utils): the correct answer is the
  exact text blanked in the context sentence via `spellBlankText` (longest
  highlight form that appears in the context, so `たじろかせる` never `たじろか`),
  and grading is script-tolerant — Japanese folds hiragana ⇄ katakana, Chinese
  compares simplified & traditional variants built with the app's lazy OpenCC
  (`scoreSpellResult`/`bestScriptSimilarity` over variant arrays).
- ✅ **Spell/scrabble card-front meaning aids** — implemented (2026-09-10, both
  review pages): the quick gloss renders after the blank (behind the learner's
  quick-gloss setting) via a new `quickGlossOnBlank` prop on web
  `TokenSpan`/`TokenizedText` and mobile `TokenizedText` — it lifts only the
  blank suppression, so quiz blanks keep hiding their gloss; and a definitions
  line lists the entry's definitions under the context translation, joined by
  the shared `formatDefinitionList` (fullwidth `；` for zh/ja/ko L1s) in the same
  muted small text. Both are spell/scrabble-only, skipped when empty, and
  suppressed when L1 == L2 so the rephrase guard's "the target word never
  appears" invariant holds. The per-card L1-translated entry fetch now starts
  before the reveal for these modes so the line is in the learner's language.
- ✅ **Spell answer matches the context highlight** — implemented (2026-09-10,
  both review pages + shared utils): the token-resolved answer now runs the
  highlight's own phrase merge first (`spellSurfaceInContext` →
  `mergePhraseTokens` with the word's matchable forms), so a surface the
  lemmatizer fragmented is graded as the whole highlighted span. Previously the
  raw-token resolution returned the first fragment: the card highlighting
  `そぐわなかった` (MeCab: `そぐわ` + `なかっ` + `た`, and `そぐわ` is itself a saved
  form) graded the learner's typed `そぐわなかった` against `そぐわ` — wrong, with
  a 3-box input for a 7-character answer. See [Correct answer
  derivation](#spell-mode).
- ✅ **Spell input & feedback polish** — implemented (2026-09-06, both review
  pages): web Enter-to-submit is gated on the IME-composition flags
  (`isComposing` / `keyCode === 229`) so IME "enter to confirm" never submits
  (mobile is button-only — RN exposes no `isComposing`); an incorrect answer
  shows both the learner's typed answer and the correct answer.
- ✅ **Spell time allowance doubled + character-count input** — implemented
  (2026-09-xx, both review pages + shared utils): the spell countdown budget is
  now **20 s** with **< 10 s → easy / > 20 s → hard** grading bands
  (`SPELL_TEST_TOTAL_MS`/`SPELL_TEST_FAST_MS` in
  `packages/utils/src/srs-test-mode.ts`, used by `scoreSpellResult` and the
  progress bar on both platforms). The spell input is a **segmented
  character-count field** — one box per character of the correct blanked word —
  built as a single real text field whose value spans across the boxes, so IME
  composition works normally.
- ✅ **Spell hint gated on phonetic ruby + same-language rephrasing** —
  implemented (2026-09-xx): `spellHintOf` only surfaces the reading hint for
  languages that support phonetic ruby (`isPhoneticsEligible`); phonetics-
  suppressed languages (Latin scripts, Burmese) use the orthography (lemma) hint
  Only for the shared-utils change. When L1 == L2 (base subtag) in spell mode,
  the context-translation slot shows a contextual rephrasing of the target word
  instead of a same-language sentence translation — the client sends
  `rephrase_term: true` to `POST /translate` and the server
  (`chatgpt_translate_text`, `rephrase_term`) rephrases the term's meaning
  without repeating it (backend `rephrase_term`, both review pages).
- ✅ **Spell orthographic placeholder in the first box** — implemented (both
  review pages + shared utils): when the hint is the **orthographic**
  (lemma-first-char) type, its character is shown as a muted type-over
  placeholder in the first character box (`SpellCharInput`
  `firstCharPlaceholder`) and is replaced once the learner types. A
  pronunciation/reading hint (different script) is never used as a placeholder.
  Shared helper: `spellHintPlaceholder` in `packages/utils/src/srs-test-mode.ts`.
- ✅ **Mobile spell answer row pinned above the software keyboard** —
  implemented (2026-09-17, ADR-0047). The answer row left the card's scroll
  content and became a footer sibling in a column closed by a keyboard-height
  spacer, with the rating buttons in the same column; the keyboard is dismissed
  on submit. A first attempt used `KeyboardAvoidingView`
  (`behavior="padding"`, `automaticOffset`) and lifted the row only as far as
  the prompt and boxes — its padding is derived from an inferred frame, which
  came out short by the app's chrome height, leaving Submit and the hint behind
  the keyboard; the spacer carries no such inference. The review card's scroll
  view stays a plain `ScrollView` so the scrabble gesture blocking
  (disparity 20) is untouched, and scrabble keeps its in-card placement.
  Verified against the platform behaviour in the React Native 0.86 sources, not
  from memory: iOS's `automaticallyAdjustKeyboardInsets` does scroll a focused
  responder into view (`RCTScrollView.m`) but has no Android counterpart, which
  is why the fix is structural (pin) rather than an inset.

## Known Issues & Resolutions (2026-08-13)

The following issues were found during cross-device review testing on
iPad/iPhone Safari (web) and the mobile app. All are implemented/resolved as
of 2026-08-13; the struck text records the original behavior and each section
notes the fix that landed.

### Shared: rated cards can be reset to "new" before cloud hydration finishes

Both review pages auto-create missing new cards as soon as the local stores
load ([web review page](<../../apps/web/src/app/[l1]/[l2]/review/page.tsx>),
[mobile review page](<../../apps/mobile/app/(tabs)/(vocab)/review.tsx>)) and do not
wait for `GET /srs` (or SRS cloud hydration) to finish. If saved-words
hydration lands first — or `GET /srs` fails — `planNewDeck` sees a missing
local card, creates `fsrs.newCard()` with `lastReview = now`, and writes it to
the server. The later cloud merge keeps the new card because `mergeSrsCards()`
uses newer-`lastReview`-wins, so a previously rated card can be replaced by a
blue "new" card.

Fix direction: expose a real SRS cloud-hydrated flag, gate auto-init on both
cloud sources, and retry failed SRS fetches.

✅ **Fixed (2026-08-13):** both `useSrs` hooks now expose `cloudHydrated`, both
review pages wait for SRS cloud hydration before auto-initializing cards, and
web retries a failed `GET /srs` instead of proceeding with stale local state.

### Web: SRS writes are fire-and-forget

`useSrs.updateCard()` optimistically updates localStorage and calls
`PUT /srs/cards` without a durable queue. A transient failure (network,
token-refresh race, 403 cap) leaves the rating only on the local device, so
another device or reload sees a missing card and creates a new one. Saved
words have a pending-op queue; SRS does not.

Fix direction: add a durable retry/outbox for SRS card writes, or reuse the
mobile outbox pattern.

✅ **Fixed (2026-08-13):** web SRS upserts/deletes now go through a durable
`zthSrsProgressPendingOps` queue in localStorage and are replayed before SRS
hydration and on a 10-second retry timer after failures. A backend 403 still
dispatches the `lp:srs-cap-reached` event so the review page shows the cap
banner.

### Web: hydration can fall back to stale local data and strand pending deletes

`useSavedWords` sets `cloudHydrated = true` even when hydration fails, so the
review page can render stale local saved words. If a pending delete fails
during hydration, the server row is fetched and re-added to local state, and
the failed delete is not retried until the next mutation or hydration.

Fix direction: don't mark hydration complete on failure; keep retrying pending
deletes; do not re-add server rows for words with an unacked local delete.

✅ **Fixed (2026-08-13):** web hydration now stays incomplete and retries every
5 seconds on failure; server rows with an unacked local delete are filtered
out of hydration, and failed saved-word ops retry every 10 seconds.

### Mobile: same auto-init race and no retry on failed SRS fetch

`useSrs` marks the user as cloud-loaded before `GET /srs` completes and never
retries a failed fetch. The mobile review screen now waits for `cloudHydrated`
before auto-initializing (2026-08-13), but a failed fetch still needs a retry;
auto-init can otherwise run after a failed fetch and push new cards over rated
server cards. Mobile SRS writes do go through the durable outbox.

✅ **Fixed (2026-08-13):** mobile `GET /srs` now retries every 5 seconds when
online; Offline Mode / detected-offline falls back to the local store instead
of blocking the review screen.

### Mobile: cap rejections are silently dropped

When the backend rejects a rating with `srs_cap_reached`, the sync engine
treats it as an expected rejection, acks/drops the outbox op, and the review
UI never learns the rating failed. The card stays "rated" locally but is
missing on the server, so it can reappear as new on web or other devices.

✅ **Fixed (2026-08-13):** the sync engine emits a cap-rejection event; mobile
`useSrs` reverts the unsynced card (local store + entity cache), and the review
screen reconciles `reviewsDoneToday` to the cap so the upgrade banner appears.
The flag resets on the next local day.

**Re-scoped (2026-09-16, ADR-0034 Revision 1):** the event now fires only when
a write would *create* a card past the free daily allowance, so reverting the
card is the correct outcome (the server holds no row for it). The
`reviewsDoneToday` counter and the review-screen banner are gone; the review
page logs the event and nothing else.

### Shared backend: no server-side tombstone for saved words or SRS cards

`DELETE /saved-words/...` and `DELETE /srs/cards/...` hard-delete rows. The
sync log records the delete, but a stale upsert (web pending op or mobile
outbox) can recreate the row because the push handlers don't check for a newer
delete. This is the "unsaved word comes back" path. The mobile outbox can also
push a stale upsert after pulling a remote delete because the pull only sets a
local tombstone and does not cancel the queued op.

Fix direction: tombstone saved words and SRS cards (or reject upserts older
than the latest delete in `user_sync_log`), and have the direct row endpoints
use client timestamps for LWW.

✅ **Fixed (2026-08-13):** the server now rejects saved-word / SRS-card
upserts whose client timestamp is not newer than the latest delete in
`user_sync_log` (direct row endpoints and `/sync/push`). Web row-API calls now
send `updatedAt` / `lastReview` so stale offline ops cannot resurrect deleted
items.

### Daily new-card budget

The old rolling-deck semantics were wrong and have been corrected in
[New-deck budget](#new-deck-budget). ~~The code still needs to be updated to
the daily-quota definition.~~ Implemented (2026-08-13): `planNewDeck()`,
`remainingNewCardsToday()`, and both review pages now enforce the local-day
quota.

### Review back side: fallback lookup only tried `forms[0]`

Some legacy saved words have a placeholder or non-lookupable first form
(`"?"` or an inflected surface the dictionary lookup can't match), so the
back side showed "This word is not found in our dictionary" even though
another saved form, the head, the context form, or an instance form resolved.

✅ **Fixed (2026-08-13):** both review pages now collect every saved form,
head, context form, and instance form, and try each one through the cache and
text lookup before showing the no-definition state.

### Review back side: ID-cache-only entries were skipped

An entry could exist in the shared ID cache while the text cache for the
card's forms was still empty. `currentEntry` stayed null, the exact-entry
effect bailed out early, and the back side showed the no-definition state.

✅ **Fixed (2026-08-13):** the web review card now reads the reactive
`useEntryByIdCache` before falling back to text-cache lookups, so a cached
entry by saved ID always renders.

### Previously-reviewed cards reset to "new"

The hydration race could overwrite a reviewed card with a brand-new state,
and the prevention fix does not retroactively repair cards that were already
reset. The server's `user_srs_review_log` retains the rating history, so the
reset cards can be detected.

✅ **Fixed (2026-08-13):** `GET /srs` now runs a one-time repair pass. Any
card still in the `new` state with unvoided review-log entries is rebuilt as
previously reviewed — `Review` if the last rating passed, `Relearning` if it
was Again — with `reps`/`lapses` restored from the log and `lastReview` bumped
to the repair time so the repaired state wins LWW merges. The repair also
appends to `user_sync_log` so mobile devices receive the repaired card via
pull. This is best-effort: ratings recorded before `user_srs_review_log`
existed cannot be recovered.

### Reviewed cloud card vs newer local "new" card

`mergeSrsCards()` used `lastReview`-wins, so a stale local auto-created `new`
card (with a newer `lastReview`) could beat a repaired, already-reviewed
server card during hydration.

✅ **Fixed (2026-08-13):** a reviewed card (`reps > 0`) now always beats a
`new` card on either side of the merge, regardless of timestamps. Mobile's
pull-merge bridge also merges cache rows into the existing store instead of
replacing the whole deck, so a stale cached "new" card can't suddenly displace
the current review card.

### Duplicate saved-word instances

The backend dedupe key included the save timestamp, so saving the same
sentence again (even on a different date) created a second instance, and
mobile rendered every instance on the card front. There is no UI to
deliberately add another instance yet.

✅ **Fixed (2026-08-13):** instance identity is now `form + context.text`
(timestamp excluded), `upsert_word` removes any pre-existing identical
instance before inserting, a one-time cleanup deletes existing duplicates,
and mobile renders only the latest context sentence.

### Web outbox audit follow-up (2026-08-17, ADR-0040)

A follow-up audit of the web pending-op queue found five defects, all fixed
in ADR-0040:

1. **In-flight flush dropped newly enqueued ops** — the flush snapshotted the
   queue and overwrote it with its `remaining` list, erasing ops enqueued
   while it ran. The deck auto-init loop (up to `dailyLimit` synchronous
   `updateCard` calls) lost every card after the first each session; rapid
   ratings and unsaves lost the same way. The queue now lives in
   `apps/web/src/lib/srs-pending-queue.ts` and re-reads/merges the queue
   after each flush pass (multi-pass, bounded), so no op is lost.
2. **A 403 cap rejection blocked the whole queue all day** — the failing op
   (and everything after it) was re-queued with 10s retries that the server
   keeps rejecting until the next local day. 403s are now detected on the
   normalized `ApiError.code` (the old `err.response.status` check never
   matched), the op is dropped (rating stays local-only, banner fires), and
   the rest of the queue keeps flushing.
3. **Undo did not propagate** — the restored card's older `lastReview` made
   the server's LWW guard reject the restore, so the undone rating
   re-applied on the next hydration. `PUT /srs/cards` now timestamps
   `voidRatingId` writes as fresh writes (`now_ms`), fixing web and mobile
   alike.
4. **Stale queued deletes could destroy newer ratings** — `DELETE
   /srs/cards/...` now accepts `?updatedAt=<client unsave time>` and the
   server drops the delete (no tombstone) when the row was written more
   recently.
5. **`removeCardFromStorage` left ghost cards in mounted hook stores** —
   unsave paths now dispatch `lp:srs-card-removed`; `useSrs` listens and
   drops the card, so the persist effect can't resurrect it.

### Background syncing remounted the card being answered (2026-10-06)

Reported on both apps: while saved words or review cards synced, the deck
updated on every sync action and the whole card was remounted, so the learner
lost the test in progress. Two independent causes:

1. **The card on screen was derived live from the stores.** Every sync-driven
   `setState` rebuilt the deck array, which moved `cards[currentIndex]` to a
   different card and remounted it (and its half-finished test/arrangement);
   `initializing` — set whenever the auto-init loop minted a card — additionally
   replaced the whole review surface with a spinner. On mobile the effect was
   guaranteed on every sync action: the engine's pull path fires
   `notifyEntity` for **this device's own acked writes** (they come back through
   `user_sync_log`), and both SRS (`refreshFromCache`) and saved words
   (`applyCache`) subscribe to it.
2. **Mobile's reconcile dropped cards the server had just accepted.** The deck
   it reconciles against is captured once at `GET /srs` hydration; a card minted
   later in the session is absent from that snapshot, and once its push is acked
   its outbox row is gone — so both keep-conditions failed, the card was dropped
   from local state, and the auto-init re-minted it (a fresh `newCard()` with a
   newer `lastReview`, which could also overwrite the real server row). That loop
   ran once per sync action.

✅ **Fixed (2026-10-06):** both review pages now walk a **session deck snapshot**
re-derived only when the learner advances (see [Session deck
isolation](#session-deck-isolation--syncing-never-disturbs-the-card-on-screen)),
with the per-card SRS state snapshotted too, and `initializing` gating the
loading state only when there is nothing to show. Mobile's sync engine emits a
server-confirmation event for accepted upserts and `useSrs` keeps those cards
(see [Storage & sync](#storage--sync)), so the deck no longer churns at all.
Both pages log a single `[SRS] session deck` line per deck-shape change, with
`held: true` when the session kept the card on screen through a background deck
change.

## Stale Related Docs

- **SPEC-053 inventory staleness** — fixed (2026-08-11): the syncable-data
  table now says mobile SRS writes go through the durable outbox, and the
  deprecated `srs_settings` entity is noted.

## Dependencies

- `ts-fsrs` — the FSRS scheduler (MIT, actively maintained by the Open
  Spaced Repetition community; the same algorithm Anki uses today).
- `packages/utils/src/fsrs-scheduler.ts` — the `ts-fsrs` wrapper
  (`newCard`, `rate`, `isDue`, `planNewDeck`, migration, LWW merge).
- `packages/utils/src/srs-test-manager.ts` — the card-test cache +
  single-flight priority queue + auto-retry + diagnostics shared by both
  review pages (2026-08-25).
- `packages/utils/src/dictionary-cache.ts` — shared batched lookup + entry
  cache.
- `apps/web/src/hooks/use-srs.ts` / `apps/mobile/hooks/use-srs.ts` — store +
  row-API wiring.
- Saved-words contexts (`apps/web/src/hooks/use-saved-words.ts`,
  `apps/mobile/contexts/SavedWordsContext.tsx`).
- `POST /translate` (Flask `routes/translate.py`) — on-the-fly context
  translation, optional `form` for server-side bold.
- `GET /srs`, `PUT/DELETE /srs/cards`, `GET/PUT /user-settings` — data sync.

Related docs: [SPEC-049 §6](049-mobile-feature-parity.md#6-review-flashcards),
[SPEC-021 §Pattern 3](021-unifying-translation-display.md#pattern-3-context-translation--srs-review),
[SPEC-023 Tier 4](023-mobile-e2e-testing.md),
[SPEC-048](048-mobile-release-plan.md),
[SPEC-052](052-mobile-large-screen-ipad-layout-parity-with-web.md),
[SPEC-053](053-mobile-offline-mode.md),
[SPEC-015](015-mobile-settings-completion.md),
[ADR-0010](../adr/0010-port-web-to-mobile-fresh-start.md),
[ADR-0034](../adr/0034-pro-gating-freemium-strategy.md),
[ARCH-001](../arch/001-classic-app-architecture.md),
[ARCH-011](../arch/011-settings-architecture.md),
[ARCH-014](../arch/014-saved-words-data-flow.md).

## Prebuilt Scheduler Packages (Research)

Researched 2026-08-11. Decision: **adopt `ts-fsrs`** — MIT-licensed,
actively maintained TypeScript implementation of FSRS (v5.4.1, FSRS-6), the
same algorithm Anki uses today. Alternatives reviewed and rejected:

- [anki-sm-2](https://github.com/open-spaced-repetition/anki-sm-2) (Python) —
  Anki's classic SM-2 algorithm; not JS/TS and AGPL-3.0.
- [dolphinsr](https://www.npmjs.com/package/dolphinsr) (JS) — Anki-flavored
  SM-2 with learning/relearning; unmaintained since 2017, Flow types, and it
  deviates from Anki.
- [@open-spaced-repetition/sm-2](https://github.com/open-spaced-repetition/sm-2-ts)
  and [supermemo](https://www.npmjs.com/package/supermemo) (TS) — textbook
  SM-2 only (0–5 ratings, no Anki states).

## Implementation Work Plan

Phases are ordered so the monorepo stays green (typecheck + unit tests) after
every phase. The only phases that change the persisted card shape are 1 and 2;
everything after that is incremental. **Status: all phases implemented
(2026-08-11).**

### Phase 0 — Spec & verification reconciliation (no production code)

Purpose: remove contradictions between the intended behavior, the behavioral
test matrix, and the backend-cap contract before any code changes. All three
files must agree before Phase 2 starts.

> **Correction (2026-08-13):** The Phase 0 new-deck decisions below were
> wrong and are superseded by the daily-quota definition in
> [New-deck budget](#new-deck-budget).

1. **Reconcile SPEC-023 Tier 4 with this spec.** Decisions (recorded in this
   spec, 2026-08-11):
   - All-done: keep "No more cards to review" + next review time, no stats.
     SPEC-023 R4 updated to match.
   - ~~"No more new cards today": the unrated pool is empty (every saved word
     rated at least once), shown in the all-done/no-due states. SPEC-023 R6
     updated to that definition. No `createdAt`-based counter — it contradicts
     `planNewDeck`'s rolling-deck semantics.~~
   - "No more new cards today": today's new-card budget is exhausted (or the
     unrated pool is empty), shown in the all-done/no-due states. SPEC-023 R6
     updated to this definition.
2. **Restore a local-day new-card budget.** ~~Decision: rewrite
   `remainingNewCardsToday()` to count the unrated pool (saved words with no
   card or a `state: new` card), used only for the "no more new cards"
   message.~~ Decision: `remainingNewCardsToday()` = `max(0, dailyNewLimit −
   cards introduced today − older unrated cards still in the blue deck)`, and
   `planNewDeck` must not create cards beyond today's budget.
3. ~~**Backend free-cap counting contract (needed by Phase 5).** Decision:
   ratings are counted at a rating boundary with a client-generated rating id
   recorded in a per-user review log (replays/retries count once); undo writes
   a void/decrement event; the backend mirrors the clients' `isPro` logic
   (`user_subscriptions`; an active trial is Pro-equivalent); free = 20
   reviews per local day.~~
   **Superseded 2026-09-16** (ADR-0034 Revision 1): the free allowance counts
   *new cards added to a deck* per local day (per language, from
   `user_srs_cards.created_at`); reviews of existing cards are never counted or
   blocked. The rating-id/review-log plumbing survives as rating history, not
   as the allowance.
4. **Legacy-field compatibility window.** Decision: keep writing deprecated
   `ease`, `interval`, `repetitions`, `nextReview` fields alongside FSRS
   fields for one release cycle so old installed clients don't crash on
   new-shape cards and old clients don't clobber FSRS state with malformed
   cards. Removal is scheduled for Phase 6 / the following release.
5. **Add the missing SPEC-054 test row** for the SRS free cap (ADR-0034 D4
   says it should exist; SPEC-054 C5 currently doesn't cover SRS). Added as
   C8 in this phase.
6. Note: the translation-key cleanup (`review.complete_desc`,
   `review.progress`) is already done and needs no further action.

Gate: SPEC-023, SPEC-054, and this spec agree; no code changes.

### Phase 1 — Additive FSRS core (`packages/utils`)

Build the scheduler and migration utilities without wiring them into any app.
Old `sm2.ts` stays untouched, so web and mobile keep compiling and passing
tests.

1. **Add `ts-fsrs` to `packages/utils`** (v5.4.1, FSRS-6). Verify
   `package-lock.json` keeps the cross-platform optional binaries after
   install (npm prune gotcha in AGENTS.md). Local npm cache on this machine
   currently has a root-owned-cache `EPERM`; install with a fresh cache dir or
   fix cache ownership before starting.
2. **Deduplicate the card type.** `SrsFields` is currently declared twice —
   `packages/shared/src/types.ts` and `packages/utils/src/sm2.ts`. Move the
   single source of truth into `packages/shared`, re-export it from
   `packages/utils`, and make `sm2.ts` import it. Consumers already import
   from both packages, so a single declaration prevents silent drift.
3. **Create `packages/utils/src/fsrs-scheduler.ts`** exposing:
   - `newCard()` — wraps `createEmptyCard()`, sets `lastReview`/`createdAt` to
     now so the existing `lastReview`-based LWW merge keeps working, `due` =
     now (due immediately).
   - `rate(card, rating)` — maps Again/Hard/Good/Easy to `ts-fsrs` `Rating`,
     calls `scheduler.next(card, now, rating)`, returns a serialized card.
   - `isDue(card)` / `getDueCards(...)` — due-time comparisons.
   - `isNewCard(card)` — `state === 'new'` (this changes `planNewDeck`
     semantics from reps-based to state-based; verify the daily-quota tests
     still pass).
   - `serializeSrsCard(card)` / `deserializeSrsCard(json)` — persist the
     **full** ts-fsrs `Card` (`state`, `due`, `stability`, `difficulty`,
     `elapsed_days`, `scheduled_days`, `learning_steps`, `reps`, `lapses`,
     `last_review`) with Dates as Unix ms, plus app fields (`createdAt`,
     `lastReview`). Do not persist only the 8-field table in this spec —
     ts-fsrs needs the derived fields to compute the next state.
   - `normalizeSrsCard(card)` — legacy (`ease`/`interval`/`repetitions`/
     `nextReview`) → FSRS: unreviewed cards become `new` with `due =
     createdAt/now`; graduated cards keep their existing `nextReview` as `due`
     and seed `stability` from the SM-2 interval (e.g. `stability = interval`
     days) with default difficulty. Never reset due times during migration.
   - `migrateSrsStore(store)` / `versionSrsStore(store)` — store-level
     migration to `v: 2`.
4. **Unit tests** (`packages/utils/src/fsrs-scheduler.test.ts` or alongside
   the sm2 tests):
   - Full state machine: new → learning → review → relearning, all four
     ratings on each state.
   - Late-review rescheduling.
   - Serialization round-trip (Date → ms → Date).
   - Legacy → FSRS migration, including the "preserve due" rule.
   - `planNewDeck` with state-based `isNewCard` (rated cards leave the blue
     deck; no new cards are created once today's budget is exhausted).
   - LWW merge with mixed old/new shapes (newer `lastReview` wins but output
     is always normalized FSRS).
5. **Verification:** `npx turbo typecheck`; targeted `vitest` run for the new
   tests.

Gate: tree green, no production behavior changed.

### Phase 2 — Atomic cutover (shared shape + stores + both apps)

This is one coordinated change, not per-platform sequential steps: every
consumer of `SrsFields` (both `useSrs` hooks, both review pages, saved-words
page, api-client, tests) changes together. Landing it as a single commit/PR
is the only ordering where typecheck stays green throughout.

1. **Store versioning & migration on read.** Add `v: 2` to `SrsProgressStore`.
   Run `normalizeSrsCard`/`migrateSrsStore` at **every** read boundary:
   - Web `useSrs` localStorage parse and `GET /srs` merge.
   - Mobile `useSrs` SecureStore parse and `GET /srs` merge.
   - Mobile pull-merge bridge (`getEntityCache('srs_card')` rows) — normalize
     each payload state before it enters the store, and merge rather than
     blindly replacing the whole cards record so mixed old/new shapes can't
     resurrect.
   - Outbox enqueue: validate the serialized state shape before
     `enqueueSyncOp` (the sync-entities schema already requires `state:
     object`; add shape validation in the hook).
2. **Update `useSrs` on both platforms:**
   - `updateCard` writes the full serialized FSRS card.
   - Remove mobile's malformed fallback default (`{ ease: 2.5, ...,
     lastReview: '', nextReview: '' }` — string timestamps break LWW); use
     `newCard()` as the fallback.
   - Web's `reps === 0` data-loss warning needs FSRS semantics (`review → new`
     transitions only), or it will false-positive on undo.
   - Keep `lastReview` updated on every rating so multi-device merge still
     works.
3. **Update both review pages:**
   - Replace `sm2()`/`RATING_MAP` with `rate(card, rating)`.
   - ~~Header counts (blue/red/green) computed from the **whole language
     deck** (`store.cards[l2Code]` filtered to saved words), not the due-only
     `cards` array — otherwise learning/relearning cards waiting on
     `1m`/`10m` steps and future review cards disappear from the counts.~~
   - Header counts (blue/red/green) are Anki-style due-today counts
     (corrected 2026-08-13): blue = remaining new-card budget, red =
     learning/relearning cards due now, green = review cards due now
     (including overdue). Future-dated cards are not counted.
   - SRS info line: show "new" before first review, otherwise reviewed count from `reps`, last recorded `rating` in its button color and last-review datetime from `lastReview` in one combined timestamp/rating phrase. No due countdown or ease; omit unavailable previous rating.
   - Web reads `SettingsContext.review.dailyNewLimit` (disparity 3); mobile
     already does.
   - Undo stores and restores the full previous serialized card (memory state
     + step + due), not just `nextReview`.
   - All-done/no-due next-review calculations use `due` instead of
     `nextReview`.
   - Keep legacy compat fields written on every card (Phase 0 decision).
4. **Update the saved-words page** `getSrsStatus()` — it reads old fields and
   its "new" check (`nextReview === 0`) is already dead. Map to FSRS
   state/due (`new`/`learning`/`review`/`relearning` → existing dot colors).
5. **Update tests:** rewrite the `sm2()`-dependent blocks in
   `apps/web/src/hooks/use-srs.test.ts`; add store migration + normalization +
   mixed-shape merge tests. `npx turbo typecheck` alone is not sufficient —
   run `vitest`.
6. **Manual QA (both apps):** migrate a real account with existing saved
   words/cards; card front → reveal → rate (all four) → undo; empty states;
   no-context card; free cap; translation toggle; cross-device merge (web +
   mobile on the same account); offline rating on mobile, then sync.

Gate: typecheck + unit tests green; manual migration/QA pass on web and
mobile.

### Phase 3 — Mobile parity & guard fixes

Independent, small commits after the cutover.

1. **Real cloud-hydration guard (disparity 8).** `useCloudUserData().loaded`
   on web is a placeholder that flips true immediately, and the review page's
   `savedWordsEmpty` condition can trap a genuinely empty account in an
   infinite spinner. Add a `cloudHydrated` flag to the web saved-words
   provider and the mobile `SavedWordsContext`, set when the row-API fetch
   completes (even for an empty response), and gate the review pages on it.
   Port that flag, not the current condition.
2. **Mobile orphan pruning (disparity 4).** Add `pruneOrphans()` to mobile
   `useSrs` (mirror web) and call it from the review screen on load; wire the
   review screen's unsave path to remove the SRS card too. Note (2026-08-11):
   the review-screen unsave button added here was removed again as redundant —
   unsaving happens from saved-words/dictionary surfaces, and `pruneOrphans`
   deletes the orphaned card automatically on the next Review load.
3. **L1-translated entry lookup (disparity 6).** Mobile's
   `lib/dictionary-cache.ts` already re-exports the L1 cache helpers; add a
   mobile `lookupL1Text()` (port of web's `apps/web/src/lib/l1-lookup.ts`,
   using `POST /dictionary/lookup` with `l1`) and fetch on reveal for
   non-English L1, deduped/cached per entry id, with the offline fallback
   retained.
4. **No-context headword on web (disparity 2).** Mobile already shows the
   headword as the card front; add the same fallback to web.
5. **Empty-state CTA on mobile (disparity 14).** Add the Explore-videos action
   to mobile's no-words/no-due states.

Gate: typecheck + manual pass on both platforms for each item.

### Phase 4 — Free-cap client fixes & undo

1. **Undo decrements the daily counter** on both platforms: restore the card's
   schedule (already implemented) **and** release the rating back to the free
   budget (`reviewsDoneToday` and the `lpSrsReviewsDone:<userId>:<date>` key).
2. **Fix the UTC-midnight rollover.** Web memoizes the counter key on
   `session?.user?.id` only, so it never recomputes at midnight without a
   remount; mobile recomputes per render but nothing forces a render at the
   boundary. Add a day-boundary tick (or derive the key during render and
   re-read it on a timer) on both platforms.
3. **Web cap UI (disparity 9).** Disable + dim rating buttons at the cap like
   mobile (currently they stay enabled and `handleRate` no-ops).
4. **Unit tests** for counter increment/decrement/rollover (extract the
   counter logic into a small shared helper if needed for testability).

Gate: typecheck + manual free-user session crossing the cap and undoing across
the boundary.

### Phase 5 — Backend free allowance (delivered; re-scoped 2026-09-16)

Depends on the Phase 0 contract. This is a separate, larger change; do not
combine it with Phase 4.

1. **Schema:** per-user review-log table keyed by the client rating id, plus
   `user_srs_cards.created_at` (added lazily with `add column if not exists`;
   pre-existing rows back-fill to 0 so they can never consume today's
   allowance). Undo still writes void rows for the rating history.
2. **Flask:** enforce the allowance when a write would **create** a card
   (`srs_card_exists()`), never for a card already in the deck. Return
   `403 {"code": "srs_cap_reached", "cap": 20}`. Mirror the clients' Pro/trial
   determination from `user_subscriptions`.
3. **Clients:** no local counter, no review-screen gate. Both platforms clamp
   the effective limit with `effectiveDailyNewLimit()` and deny a free user's
   attempt to raise it above 20 in Settings → Review with
   `msg.free_new_cards_limit`.
4. **Tests:** backend tests in `zerotohero-python-server/test_app.py`
   (allowance counting per deck/day, existing-card reviews always accepted,
   auto-init creations counted, pro/trial exemption, future-dated rows
   ignored) plus the SPEC-054 row updated in Phase 0.

Gate: backend tests pass; web + mobile manual free-session QA against the local
Flask API (server started by the user, per repo rules).

### Phase 6 — Dead code & backward-compat cleanup

1. **Remove dead imports/helpers** flagged in disparity 16 (`fetchingEntries`
   is referenced by a render branch that never fires — remove the branch too;
   `handleSpeak` either wire it or delete it; unused `normalizeInstances`
   import; the mobile `removeWord` import is used by Phase 3, so only what
   remains).
2. **Retire the textbook SM-2 implementation** (`sm2()`, old `SrsFields`
   docs) once no code or test references it; keep the deck-budgeting helpers
   (`planNewDeck`, `createSrsStore`, `getLanguageCards`) with FSRS semantics.
3. **Deprecate `/srs/settings` (disparity 17), don't delete it.** Old
   installed clients still enqueue `srs_settings` ops; keep the Flask route
   and the `utils_sync.py` handler accepting writes (or turn it into a no-op
   like the bookshelf handler) until old clients are phased out. Stop
   reading/writing it from new code, update the admin page's
   `srs.dailyNewLimit` display, and remove the `srs_settings` entity from new
   sync writes.
4. **Rewrite `remainingNewCardsToday()`/`countNewCardsToday()` as the local-day
   new-card budget**, and update `planNewDeck` + both review pages to stop
   refilling after the daily quota is exhausted.
5. **Docs:** mark SPEC-066 complete/current, update SPEC-053's syncable-data
   table (SRS writes already go through the outbox), and note the
   legacy-field removal version.

Gate: `rg` shows no app code references the removed helpers; typecheck + full
test suite green.

## Verification

- [SPEC-023 Tier 4](023-mobile-e2e-testing.md) (R1–R7) is the behavioral test
  matrix, as revised in Phase 0.
- [SPEC-048 §R](048-mobile-release-plan.md) (mobile) and
  [SPEC-059 §R](059-web-release-qa-checklist.md) (web) are the human QA
  checklists.
- Each phase has its own gate above: typecheck + unit tests + manual QA before
  moving to the next phase.
- Run `npx turbo typecheck` after every phase and `npx vitest run` for the
  package/web test suites. Never run `npx tsc` from the repo root (heap OOM /
  silent-failure warning).
- Phase 2 is the single cutover: run typecheck + the full unit suite
  immediately before and after it, and manually exercise card front → reveal →
  rate → undo, empty states, the free cap, translation toggle, and legacy-data
  migration on both apps.

### Review screenshot feedback (2026-12-22)

- Only the word or phrase being tested is highlighted in the distinctive target color (e.g. *misa*, not unrelated saved *permiso* in the same sentence). Keep other context text tappable.
- The revealed definition must match the saved entry ID and the question’s contextual form; do not silently substitute an unrelated lemma or sense. Distinguish a different unsaved candidate in an in-place popup from the actual saved review record. If that exact reviewed record is unsaved, remove it from future/current review without deleting another sense or resetting other cards' progress. Maintain the session-isolation rules.
