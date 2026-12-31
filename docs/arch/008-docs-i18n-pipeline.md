# Documentation i18n Pipeline

## Metadata

- **Arch ID**: ARCH-008
- **Feature**: Docs i18n pipeline (`packages/docs/content` → `packages/docs/i18n/*.json`)
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-07-23
- **Last Updated**: 2026-12-30
- **ROADMAP Phase**: Cross-cutting (i18n)
- **Scope**: Web (Next.js), Mobile (React Native/Expo), docs content

## Context

For help writing and visible-label verification requirements, follow [SPEC-162](../specs/162-user-facing-help-writing.md). This architecture document describes the generation and translation pipeline.

The docs system (`packages/docs/content/`) contains Markdown articles across 5 categories (general, account, media, reading, vocab). These need to be served in all 18 supported UI locales. The docs contain two types of translatable content:

1. **UI labels** referenced in docs — button names, tab titles, language names, proficiency levels — which have existing CSV translation keys
2. **Body text** — freeform English prose that needs machine translation

The challenge is combining these two layers efficiently: resolving `{$key}` references from the CSV while also translating the body text per locale.

## Options Considered

### Option A: Store full translations per locale in markdown files
- **Pros**: Simple, no build step
- **Cons**: 18 copies of each doc to maintain, impossible to keep in sync, edits require touching all 18 files

### Option B: Run-time key resolution + on-demand machine translation
- **Pros**: No build step, always fresh
- **Cons**: Every page load hits the translate server, slow, expensive, unreliable

### Option C: Build-time pipeline (chosen)
- **Pros**: Fast page loads (pre-built JSON), key resolution from CSV (authoritative), machine translation only on doc edit
- **Cons**: Requires a build step after editing docs, translate server must be running during build

## Decision

**Option C: Build-time pipeline with three-layer architecture.**

### Layer 1: Key resolution (always on)
The CSV (`translations.csv`) is the source of truth for UI labels. Doc markdown files use `{$key}` syntax (e.g., `{$title.dictionary}`, `{$lang.ja}`) to reference CSV entries. These keys are resolved at build time by substituting the locale's CSV value.

Keys are resolved for **all 18 locales** including English — the `en` value is substituted directly, avoiding raw `{$key}` appearing in the UI.

### Layer 2: Machine translation (when server available)
The Python `/translate` endpoint at `localhost:5001` translates the body text from English to each target locale. Plain-text H1 titles (without `{$key}`) are also translated. The translator's placeholder protection keeps `{$key}` patterns intact during translation, so key resolution happens cleanly after translation.

### Layer 3: Locale JSON output
Both layers produce `packages/docs/i18n/{locale}.json` — an array of `{slug, title, content}` objects, one per doc. These files are committed and served statically at runtime.

### Data flow
```
.md source → {$key} resolution (CSV) → body translation (Python /translate) → {locale}.json → page render
```

## Scripts

Two pipelines serve two different targets:

| Pipeline | Target | Output | Translation |
|---|---|---|---|
| **Web** (`scripts/translate-doc.mjs`, `scripts/translate-docs.mjs`) | Next.js (server) | `packages/docs/i18n/{locale}.json` — 18 locale JSONs, one per language | ✅ Body text translated via Python `/translate` |
| **Mobile** (`scripts/build-docs-data.cjs`) | React Native (no Node.js at runtime) | `packages/shared/src/docs.ts` — single TypeScript module with all docs embedded as string content | Embeds English plus every existing locale, no runtime translation |

The web pipeline produces per-locale JSONs read at request time by the Next.js server. The mobile pipeline embeds English and the resolved locale JSONs directly into the app bundle via `@langplayer/shared`, since React Native has no filesystem access and can't fetch locale JSONs at runtime.

### Script reference

| Script | Scope | Translates? | When to use |
|---|---|---|---|
| `scripts/translate-doc.mjs` | One doc → all 18 locales | ✅ (if Python up) | **Daily driver.** After editing a single `.md` — resolves keys, translates body + plain H1, merges into locale JSONs. Shows per-locale progress (🗝/🌐). Example: `nvm use 22 && node scripts/translate-doc.mjs packages/docs/content/vocab/review.md` |
| `scripts/translate-docs.mjs` | All docs × all locales, or `--locale=xx` | ✅ (if Python up) | **Full rebuild.** Use after sweeping changes across multiple docs, or to regenerate all locales from scratch. Slow. Example: `nvm use 22 && node scripts/translate-docs.mjs --locale=zh-Hans` |
| `scripts/resolve-doc-keys.mjs` | One doc or all docs | ❌ | **Offline fix.** CSV key resolution only — no Python needed. Use when you only changed `{$key}` references and don't need body re-translation. Instant. Example: you fix a wrong key in `dictionary.md` — `{$action.translation}` → `{$label.show_translation}` — and run `node scripts/resolve-doc-keys.mjs --doc=vocab/dictionary`. All 18 locale JSONs update instantly without hitting the translate server. |
| `scripts/build-docs-data.cjs` | All docs → one `.ts` file | ❌ | **Mobile embed.** Walks all `.md` files, resolves `{$key}` to English via CSV, generates `packages/shared/src/docs.ts` with inline content. Mobile imports English as `DOCS` and locale entries as `DOCS_BY_LOCALE` from `@langplayer/shared`. Run after any doc edit + after `translate-doc.mjs`. |

Each web script merges into `packages/docs/i18n/{locale}.json` — existing entries for other docs are preserved.

## Inline control icons

The braced `{@id}` markers in SPEC-162 use the translator’s placeholder protection and bypass CSV substitution. Both translation commands check the returned icons before writing. Only help renders these tokens. Each app supplies its own static icon map (ADR-0003, ADR-0060), hides decorative artwork from screen readers and retains the text. Native article links select other embedded entries, including offline. Search removes markers before matching and truncation.

## Extension help translations

The extension’s separate learner-help bodies use its Chrome locale catalogs. Keep the reviewed translated help bodies and headings per help key in `apps/chrome-extension/scripts/help-translations.json`, keyed by the shared locale codes, so running the extension locale generator preserves reviewed prose. Keep `{#key}` and `{@icon}` markers intact and use the existing localized UI labels. Do not replace a failed translation with English prose. Where the app itself displays an English fallback because a CSV UI key lacks a localized value, the help uses that exact visible fallback label rather than inventing a different label.

## Search

The search index is built at request time from the locale JSON files via `getSearchIndex(l1)`. For any locale (including `en`), it loads `packages/docs/i18n/{locale}.json` and passes the array to Fuse.js on the client.

**Fuse.js configuration:**
```js
new Fuse(searchIndex, {
  keys: ['title', 'content'],
  threshold: 0.4,
  ignoreLocation: true,  // critical for Chinese/Asian languages — long docs penalize mid-document matches
  includeScore: true,
})
```

Without `ignoreLocation: true`, Fuse.js heavily penalizes matches deep in long documents, making 2-character Chinese queries (like 流程, 发现) return zero results even when the text literally contains them.

## Category titles

Category folder names (media, reading, vocab, account, general) are translated via `title.{folderName}` CSV keys. The key is derived dynamically from the folder slug — adding a new folder (e.g., `grammar/`) automatically looks up `title.grammar`. Both the sidebar (`DocSidebar`) and TOC page (`DocList`) use this pattern via the `CategoryTitle` client component. The existing `vocab` folder is displayed as **Study** using `nav.study` on web and native, matching the app navigation without changing article URLs.

## Documentation directory and heading

The public Docs and Support directories derive their article links from the
current Markdown tree, not a manually maintained table of contents. Web and
native order the main categories and articles from the shared product navigation
(`NAV_GROUPS`): General first, Media, Reading, Study, and Account last. Dashboard
is displayed under Media while its existing `general/dashboard` URL stays valid.
Related supplementary articles follow their menu item, and any unlisted articles
remain visible in alphabetical order after the known routes. English
resolved titles, search content and embedded mobile articles must cover the
same source slugs. The Docs page uses a start-aligned heading and subtitle
within the same content column as search and the directory. Ask AI sits at the
opposite edge on wide screens and wraps below the heading on narrow screens.
The heading and controls follow the selected `l1` locale, including RTL layout.

## Doc H1 titles

Doc H1s should use a pure `{$key}` (e.g., `# {$title.explore}`) when a matching CSV key exists, or plain English (e.g., `# Popup Dictionary`) when no key exists. Hybrid H1s like `# Popup {$title.dictionary}` produce broken mixed-language titles like "Popup 词典" and should be avoided. Plain-text H1s are machine-translated by the Python server during the build.

## Consequences

- For English review run `node scripts/translate-docs.mjs --locale=en` and `node scripts/build-docs-data.cjs`. Leave translation to a separate approved pass.
- Python `/translate` server must be running for full translation (falls back to key-only if unavailable)
- Node ≥ 20 required for `fetch` API (Node 18's experimental fetch cannot resolve localhost)
- `en.json` is now treated identically to other locale JSONs — it resolves `{$key}` to English values
- Web locale JSONs live in `packages/docs/i18n/`; mobile embed lives in `packages/shared/src/docs.ts`
- The mobile embed includes all existing locale files and a separate English fallback.
- `packages/shared/src/docs.ts` is a generated, ~28,500-line (~2.1 MB) file committed to the repo and imported by mobile
- Cross-references between docs use absolute paths (`/docs/vocab/dictionary`) and must be updated when files are renamed
- Category titles use `title.{folderName}` CSV keys dynamically — adding a new folder automatically picks up the translation

### Contextual entry and partial catalogs (SPEC-162)

`packages/shared/src/context-help.ts` maps an active task to an article.
Web uses the current interface locale on a normal Docs URL in a new tab.
Mobile presents that same path in the embedded reader over the current task.
Both platforms keep existing localized entries and fill missing paths from
resolved English at read time. Search, the directory, cross-links and deep
links see the same list. This does not translate or write to any catalog.

The generation scripts can also refresh unrelated policy text. For an
English-only review compare the generated diff against the starting revision
and keep only the requested English entries in both embedded lists. Keep the
published policy and all other language sections unchanged.

See the [surface inventory and verification notes](../audits/2026-12-31-learner-help.md).
