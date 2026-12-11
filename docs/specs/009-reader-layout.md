# SPEC-009: Reader Layout System

## Metadata
- **Spec ID**: SPEC-009
- **Feature**: Shared reader layout with responsive sidebar
- **Status**: complete
- **Created**: 2026-07-23
- **ROADMAP Phase**: Phase 4 (Reading)
- **See also**: [Shared i18n pipeline](../arch/009-shared-i18n-pipeline.md)

## Overview

Three reader pages — Notes Reader, EPUB Reader, and Web Reader — share an identical layout shell. Each has a title bar, a content area, and an optional sidebar panel. The layout adapts to screen width: on wide screens the sidebar sits beside the content; on narrow screens it becomes a full-width overlay.

## Applies To

| Page | Route | Sidebar content |
|---|---|---|
| Notes Reader | `/[l1]/[l2]/reader` | Saved notes list |
| EPUB Reader | `/[l1]/[l2]/epub` | Chapter table of contents |
| Web Reader | `/[l1]/[l2]/web-reader` | Placeholder (future) |

## Layout Zones

Every reader page has three vertical zones stacked top to bottom:

```
┌─────────────────────────────────────────┐
│  1. Title bar                           │ ← always visible, fixed height
├─────────────────────────────────────────┤
│                                          │
│  2. Content + sidebar (side by side)    │ ← fills remaining height
│                                          │
└─────────────────────────────────────────┘
```

### Zone 1: Title Bar

- **Always visible**, even when the sidebar overlay is open
- Left side: icon + page title (editable for saved notes)
- Right side: sidebar toggle button + optional actions (close, etc.)
- The sidebar toggle button MUST be reachable at all times — it is the only way to dismiss the sidebar overlay on narrow screens
- On the **Notes Reader's default screen** (no note open) the sidebar toggle
  also carries the **`action.list_all_notes`** text label, on both
  breakpoints: icon **and** label in the **same** control, so tapping either
  opens/expands the notes list. The label is the only place the notes list is
  announced now that the drop zone has no button of its own (see §"Notes Reader
  Default Screen"). With a note open the toggle is icon-only again.
- Does not show a language pair subtitle (removed as redundant)

### Zone 2: Content Area + Sidebar

Two sub-zones arranged horizontally:

| Sub-zone | Purpose |
|---|---|
| Content area | The reader panel — paginated tokenized text, page navigation, translation toggle |
| Sidebar | Page-specific controls (notes list, chapter TOC, future web reader tools) |

## Wireframes

### Wide Screen — Sidebar Open

```
┌──────────────────────────────────────────────────────────────────┐
│  [Site Header: Logo, nav, search, language, user]              │
├──────────────────────────────────────────────────────────────────┤
│  📖 Notes Reader                              [◼ ⨄ ◼]           │ ← title bar
├──────────────────────────────────────────────┬───────────────────┤
│                                               │  Notes            │
│                                               │                   │
│  Chapter content with tokenized text.         │  [+ New Note]     │
│  Each word is interactive — tap to see        │                   │
│  dictionary definitions.                      │  📄 Chapter 1     │
│                                               │  📄 My notes      │
│  Lorem ipsum dolor sit amet, consectetur      │  📄 Vocab list    │
│  adipiscing elit. Sed do eiusmod tempor       │  📄 Grammar       │
│  incididunt ut labore et dolore magna         │                   │
│  aliqua.                                      │                   │
│                                               │                   │
│  ← 1 / 4 →    |    [🔤 Translation]          │                   │
└──────────────────────────────────────────────┴───────────────────┘
```

### Wide Screen — Sidebar Closed

```
┌──────────────────────────────────────────────────────────────────┐
│  [Site Header: Logo, nav, search, language, user]              │
├──────────────────────────────────────────────────────────────────┤
│  📖 Notes Reader                              [◼ ⨄ ◼]           │ ← toggle shows "expand"
├──────────────────────────────────────────────────────────────────┤
│                                                                   │
│  Chapter content with tokenized text.                             │
│  Each word is interactive — tap to see                            │
│  dictionary definitions.                                          │
│                                                                   │
│  Lorem ipsum dolor sit amet, consectetur                          │
│  adipiscing elit. Sed do eiusmod tempor                           │
│  incididunt ut labore et dolore magna                             │
│  aliqua.                                                          │
│                                                                   │
│  ← 1 / 4 →    |    [🔤 Translation]                              │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
```

### Narrow Screen — Sidebar Closed (default)

```
┌──────────────────────────────────────┐
│  [Site Header: Logo, ☰, 🔍, 🌐, 👤] │ ← sticky, always visible
├──────────────────────────────────────┤
│  📖 Notes Reader         [◼ ⨄ ◼]    │ ← title bar
├──────────────────────────────────────┤
│                                       │
│  Chapter content...                   │
│  Lorem ipsum dolor sit amet.          │
│                                       │
│  ← 1 / 4 →  |  [🔤 Translation]     │
│                                       │
└──────────────────────────────────────┘
```

### Narrow Screen — Sidebar Open

```
┌──────────────────────────────────────┐
│  [Site Header: Logo, ☰, 🔍, 🌐, 👤] │ ← sticky z-50 (on top)
├──────────────────────────────────────┤
│  📖 Notes Reader         [◼ ⨄ ◼]    │ ← title bar z-50 (on top)
├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │
│ │  Notes                           │ │ ← sidebar panel
│ │                                  │ │   (full width overlay)
│ │  [+ New Note]                    │ │
│ │                                  │ │
│ │  📄 Chapter 1                    │ │
│ │  📄 My notes                     │ │
│ │  📄 Vocab list                   │ │
│ │  📄 Grammar                      │ │
│ │                                  │ │
│ └──────────────────────────────────┘ │
│   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │ ← dimmed backdrop
│   ░░ (content dimmed behind)     ░░  │
│   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │
└──────────────────────────────────────┘
```

### Narrow Screen — EPUB Reader (no EPUB loaded)

```
┌──────────────────────────────────────┐
│  [Site Header: Logo, ☰, 🔍, 🌐, 👤] │
├──────────────────────────────────────┤
│  📖 EPUB Reader                      │ ← no toggle (no EPUB loaded)
├──────────────────────────────────────┤
│                                       │
│        ┌─────────────────┐            │
│        │   ⬆ Upload icon  │            │
│        │                  │            │
│        │  Drop .epub here │            │
│        │  or click Browse │            │
│        │                  │            │
│        │  [Browse button] │            │
│        └─────────────────┘            │
│                                       │
└──────────────────────────────────────┘
```

## Wide Screen Behavior

On screens wide enough to show both panels side by side:

- The content area fills the available space
- The sidebar sits to the right at a fixed width
- Both panels are visible simultaneously
- The sidebar toggle button hides or shows the sidebar panel
- When hidden, the content area expands to use the freed space

## Narrow Screen Behavior

On screens too narrow for side-by-side layout:

- The sidebar is **closed by default** (no EPUB loaded = nothing to show)
- The content area fills the full width
- When the user opens the sidebar, it appears as a full-width section above the content:
  - The site header bar at the very top of the page remains visible
  - The reader's title bar (with the toggle button) remains visible above the sidebar
  - The sidebar panel fills the full width
  - The content area is pushed down below the sidebar
- The sidebar is still scrollable if its content exceeds the available height
- Tapping the toggle button again dismisses the sidebar and returns content to its full position

### Sidebar Toggle Button

- Always present in the title bar (when applicable: EPUB has chapters loaded, Notes has a note open)
- Icon changes to indicate current state (open vs closed)
- Toggles the sidebar between visible and hidden on all screen sizes

## Sidebar Content Per Reader

### Notes Reader Sidebar

- Header row: "Notes" title
- "New Note" button
- Scrollable list of saved notes
- Each note shows its title (or "Untitled") and creation date
- The currently selected note is highlighted
- Notes imported this session show an **"Imported" badge** (see §"Notes Reader Default Screen")
- Each note has a "more" menu (rename, delete)
- When not logged in, shows a prompt to log in

### EPUB Reader Sidebar

- Chapter navigation: Previous / Next buttons
- Scrollable table of contents with indented hierarchy
- Current chapter is highlighted
- Footer shows total chapter count

### Web Reader Sidebar

- Placeholder shell with a "Notes" header
- Content to be added in a future iteration

## Notes Reader Default Screen

When **no note is open**, the Notes Reader shows a default screen instead of
the editor/reader and its Edit/Read tabs (the tabs only exist for an open
note). Both apps implement it — web `apps/web/src/app/[l1]/[l2]/reader/page.tsx`,
mobile `apps/mobile/app/(tabs)/(reading)/index.tsx`:

- **Title bar** reads "Notes Reader"
- A **dotted (dashed) drag-and-drop area** — visually matching the Image
  Reader's drop zone — with a message explaining what the Notes Reader is and
  that text files can be dragged/pasted in to import them
- **Buttons:** the three actions below share **one wrapping row**
  (`flex flex-wrap items-center justify-center gap-2`, web parity): they stay
  inline when they fit and reflow onto a second line when the width — or a
  longer label in another locale — requires it. No action gets a row of its own.
  - **New Note** — creates an empty note and opens it (editor mode)
  - **Browse** — opens the OS file picker, **multi-select**; each text file
    (`.txt`/`.md`) is imported as its own note titled with the file name
    (extension included). After importing: the **last** imported note opens,
    and if **more than one** was imported the side panel also opens. Imported
    notes carry an **"Imported" badge** in the notes list for the rest of the
    session (cleared on reload/restart — session-only, no data-model change).
  - **Paste** — creates a new note with the clipboard text and opens it on
    **Read** (tokenized immediately); **Ctrl/Cmd-V** (web) does the same while
    no note is open. Because that path has no Edit → Read switch, the note is
    **auto-titled from the pasted text** explicitly (see § *Auto-title from the
    first line*) — a pasted note never keeps the "Untitled" placeholder.
  - **The notes list** — there is **no** button of its own in the drop zone.
    The title bar's sidebar toggle carries the `action.list_all_notes` label on
    this screen (see §"Zone 1: Title Bar") and opens the notes side panel
    (persistent panel on wide screens, slide-in sheet on narrow). **Mobile**
    additionally keeps a right-aligned button in its own row **above** the
    dotted drop area — the usual sidebar-toggle position, matching the
    note-open screen's toggle — spaced off the app header (`pt-4 pb-2`).

### Auto-restore vs. nav re-entry (web)

- **Auto-restore**: a fresh visit to the reader reopens the last-open note
  (`lp_reader_last_note` in localStorage) — parity with the mobile reader's
  saved-active-note restore.
- **Nav re-entry**: tapping Nav → Notes Reader while a note is **already open**
  (the URL loses its `?noteId` param) closes the note and lands on the default
  screen — mirroring the EPUB reader's same-route Rule A close.

## Notes Reader: the Edit and Read Tabs

An **open note** has two tabs (the tabs exist only for an open note — see the
default screen above):

- **Edit** — a plain textarea for the note's text, with **Add Sample Text** and
  **Read** below it. The two share that row **full width** (each `flex-1`, web
  parity) and there is **no divider line** above it — the textarea's own margin
  is the separation. (The action was labelled **Tokenize** until 2026-12-11; it
  is the same Edit → Read switch either way.) The textarea keeps a **margin
  around it** — it never touches the window/panel edges — matching the web
  editor, which sits inside the page's `px-4` with its own `p-4`. (Mobile adds the margin on a wrapper
  `View`; it does not restyle the shared `Textarea`, whose contract keeps
  padding/border/radius at the component.) Notes autosave while typing.
- **Read** — the paginated, tokenized reader with translation (SPEC-087).

The tab moves **only on an explicit user action**:

| Action | Result |
|---|---|
| Tap/click **Edit** | Shows the textarea |
| Tap/click the **Read** tab, or the **Read** button below the editor | Shows the paginated reader |
| **New Note**, or opening an empty note | Opens on **Edit** |
| Selecting a note that has text | Opens on **Read** |
| Import / paste that opens a note | Follows the two rules above |

**Editing text never switches tabs.** Autosaving, note sync, or a server
refresh may replace the open note's body underneath the editor, but that must
not move the tab — the user leaves the editor only by tapping **Read** or
**Read** (the button). (Both apps decide the tab from the body they just loaded — a note
with no text opens on Edit — and set it only in explicit handlers: select note
→ read (edit when the body is empty), new note → edit, Read tab / Read button →
read. Mobile tracks its open editor session by note id + the body it was loaded
with, and adopts an incoming body only while the text is untouched —
`apps/mobile/app/(tabs)/(reading)/index.tsx`.)

### Auto-title from the first line (leaving the editor)

Leaving the editor for the reader is also the moment an unwanted placeholder
title is replaced by a real one:

- **Trigger** — every Edit → Read switch: tapping the **Read** tab and the
  **Read** button below the editor alike — **and the Paste action**, which lands
  the note in the reader with no switch at all (both apps arm a one-shot title
  pass for the pasted note id). A note opened straight into Read by *selecting*
  or *importing* it is **not** auto-titled: no switch happened, and an imported
  note keeps its file name. Web runs the switch case in `handleTokenize` (the
  single exit from the editor — `ReaderPanel` routes its Read tab through
  `onTokenize`), mobile in `handleTabChange` off the critical path, so the tab
  switches immediately.
- **Only for placeholders** — the title is replaced only while it still reads
  as `msg.untitled_note` in the current interface language, the English
  `Untitled`, or is empty. A title the user typed is never overwritten, and a
  note with no text has nothing to derive from.
- **The title** — the note's first **non-empty** line, with leading Markdown
  heading (`#`…`######`) and quote (`>`) markers stripped.
- **Trimmed to 10 tokens, not 10 words** — the line is tokenized first, and the
  title keeps the first **10 word tokens** (tokens the lemmatizer resolved),
  with a trailing `…` when the line continues. Counting tokens is what makes
  the trim meaningful for L2s written without spaces: a 30-character Chinese
  line is one whitespace "word" but dozens of tokens. Spaces and punctuation
  between the kept tokens ride along, so the title is a plain slice of the line.
- **Tokenizer** — the same pipeline that tokenizes the reader's blocks: web's
  `/lemmatize-normalized/batch`, mobile's `lemmatizeText` (server-first, local
  fallback — SPEC-018). If tokenization fails or is unavailable (offline,
  server down), the line falls back to whitespace words; tokenizer output that
  does not reconstruct the line is rejected rather than glued into one word.
- **Same rules on both platforms** — the logic is shared
  (`packages/utils/src/note-title.ts`), so a note gets the same title whichever
  client it is opened in. The rename goes through the normal note-update path
  (web `PATCH /user-notes/:id`, mobile `renameNote` with its optimistic update,
  body-cache patch and offline sync queue).
- **It is not a tab switch** — the tab moves because the user asked for Read;
  the rename is a consequence of that explicit action, and it never moves the
  tab back.

## Edge Cases

- **No EPUB loaded**: Sidebar toggle hidden, upload zone shown in content area
- **EPUB parse failure**: Error message shown in content area with a close button to reset
- **Non-EPUB file dropped**: Inline error message below the upload zone
- **Offline/unreadable file**: Inline error message (e.g., Dropbox placeholder)
- **Empty notes list**: "No notes yet" message when logged in; login prompt when not
- **Notes loading error**: Inline error message in the sidebar
- **No URL loaded (web reader)**: Empty state with instructions

## Component Tree

```
ReaderPage
├── TitleBar
│   ├── Icon
│   ├── Title (editable for notes)
│   └── SidebarToggle
└── ContentRow
    ├── ReaderSidebar
    │   └── (NotesSidebar | EpubChapterSidebar | placeholder)
    └── ContentArea
        └── ReaderPanel
            ├── PaginatedText
            ├── PageNavigation
            └── TranslationToggle
```

## Interaction Summary

| Action | Result |
|---|---|
| Click sidebar toggle | Opens or closes the sidebar panel |
| Select a note in sidebar | Loads that note in the reader (Edit when its body is empty) |
| Select a chapter in sidebar | Loads that chapter in the reader |
| Click "New Note" | Creates a blank note, switches to edit tab |
| Click "Read" (the tab, or the button below the editor) | Switches to the read tab — the only way in — and auto-titles a note still titled "Untitled" from its first line (10 tokens max) |
| Edit a note's text | Stays on the current tab (an autosave never switches tabs) |
| Rename a note | Inline title editing via pencil icon next to the title (saved notes only; both apps), or the sidebar's more-menu |
| Close EPUB | Returns to upload screen |
| Press arrow keys | Navigate pages in the reader |
| Toggle translation checkbox | Show/hide translated text blocks |

## Revision (2026-09-11) — Editor margin, title-bar notes label, empty-note tab, auto-title

Four behaviors were requested and are now specified above:

- **Auto-title from the first line** on every Edit → Read switch (§"Auto-title
  from the first line (leaving the editor)") — new, and the only rule here that
  changes a note's data. Implemented once in
  `packages/utils/src/note-title.ts` (20 unit tests) and called by both apps.
- **Opening an empty note lands on Edit** — the tab table has said so since the
  tabs were specified, but **web** forced Read in both note-open paths
  (`handleSelectNote` and the `?noteId` mount effect); that is fixed. The same
  section's parenthetical ("web … select note → read") was the stale half of the
  contradiction and is rewritten.
- **Web: the "List All Notes" button is gone from the drop zone**; the title
  bar's sidebar toggle carries the `action.list_all_notes` label on the default
  screen instead (§"Zone 1: Title Bar", §"Notes Reader Default Screen"). Mobile
  keeps its own right-aligned row above the drop area.
- **The editor text area keeps a margin** on both platforms (§"Notes Reader:
  the Edit and Read Tabs").

Also recorded: **mobile now has the title-bar edit-title pencil** the spec's
Interaction Summary already promised (it previously offered rename only from the
notes sidebar's more-menu) — commit `207bcdea`.

## Revision (2026-09-11) — Explicit Edit/Read switching, mobile List All Notes row

Two behaviors that were never written down are now specified above:

- **The Edit/Read tabs switch only on an explicit action** (§"Notes Reader: the
  Edit and Read Tabs" + the Interaction Summary rows). Mobile previously
  re-derived the tab from the current-note object, so the 2-second autosave
  flipped the user into Read mode mid-editing; web never had that behavior.
- **Mobile's "List All Notes" button** lives in its own right-aligned row above
  the dotted drop area, spaced off the app header — recorded in §"Notes Reader
  Default Screen" (shipped in `e568d7dd` without a spec update).

## Revision (2026-12-11) — Mobile web reader fills the remaining height

The mobile web reader was the one reader screen that put the whole page —
header, URL bar and the paginated panel — inside a page-level `ScrollView`
(`apps/mobile/app/(tabs)/(reading)/web-reader.tsx`). A `flex-1` child of a
`ScrollView` has no bounded height to fill, so a **short article collapsed the
reader panel to its own content height**: the page bar (counter / translation
switch / TOC / search / Ask AI) floated directly under the last paragraph and
the rest of the screen was dead space below it — a direct violation of this
spec's Zone 2 rule that the content area **fills the remaining height**.

Now, with web parity (`apps/web`'s web reader is a full-height flex column:
`h-[calc(100vh-57px)] flex flex-col`, reader `min-h-0 flex-1 flex flex-col`):

- Header and URL bar are fixed at the top of a bounded column; the reader panel
  is `flex-1` in that column, so the page area fills the available height and
  the page bar sits at the bottom of the screen.
- The screen reports its measured page-display area to the pagination hook
  (`onViewportLayout`) — the same wiring the EPUB, image and notes readers
  already have — so page breaks match the space the panel really occupies
  instead of the `windowHeight − 260` fallback.
- Only the empty state (curated reading suggestions) scrolls; the reader keeps
  its own page scroll.

## Revision (2026-12-11) — Mobile notes drop zone: Paste joins the button row

The mobile default screen split its three actions across two rows — New Note and
Import Files inline, **Paste on a centred row of its own below them** — while web
has always drawn all three in one wrapping row
(`flex flex-wrap items-center justify-center gap-2`,
`apps/web/src/app/[l1]/[l2]/reader/page.tsx`). Mobile now uses the same single
wrapping row (`apps/mobile/app/(tabs)/(reading)/index.tsx`), so the three sit
inline on a tablet and reflow onto a second line on a phone or under a longer
locale's labels. The §"Notes Reader Default Screen" button list records the rule.

## Revision (2026-12-11) — Mobile paste lands in the reader

The **Paste** button on mobile created the note and opened it on **Edit**, so a
pasted article had to be tokenized by hand; web has always opened it on **Read**
(its paste handler sets `activeTab = 'read'`). Mobile now does the same: the
paste handler saves the pasted text first, then switches to the reader, so the
first page is already paginated. A pasted note therefore joins imported ones in
the "opened straight into Read" case of § *Auto-title from the first line* — it
is **not** auto-titled, because no Edit → Read switch happened.

## Revision (2026-12-11) — Editor actions: full width, one label, no divider

Reviewing the mobile notes editor against web turned up three small drifts, all
fixed on that screen: the action row now splits the width evenly (both buttons
`flex-1`, matching web's `flex gap-2` row), the **divider line** between the
textarea and that row is **gone** (web has none — the textarea's own margin is
the separation), and the second button reads **Read** instead of **Tokenize** on
both platforms, with the Read tab's icon — it is the Edit → Read switch, not a
separate "tokenize" step, and the tab/button pair now names it the same way.

## Revision (2026-12-11) — Pasted notes are auto-titled

Pasting creates a note and opens it straight in the reader, and a note opened
straight into Read is normally *not* auto-titled (no Edit → Read switch — see
§ *Auto-title from the first line*). For Paste that rule left the note stuck on
the "Untitled" placeholder forever, so **the Paste action is now the second
auto-title trigger**: both apps arm a one-shot pass for the pasted note id and
title it from the first line of the pasted text once that text is the note's body
(web `apps/web/src/app/[l1]/[l2]/reader/page.tsx`, mobile
`apps/mobile/app/(tabs)/(reading)/index.tsx`). Imported notes are unchanged —
they keep their file name.
