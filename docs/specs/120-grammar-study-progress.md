# SPEC-120: Grammar study progress

## Metadata

- **Spec ID**: SPEC-120
- **Feature**: Mark HSK grammar points as studied, from the browser list and from
  a point's detail page, and keep that mark across devices for a signed-in learner
- **Status**: implemented
- **Created**: 2026-11-30
- **ROADMAP Phase**: Phase 5: Content Features
- **Depends on**: [SPEC-119](119-grammar-browser.md) — the browser this attaches to
- **See also**: [SPEC-053](053-two-way-sync.md) — the durable sync log this will
  join when offline support lands; [SPEC-034](034-saved-words.md) — the per-user
  row pattern and the guest-to-account merge this copies

## Why

The grammar browser answers "what is this pattern called" and "how is it used",
but nothing records that a learner has worked through a point. A list of 1,144
items with no progress state is a reference, not a study tool.

## Scope

- A **checkbox per row** in the browser list, and a **Mark complete / Unmark
  complete** button on the detail page below the dictionary panels.
- Per-user persistence, with a device copy so a guest can still tick points.
- No streaks, no counts on the nav, no review scheduling. Those are other
  features.

## Data model

A completion is keyed by the syllabus **scale** and the point's id *within that
scale*: `2025` + `152.03`, or `2010` + the bank row id. The two datasets are
different syllabi, so a coincidentally equal id is a different point.

```sql
create table public.user_grammar_completions (
  user_id uuid not null,
  l2 text not null,
  scale text not null,
  point_id text not null,
  completed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, l2, scale, point_id)
);
```

Created lazily (`create table if not exists`) on first use, in the same style as
the saved-words and sync tables, so shipping this needs **no migration step**.
Row level security is enabled, matching the rest of the public schema.

For 2010 the `point_id` is the **bank row id, not the `code`**: a code spans
several rows (`3.06.1` has four), and the browser's detail page is per row.

## API

| Endpoint | Behaviour |
|---|---|
| `GET /grammar/progress?l2=zh` | The caller's completions: `{completed: [{scale, point_id}]}`. 401 when unauthenticated. |
| `PUT /grammar/progress` | `{l2, scale, point_id, completed}`. Upserts or deletes one completion and returns `{completed}`. Validates `scale ∈ {2025, 2010}`, caps `point_id` at 64 chars, and 401s when unauthenticated. |

Re-marking an already complete point keeps its original `completed_at` — the
learner finished it the first time. The write is **not** mirrored into
`user_sync_log` yet: the web client is online-only for this feature and the table
is authoritative. An offline outbox (SPEC-053) can add a `log_change` call in the
same transaction.

## Client behaviour

- A `GrammarProgressProvider` wraps the two grammar routes, so moving between the
  list and a point does not refetch the learner's ticks.
- **Signed in**: the provider reads the device copy first (instant paint), then
  GETs the server and **unions** the result in. A point marked while signed out is
  therefore not discarded by the first server read.
- **Signed out**: the device copy (`localStorage` key `zthGrammarComplete`) is the
  whole store. Marking works; it just does not follow the learner to another
  browser. The key is wiped on sign-out with the other user-local keys.
- **A failed write never looks saved.** The list checkbox is optimistic and
  reverts on error; the detail button is deliberately **not** optimistic, so its
  spinner is what the learner sees and the label flips only once the write lands.
- Ticking a row's checkbox must not navigate: the checkbox stops propagation and
  the row's click guard ignores `input`/`label`.

## Acceptance criteria

1. Checking a row's checkbox marks that point complete and does not open the
   detail view.
2. The detail page shows **Mark complete** below the dictionary panels; clicking
   it shows a spinner while the write is in flight, then **Unmark complete**.
3. Unmarking removes the completion and returns the button to **Mark complete**.
4. A signed-in learner's marks survive reload and a different browser (server
   read on load).
5. A signed-out learner's marks survive reload on the same browser and are never
   sent to the server.
6. A failed write reverts the checkbox and leaves the detail button unchanged.
7. Row and detail agree: marking in the list shows the detail button as
   **Unmark complete**, and vice versa.
8. The 2010 scale stores its own completions; the same-looking 2025 id is a
   different point.

## Workplan

### 1. Store and endpoints

`routes/grammar_progress.py` (`GET`/`PUT`, lazy DDL), registered in
`routes/__init__.py`; `getGrammarProgress`/`setGrammarCompletion` in
`@langplayer/api-client`.

- **Acceptance**: criteria 4, 8. Unauthenticated calls 401 rather than 500.
- **Commit** (backend repo): `routes: store grammar study progress per user`

### 2. Client store and UI

`providers/grammar-progress-provider.tsx`, the grammar `layout.tsx` that mounts
it, the row checkbox, the detail button, and the two translation keys.

- **Acceptance**: criteria 1, 2, 3, 5, 6, 7.
- **Commit**: `web: mark grammar points complete`

## Risks

- **Two stores, one truth per mode.** A guest's device copy and the account's
  server rows can disagree; the union on hydrate resolves it in the learner's
  favour (nothing is lost), at the cost of never being able to *un*mark on one
  device something marked on another while signed out. Acceptable until the sync
  outbox lands.
- **The table is per-feature.** A generic "completed content" store would have
  served grammar points and textbook lessons alike, but the two have different
  keys and different read patterns; this one is small and can be folded later.
