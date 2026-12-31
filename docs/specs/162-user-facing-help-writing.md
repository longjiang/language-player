# SPEC-162 — User-facing help writing and localization standards

## Metadata
- **Spec ID:** SPEC-162
- **Feature:** User-facing help documentation writing, validation and localization
- **Status:** complete (writing standard; article audit is separate)
- **Created:** 2026-12-30
- **ROADMAP Phase:** Cross-cutting
- **See also:** [ARCH-008 — Documentation i18n pipeline](../arch/008-docs-i18n-pipeline.md), [ARCH-009 — Shared i18n pipeline](../arch/009-shared-i18n-pipeline.md)

## Scope

Applies to all learner-facing help for web, iOS, Android and the Chrome extension. The purpose is to help someone complete a task, not to describe implementation or announce changes. The English source guides live in `packages/docs/content/`; the Chrome extension's separate help content follows the same editorial and verification standard.

When writing or editing markdown documentation in `packages/docs/content/`, follow these guidelines:

## Tone and voice
- **Informal and friendly** — write like you're explaining to a friend, not writing a textbook
- **Second person ("you")** — address the reader directly; never use third person or passive voice
- **Short sentences** — break up long sentences; aim for one idea per sentence
- **Plain English** — use everyday, nontechnical language a learner can understand immediately. Explain only what the learner needs to know to use the feature. Write evergreen instructions in the present tense, not release-note announcements about what is new or changed.
- **Active voice** — "Click any word to see its definition" not "Words can be clicked to view definitions"

## Structure
- Each doc starts with an `# H1` title (used as the page title and sidebar label)
- Use `## H2` for main sections and `### H3` for subsections (these appear in the "On this page" sidebar)
- Keep paragraphs short (2-4 sentences max)
- Use bullet lists for features and tips; tables for reference data
- Every doc ends with a **Tips** section

## Content guidelines
- **Lead with "what" and "why"** — explain what the feature does and why it's useful before diving into how
- **Show don't tell** — describe actual use cases, not abstract capabilities
- **Assume zero prior knowledge** — explain terminology; don't assume the reader knows what "L1/L2" or "tokenization" means
- **Be concise** — cut filler words; every sentence should add value
- **Cross-link** — reference other docs when mentioning related features (e.g., "See [Dictionary](/docs/vocab/dictionary) for details")

## What to cut
- **Filler clauses** — drop "— useful for X", "so you can Y", "making it easy to Z". If the feature's value isn't self-evident from what it does, you haven't described it well enough.
- **Implementation details** — don't mention APIs, storage mechanisms, sync intervals, batch sizes, or other internals. Describe what the user sees and does, not how the code works under the hood.
- **Meta advice** — don't justify features with generic learning theory ("builds listening comprehension", "for languages with fast speech"). If a tip doesn't reference a specific button, shortcut, or workflow in the app, it doesn't belong in the docs.
- **"Automatically" + "in the background"** — pick one. If something happens without user action, "automatically" is enough.

## Verify before writing
- **Read the code** — before describing how a feature works, read the actual implementation. Don't guess. Incorrect descriptions (e.g., "overlays subtitles on top" when they're in a separate panel) are worse than no description.
- **Verify visible labels in the real UI** — a translation key existing in the CSV or being referenced in a component is not enough. Check the actual visible control text and the action on the web and native app (and any applicable states or language restrictions). Do not tell a learner to find an accessibility-only label, tooltip, internal component name, hidden control, or a concept that has no visible button. For icon-only controls, describe the visible icon and location. For example, a group with accessibility label `label.scale` has visible controls **HSK 2025** and **HSK 2010**; say “Choose **HSK 2025** or **HSK 2010**,” not “Choose **Syllabus**.” If different visible labels or navigation apply by platform, explain the distinction clearly.
- **Verify keyboard shortcuts for each supported desktop operating system.** Check the actual shortcut handlers or extension manifest; name Option and Command on macOS, and Alt and Ctrl on Windows, Linux and ChromeOS where applicable. If shortcuts are shared, say so; mention alternate or customizable bindings and touch-only alternatives when relevant. Do not assume a shortcut is available on every platform.
- **Open the app and the help page** — walk through the described task where practical, and verify that the doc renders correctly and appears in the directory/sidebar. Record the platform and state checked, and explicitly flag unverified claims rather than presenting guesses as fact.

**Example (good):**
> Click any word in the subtitles to see its definition and save it to your vocabulary list.

**Example (avoid):**
> The interactive subtitle feature enables users to select lexical items, which triggers the display of dictionary entries including definitions and audio pronunciation, with the option to persist selections to a personalized vocabulary collection.

## Cross-platform navigation and icon discoverability

The same help articles are read on the desktop web app, mobile web, tablets,
and phones running the native app. Do not assume a desktop layout. Verify the
actual entry points, control labels and icons across wide and narrow layouts,
and across platforms where the interaction differs.

- **Explain how to reach the control in each layout.** If a desktop top menu
  becomes the hamburger menu on a smaller display, state both paths in one
  concise instruction. Example: “From the top menu (or the hamburger menu on a
  smaller screen), open **Study**, then choose **Learning Path**.” Show the
  corresponding menu and Learning Path icons next to these references.
- **Include the actual matching icon alongside its label wherever the UI has
  one.** This applies to menu items, tabs, buttons, shortcuts, and other
  actionable controls referenced throughout the help, even when the label is
  visible on desktop. Use the real product icon, not an approximate emoji or
  decorative substitute. For controls whose appearance differs by platform,
  identify the actual corresponding variant and describe the difference if it
  affects recognition.
- **Cover icon-only and collapsed states.** If a responsive tab or button hides
  its text label, show the icon and describe it in ordinary words, so a learner
  can recognize it without guessing. For example, “Choose **Close**, or tap the
  X (close) icon on a smaller screen.” Avoid telling a learner to look for a
  label that is not displayed in the layout they are using.
- **Keep visual aids and text accessible.** Match the current iconography and
  theme; retain the translated label and a concise descriptive text alternative.
  Do not rely on the icon, color, position, or a tooltip alone. Icons are
  language-independent; protect their stable references in the translation
  pipeline and verify that they render in the shared web and native help
  surfaces (including offline native help). If icon rendering is not supported
  yet, add or propose a minimal reusable, allowlisted inline icon mechanism
  based on existing product icons, rather than raw HTML, arbitrary images or
  platform-specific screenshots. A renderer limitation is an audit gap, not
  a reason to silently omit the requirement.
- **Check real layouts.** Verify desktop web, narrow web/phone, tablet and
  native phone where available, covering collapsed menus, tabs, and icon-only
  controls. Use the existing dev sessions and available test devices, including
  physical iPad where practical. Distinguish physical verification from code
  inspection or simulator/component checks; document what remains unverified.

## Using translation keys in docs

Docs support `{$key}` syntax to reference CSV translation keys. When the page renders in a non-English locale, these keys are resolved to the locale's translation.

### Where to use keys

- **UI labels** — button names, tab titles, menu items (e.g., `{$action.search}`, `{$title.dictionary}`, `{$label.show_translation}`)
- **Language names** — always use `{$lang.zh}`, `{$lang.ja}`, etc. (never hardcode "Chinese", "Japanese"). Write the surrounding prose so the unchanged localized label will be natural in languages with grammatical case; use a label in quotation marks or a phrase equivalent to “if you are studying the language …” rather than forcing an inflection into the placeholder.
- **Proficiency levels** — `{$level.exam_cefr}`, `{$level.exam_hsk}`, `{$level.exam_jlpt}`

### Where not to use keys

- **Doc H1 titles** — if no exact key exists, use plain English. A hybrid like "Popup {$title.dictionary}" produces "Popup 词典" in zh-Hans. Use a single pure key (e.g., `# {$title.explore}`) or plain text (e.g., `# Popup Dictionary`).
- **Common English words** — "video", "watch", "min", "new" are not UI labels. Programmatic replacement can match these by accident — always manually verify.
- **Descriptive phrases** — "See [Dictionary](/docs/vocab/dictionary) for details" does not need a key unless referring to the UI element.

### Workflow

1. Read the doc and verify that the UI labels are actually visible on the relevant feature, state and platform; identify language names and level names that have CSV keys
2. Replace them with `{$key}` syntax (case-sensitive — match the CSV English value exactly)
3. Manually verify — check for false positives like `{$action.translation}s` (partial word matches)
4. Regenerate the approved locale translations following [ARCH-008](../arch/008-docs-i18n-pipeline.md). An English-only audit updates English source and its resolved web/native outputs first; do not automatically machine-translate other locales before English verification. For an approved full per-article translation:

```bash
nvm use 22 && node scripts/translate-doc.mjs packages/docs/content/<path>.md
```

This resolves `{$key}` and machine-translates the body via the Python `/translate` server (if running), merging into **`packages/docs/i18n/{locale}.json`**. That directory is the only docs-i18n output location — `apps/web/src/data/docs-i18n/` exists but is an **empty directory** and is not a merge target. Docs i18n currently covers **18 locales** (`packages/docs/i18n/*.json`: en, zh-Hans, zh-Hant, ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, th, tr, vi) — the same 18 as `SUPPORTED_L1S` and `translations.csv`, not a subset of a larger set. Requires Node ≥ 20 and authenticated translation access (see [SPEC-006](006-translation.md)). The legacy scripts may silently substitute English if translation fails. Stage/validate output before replacing existing locale entries; preserve the last successful translation on failure. Check placeholders, exact translated UI labels, internal links and Markdown structure, and verify translated meaning and fluency (not just key counts).

Mobile does not read `packages/docs/i18n/` at runtime — `scripts/build-docs-data.cjs` inlines every locale into `packages/shared/src/docs.ts` (a ~2.1 MB generated file) which mobile imports via the `@langplayer/shared` barrel. Web instead reads `packages/docs/i18n/*.json` from disk at request time. Regenerating that blob after editing docs is a separate manual step: the docs scripts have no npm-script wiring.

### Dynamic category titles

Sidebar category names are translated via the shared `docCategoryTranslationKey` helper (the `vocab` folder displays as **Study**, using `nav.study`). The directory follows shared menu order; article URLs remain stable. See ARCH-008.

## Audit acceptance criteria

Before treating an article audit as complete:

- Every named control maps to a visible, reachable label or an identifiable icon on the described platform, in the applicable UI state. No accessibility-only label is presented as on-screen text.
- Every referenced control with an associated icon includes the verified matching icon and localized label, with a text alternative for icon-only presentations. Navigation paths describe both full and compact layouts where relevant.
- Each workflow and platform-specific instruction matches the current product; the prose is plain English, useful, current and free of unnecessary technical detail.
- Each placeholder is an intentional exact reference to the UI or supported language/level label; every reference resolves and all links lead to the intended article.
- English source, rendered web help, mobile embedded English and the directory agree. Check the English article in the actual app where practical.
- For approved translated output, validate all references against the localization files and check the surrounding prose for language-specific grammar, accuracy and readability. Never accept incorrect meaning merely because all keys survived. Preserve valid existing translations if a request fails.
- Report the articles checked, evidence, unverified states, and remaining questions. Keep any requested follow-up audit and translation run separate from releasing changes.

## Inline controls and contextual help

- In an article body put a stable icon reference inside the bold text or link,
  e.g. **{@learning-path}{$title.learning_path}**. Keep headings, slugs and
  search excerpts free of icon codes. Use only the reviewed icon list. The
  adjacent label or description conveys the action to screen readers. Show
  Lucide controls on web and native, the menu's SF Symbol on iOS, and just
  the label for Android text-only menu actions. Do not load images or markup
  supplied by an article. Verify the references survive translation before
  writing output. See ARCH-008.
- For a learner task, offer one localized Docs shortcut to the relevant guide
  in the header or an existing menu, including when signed out. A modal or
  immersive view that hides this entry needs its own reachable path where
  help is useful. Keep Support, About, directory search and article links.
  Avoid duplicate entries on the same surface or a self-link on help pages.
  Preserve language, history and the ability to read linked guides offline
  on mobile. Never change a learner's access to a feature by opening help.
- Keep the separately published privacy policy unchanged. Extension help
  uses its own message keys and local icons. Do not regenerate other languages
  as part of an English pass.

### Extension entry and labels

Keep the extension’s five bundled topics (SPEC-086 §5). Open Docs to the
topic for the active tab. Offer the same local reader during first-run
language setup and when a page must be refreshed before it can host a
dialog. The first-run entry must work without an account or a language
pair. Do not send browsing context to a help service.

Extension message bodies use `{#flatKey}` for a visible control, `{@name}`
for an adjacent local icon and a final `## Tips` section. Use a fixed list
of allowed keys and icons. Chrome reserves dollar signs for substitutions.
Render existing plain-text messages as written. The English pass does not
rewrite the other locale files.
