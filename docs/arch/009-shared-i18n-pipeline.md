# Shared i18n Pipeline — Single Source of Truth

## Metadata

- **Arch ID**: ARCH-009
- **Feature**: Shared UI i18n pipeline — `translations.csv` → `packages/shared/locales/*.json`
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-07-23
- **Last Updated**: 2026-12-10
- **ROADMAP Phase**: Cross-cutting (i18n)
- **Scope**: Web (Next.js), Mobile (React Native/Expo), Chrome Extension
- **Supersedes**: [ADR-0009](../adr/0009-go-i18n-migration-react-intl.md) (implementation complete; this doc documents the ongoing pipeline)
- **See also**: [ADR-0010](../adr/0010-port-web-to-mobile-fresh-start.md), [ADR-0011](../adr/0011-shared-design-tokens.md)

## Context

ADR-0009 migrated the GO mobile app from `i18n-js` to `react-intl`, aligning both apps on ICU MessageFormat `{key}` syntax and a shared locale directory. Since then, we've discovered that the sync script (`sync-translations.mjs`) defaulted its output to `apps/web/messages/` — a directory that no app actually imports from. Both `apps/web` and `apps/mobile` read from `packages/shared/locales/`. This doc documents the corrected pipeline and the full workflow for managing translations.

## Single Source of Truth

This section covers **UI strings** (`action.*`, `msg.*`, etc.). Language
names (`lang.*`-style lookups) have a separate source of truth — see
[Language Name Translations](#language-name-translations-lang) below.

```
translations.csv                    ← The one and only source
        │
        ▼
sync-translations.mjs csv-to-json   ← One command, no flags needed
        │
        ▼
packages/shared/locales/*.json      ← 18 nested locale JSONs
        │
   ┌────┴────┐
   ▼         ▼
apps/web   apps/mobile              ← Both apps import from here
```

### Why a single CSV?

| Benefit | Detail |
|---|---|
| **No drift** | A string added in one app is immediately available in the other. Zero per-app translation copies. |
| **One edit surface** | Adding a new key touches one CSV row. The script regenerates all 18 locale JSONs. |
| **Flat diff** | CSV diffs in PRs are readable — one line per key, not nested JSON restructuring noise. |
| **Tooling** | Scripts for adding keys, finding dead keys, validating ICU syntax, batch translating, and document key resolution all operate on the CSV. |

## The Pipeline

### Output directory: `packages/shared/locales/`

The sync script writes nested locale JSONs to `packages/shared/locales/` by default. This is the single directory both apps import from:

| App | Library | Import mechanism |
|---|---|---|
| **Web** (`apps/web`) | `next-intl` (ICU MessageFormat) | `apps/web/src/i18n.ts` — `import from '../../../../packages/shared/locales/${locale}.json'` |
| **Mobile** (`apps/mobile`) | `react-intl` (ICU MessageFormat) | `IntlProvider.tsx` — static `import from '@langplayer/shared/locales/${locale}.json'` |
| **Legacy mobile** (`apps/mobile`) | `react-intl` | `load-messages.ts` — `require('../../../../packages/shared/locales/${locale}.json')` |

The deprecated `apps/web/messages/` directory is no longer used and should not be relied upon.

**Development reload.** `packages/shared/locales/` lives outside `apps/web`, so
the web dev bundler does not watch it: a dynamic `import()` keeps the module it
cached at startup, and every key added by `csv-to-json` renders as its raw id
until the dev server restarts. `apps/web/src/i18n.ts` therefore reads the JSON
**from disk in development** (keyed by the file's mtime, so one read per change
rather than one per request). Production keeps the bundled imports, which are
what the deployed server functions contain. Effect: after regenerating the
locales, reload the page — no restart. Mobile still needs a Metro restart,
because its locale imports are part of the JS bundle.

### JSON format: Nested

Both apps use nested JSON (`{ "action": { "cancel": "Cancel" } }`). `next-intl` resolves dot-paths natively. `react-intl` expects flat keys, so the mobile app bridges this with a `resolveNested()` helper in its `useT()` hook (see ADR-0009 § Architecture).

### Commands

```bash
# CSV → 18 locale JSONs (writes to packages/shared/locales/ by default)
node scripts/sync-translations.mjs csv-to-json

# Override output directory (rarely needed)
node scripts/sync-translations.mjs csv-to-json --out some/other/dir

# 18 locale JSONs → CSV (reads from packages/shared/locales/ by default)
node scripts/sync-translations.mjs json-to-csv
```

### Adding a new translation key

Per `AGENTS.md` i18n workflow:

1. **Create a JSON payload file** with the key + English text + all 18 locale translations (all-or-nothing — the script rejects partial data):

```json
{
  "key": "msg.my_new_key",
  "en": "English text here",
  "zh-Hans": "...",
  "...": "all 18 locales required"
}
```

2. **Add the key to the CSV:**

```bash
node scripts/add-translation-key.mjs path/to/payload.json
```

3. **Regenerate locale JSONs:**

```bash
node scripts/sync-translations.mjs csv-to-json
```

4. **For docs** that use `{$key}` syntax, regenerate doc translations:

```bash
node scripts/translate-doc.mjs apps/web/content/docs/<path>.md
```

### Other scripts

| Script | Purpose |
|---|---|
| `add-translation-key.mjs` | Safely insert/update a single row in the CSV with all 18 locales |
| `sync-translations.mjs` | Bidirectional CSV ↔ JSON sync |
| `audit-translations.mjs` | Check CSV for missing/empty cells |
| `batch-translate.mjs` | Machine-translate empty cells for a specific locale (skips ICU) |
| `find-dead-keys.mjs` | Detect keys unused in both apps before deletion |
| `validate-icu.mjs` | Validate ICU MessageFormat syntax in all locale values |
| `translate-icu.mjs` | Reference for manual ICU plural translations |
| `translate-doc.mjs` | Resolve `{$key}` in doc markdown, machine-translate body |
| `resolve-doc-keys.mjs` | Resolve `{$key}` in doc markdown without translation |

## Language Name Translations (`lang.*`)

Language names are **not** stored in `translations.csv`. The source of truth
is `apps/web/src/lib/language-names-i18n.ts`, which exports
`LOCALIZED_LANGUAGE_NAMES` — a `Record<locale, Record<code, name>>` covering
all locales shipped in the app.

> The original generator input,
> `zerotohero-nuxt/static/translations-csv/translations-languages.csv`, is
> **legacy / reference-only**. Per AGENTS.md the Nuxt app must not be edited,
> so edits happen directly in the generated TypeScript file, which is now
> canonical.

### Resolution order

`languageName(code, uiLocale)` in `apps/web/src/lib/language-data.ts`:

1. `LOCALIZED_LANGUAGE_NAMES[uiLocale][code]` — current UI locale
   (`zh-Hans` / `zh-Hant` normalize to `zh`).
2. `LOCALIZED_LANGUAGE_NAMES.en[code]` — English fallback.
3. Static `LANGUAGE_NAMES[code]` in the same file — native/English fallback.
4. `code.toUpperCase()` — last resort.

`displayLanguageName(code, uiLocale)` additionally tries
`Intl.DisplayNames` before falling back to `languageName()`.

### Editing workflow

Edit `language-names-i18n.ts` directly:

1. Add or update the code in **every locale block** (30 blocks as of
   2026-08-11). Missing a locale means that locale silently falls back to
   English.
2. Keep entries near their alphabetical neighbors for readability.
3. Run the web typecheck (`tsc -p apps/web/tsconfig.json --noEmit`).

No CSV or `sync-translations.mjs` step is involved.

### Coverage notes

- `nan` (Min Nan) and `lzh` (Literary Chinese) were backfilled for all
  locales on 2026-08-11. The legacy CSV caused this gap: its "Min Nan" row
  had empty ISO code columns, and "Literary Chinese" had no row at all.
- `LANGUAGE_NAMES` in `language-data.ts` is the English/native fallback and
  should cover every code that appears in the localized table.
- The file contains more locale blocks (30) than the 18 shipped locale JSONs;
  that is a legacy superset and is fine to keep.

## The `useT()` Hook

Both platforms expose an identical hook signature:

```tsx
const t = useT();
<p>{t('action.cancel')}</p>
<p>{t('msg.saved_count', { count: 5 })}</p>
```

| Platform | Implementation | Library |
|---|---|---|
| **Web** | `apps/web/src/hooks/use-t.ts` | Wraps `useTranslations()` from `next-intl` |
| **Mobile** | `apps/mobile/hooks/use-t.ts` | `resolveNested()` bridge over `useIntl()` from `react-intl` |

Components never know which i18n library is underneath. The hook handles:
- Dot-path resolution (`action.cancel` → nested object traversal)
- Simple `{key}` placeholder replacement (direct string substitution for non-ICU strings, avoiding `react-intl`'s flat-key validation)
- Complex ICU formatting (`{n, plural, ...}`, `{gender, select, ...}`) via `intl.formatMessage()`
- Fallback to the key name itself if the message is not found (fail-visible in dev)

> **Raw templates when no `values` are passed.** Both `useT()` hooks return the
> **raw** message text (with `{placeholder}` intact) when `t(key)` is called
> WITHOUT a `values` object. This is required by the shared LLM prompt builders
> in `@langplayer/utils` (`buildWordExplainPrompt` / `buildExplainBlockPrompt`),
> which receive the un-substituted `prompt.*` templates and substitute
> `{l2Name}`, `{word}`, etc. themselves. Without this, the web hook (which wraps
> `next-intl`) would throw a `FORMATTING_ERROR` on the unbound placeholders —
> the "intl string context variable l2Name was not provided" crash that produced
> empty "Let DeepSeek Explain" bubbles. `apps/web/src/hooks/use-t.ts` therefore
> resolves the raw string from `useMessages()` when `values` is absent and only
> delegates to `next-intl` when `values` is provided. This keeps the two apps in
> lock-step with the documented contract.

## ICU MessageFormat

Both libraries support the ICU MessageFormat standard:

**Pluralization:**
```json
"msg.saved_count": "{count, plural, =0 {No words saved} one {# word saved} other {# words saved}}"
```

**Selection:**
```json
"msg.welcome": "{gender, select, male {Welcome back, sir} female {Welcome back, ma'am} other {Welcome back}}"
```

**Rich formatting:**
```json
"msg.progress": "You've watched {hours, number} hours — {pct, number, percent} of your goal"
```

ICU keywords (`one`, `other`, `plural`, `select`, `#`) must **never** be translated — they are part of the ICU syntax, not user-facing text.

### Composing sentences: use a placeholder, not string concatenation

When one translated sentence has to carry another, put the second one in the
**message**, not next to it in JSX:

```tsx
// WRONG — the hardcoded space and punctuation are wrong for zh/ja
{t('msg.no_cards_due_desc', { total, deck })} {t('msg.next_review_date', { date })}

// RIGHT — each locale decides the separator and the punctuation
{t('msg.no_cards_due_desc', { total, deck, followUp: t('msg.next_review_date', { date }) })}
```

`msg.no_cards_due_desc` ends with `{followUp}`. The
English value spaces it (`. {followUp}`) while zh-Hans / zh-Hant / ja append it
directly (`。{followUp}`). The completion screen uses `msg.all_done_desc`
with `{lineBreak}` between sentences and a newline inside the optional
`{followUp}` value so a missing date leaves no blank line. Concatenating in JSX froze one separator for all 18
locales and produced `…可供学习。 下次复习日期：…` in Chinese.

### Placeholder spacing in continuous-script locales

zh-Hans, zh-Hant and ja are written without spaces between words, so a
placeholder must not be padded: write `您的{deck}卡组中有{total}张卡片`, never
`您的 {deck} 卡组中有 {total} 张卡片`. The same applies to sentences that end in a
full-width period — nothing goes between `。` and the next sentence. Latin,
Cyrillic, Arabic, Korean and Thai values keep the spaces they need. `{date}`-style
values may themselves be a phrase ("今天 18:26"), which is why date sentences
are written as a label (`Next review: {date}.`) rather than as a sentence that
assumes an absolute date ("Your next review is on {date}.").

## Key Naming Conventions

| Prefix | Category | Example |
|---|---|---|
| `action.*` | Button/action labels | `action.cancel`, `action.search` |
| `msg.*` | Informational/status messages | `msg.loading`, `msg.no_results` |
| `error.*` | Error messages | `error.general`, `error.login` |
| `title.*` | Page/section titles | `title.dictionary`, `title.settings` |
| `label.*` | Form/UI labels | `label.show_translation`, `label.email` |
| `nav.*` | Navigation items | `nav.media`, `nav.explore` |
| `lang.*` | Language names | `lang.zh`, `lang.ja` |
| `level.*` | Proficiency levels | `level.exam_cefr`, `level.exam_hsk` |

## Supported Locales (18)

`en`, `zh-Hans`, `zh-Hant`, `ar`, `de`, `es`, `fr`, `id`, `it`, `ja`, `ko`, `nl`, `pl`, `pt`, `ru`, `th`, `tr`, `vi`

Priority order for discovery: `en`, `zh-Hans`, `zh-Hant`, then alphabetical.

## Consequences

- **Single output directory**: `sync-translations.mjs` now defaults to `packages/shared/locales/`. The old `apps/web/messages/` directory is vestigial. No `--out` flag needed for normal workflow.
- **All apps consume from one place**: Adding a translation key and running `csv-to-json` makes it available to web, mobile, and legacy mobile simultaneously.
- **No per-app translation copies**: Eliminates the risk of one app having stale translations.
- **The pipeline is the documentation**: The scripts themselves are the source of truth for the workflow. This doc captures the "why" and the architecture; the scripts capture the "how."
