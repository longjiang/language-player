# SPEC-094: Popup Dictionary External Search Panel

> [SPEC-148](148-tabbed-popup-dictionary.md) replaces the paired buttons and per-card image links in the web and mobile popups with Context and External tabs. The link builder, standalone hub and extension remain unchanged.

## Metadata

- **Spec ID**: SPEC-094
- **Feature**: "External Search" collapsible panel in the popup dictionary, listing curated external lookup links grouped by heading
- **Status**: complete (web + mobile + Chrome extension); the extension shipped in SPEC-135 EXT-26 / EXT-27 (`a8a3bfa39`, `b37a1910b`)
- **Created**: 2026-09-07
- **Last Updated**: 2026-12-09 — Chrome extension added to scope
- **ROADMAP Phase**: Phase 4 (Reading) — dictionary popup
- **Web ref**: `apps/web/src/components/dictionary-popup.tsx` (image button), Classic `zerotohero-nuxt/components/LookUpIn.vue` + `EntryExternal.vue`
- **Mobile ref**: `apps/mobile/components/dictionary/DictionaryPopup.tsx` (image button)
- **Extension ref**: `apps/chrome-extension/src/components/DictionaryCard.tsx` — implemented (`a8a3bfa39`, `b37a1910b`)

## Overview

The popup dictionary today shows a single "Search Google Images" button (icon-only). This spec replaces that button with an **"External Search"** button (globe icon + label + downward chevron) that toggles a panel below it. The panel lists curated external lookup links grouped under three headings:

1. **Images** — Bing Images and Google Images. Both serve the same term, each scoped to the target language.
2. **Reference** — Wikipedia, Baidu Baike (for Chinese/han-script), grammar wikis, etymology, etc.
3. **Dictionaries** — Wiktionary plus language-specific dictionaries (Jisho, 汉典 ZDIC, Cambridge, Naver, etc.).

Every link is a button that shows the site's **favicon**, a **title**, and an **external-link icon**. Clicking opens the target in a new tab (web) or the in-app browser (mobile). The panel has the same collapsible toggle behavior as the existing "Context Sentence" button, so the popup stays compact until the user expands it.

The option set is **per-language** — it depends on the L2 (target language) and, for a few sources, on the L1 (user's native language) and the L2's script properties (han/kana, etc.). The set is derived from Classic's `LookUpIn.vue` / `EntryExternal.vue`, which is the source of truth for which external sources exist for which language.

The **"Context Sentence"** and **"External Search"** toggles render as two equal-width buttons sharing one row (each `flex-1`, i.e. a 50/50 split) with identical icon / label / trailing-chevron styling, so the popup action row reads as one consistent pair.

Within each group the links render in a **two-column grid** (each button is a bordered cell showing the site's favicon, a title, and an external-link icon) rather than a single-column list.

The same `ExternalSearch` component is also surfaced as an **External Search** tab (Globe icon, label `action.external_search`) in the dictionary entry-detail tabs panel (ADR-0007), placed after the DeepSeek tab; it uses the same per-language option set and favicon layout as the popup panel.

## User Stories

- As a learner, I want to open a word's definition in a reference dictionary or see images for it, without leaving the popup, so I can deepen my understanding of a word I just looked up.
- As a Japanese learner, I want one-tap access to Jisho/Weblio/JPDB from the popup, matching what I already have in the Classic app.
- As a Chinese learner, I want direct links to 汉典 ZDIC and Baidu Baike for the characters I'm studying.

## Data Source (Classic)

The curated set comes from `zerotohero-nuxt/components/LookUpIn.vue` (the comprehensive per-language list) and `zerotohero-nuxt/components/EntryExternal.vue` (the per-language dictionary/encyclopedia list). Both are read-only references; do not edit Classic.

Sources and their availability (L2 = target language, L1 = native language, `han` = L2 uses Han script):

| Source | Group | Available when | URL template |
|---|---|---|---|
| Bing Images | Images | always | `https://www.bing.com/images/search?q={term}&mkt={l2Market}&setlang={l2}` (`mkt` omitted when the L2 has no Bing market) |
| Google Images | Images | always | `https://www.google.com/search?q={term}&udm=2&hl={l2}&lr=lang_{l2OrZhCN}` |
| Wikipedia | Reference | always | `https://{l2Sub}.m.wikipedia.org/w/index.php?search={term}` |
| Baidu Baike | Reference | `l2.han` | `https://baike.baidu.com/item/{term}` |
| Grammar Wiki (AllSet) | Reference | `l2 === 'zh'` | `https://resources.allsetlearning.com/gramwiki/?search={term}` |
| 萌典 MOEDICT | Reference | `l2.han` | `https://www.moedict.tw/{traditional \| tify(term)}` |
| Etymology | Reference | `l2 === 'en'` | `https://www.etymonline.com/word/{term}` |
| Wiktionary | Dictionaries | always | `https://en.m.wiktionary.org/w/index.php?search={term}#{l2.name}` |
| 汉典 ZDIC | Dictionaries | `l2.han` | `https://www.zdic.net/hans/{term}` |
| Cambridge Dictionary | Dictionaries | `l2 === 'en'` | `https://dictionary.cambridge.org/dictionary/english-chinese-simplified/{term}` |
| Jisho | Dictionaries | `l2 === 'ja'` | `https://jisho.org/search/{term}` |
| Weblio | Dictionaries | `l2 === 'ja'` | `https://ejje.weblio.jp/content/{term}` |
| JPDB | Dictionaries | `l2 === 'ja'` | `https://jpdb.io/search?q={term}` |
| JapanDict | Dictionaries | `l2 === 'ja'` | `https://www.japandict.com/{term}` |
| Tangorin | Dictionaries | `l2 === 'ja'` | `https://tangorin.com/words?search={term}&lang=eng` |
| Naver Ko-Ko | Dictionaries | `l2 === 'ko'` | `https://ko.dict.naver.com/#/search?query={term}` |
| Naver Hanja | Dictionaries | `l2 === 'ko'` | `https://hanja.dict.naver.com/#/search?query={term}&range=all` |
| Naver En-En | Dictionaries | `l2 === 'en'` | `https://english.dict.naver.com/english-dictionary/#/search?query={term}` |
| Naver Ko-En | Dictionaries | `l2 === 'ko' && l1 === 'en'` | `https://korean.dict.naver.com/koendict/dict/#/search?query={term}` |
| Naver En-Ko | Dictionaries | `l2 === 'en' && l1 === 'ko'` | `https://en.dict.naver.com/#/search?query={term}&range=all` |
| Naver Ja/Ko | Dictionaries | `l2 === 'ja' && l1 === 'ko'` | `https://ja.dict.naver.com/#/search?query={term}&range=all` |
| Naver Ko/Zh | Dictionaries | `(l2.han && l1 === 'ko') \|\| (l2 === 'ko' && l1.han)` | `https://zh.dict.naver.com/#/search?query={term}` |
| Naver Es/Ko | Dictionaries | `(l2 === 'es' && l1 === 'ko') \|\| (l2 === 'ko' && l1 === 'es')` | `https://dict.naver.com/eskodict/#/search?query=={term}` |
| Naver De/Ko | Dictionaries | `(l2 === 'de' && l1 === 'ko') \|\| (l2 === 'ko' && l1 === 'de')` | `https://dict.naver.com/dekodict/#/search?query=={term}` |
| Youdao (per-language) | Dictionaries | l1 === 'zh' and l2 ∈ {en, ja, fr, ko} | `http://dict.youdao.com/w/{langSlug}/{term}` |

The Classic app additionally generates a family of Naver `{l2}/KO` and `{l2}/EN` dictionaries for many languages, gated on the L1/L2 pairing. The shared builder reproduces the same logic with the same pairings.

> **Wikipedia uses the L2 edition.** The panel links the **target-language (L2)** Wikipedia, not the native (L1) one. This deliberately deviates from Classic, which links the L1 wiki (`LookUpIn.vue`, `EntryExternal.vue`). `{l2Sub}` is the L2 code resolved through `wikipediaSubdomain()` (the same helper reading-suggestions uses, `packages/shared/src/reading-suggestions/wiki.ts`): base ISO codes map to themselves (`fr`→`fr`), known variants map to their canonical edition (`cmn`→`zh`, `nb`→`no`), and any code without a mapped/known live edition falls back to the raw `{l2}` code.

## Implementation Plan

### Shared builder (platform-agnostic)

A pure function in `packages/shared/src/external-search.ts` that returns the grouped, filtered list given the word + language context. No React/RN imports — follows ADR-0003 (share logic, not views).

```ts
type ExternalSearchGroup = 'images' | 'reference' | 'dictionaries';

interface ExternalSearchLink {
  key: string;          // stable id for React keys
  titleKey: string;     // i18n key resolved with t()
  url: string;          // full URL with the term substituted
  domain: string;       // e.g. "wikipedia.org" — used to build the favicon URL
}

interface ExternalSearchOptions {
  term: string;
  l1Code: string;       // ISO 639-1 native language
  l2Code: string;       // ISO 639-1 target language
  l2Name: string;       // localized target-language name (for Wiktionary fragment)
  l2Han: boolean;       // L2 uses Han script (from language data)
  l1Han: boolean;       // L1 uses Han script
  // Optional: the traditional-form of the term for CJK-enriched sources.
  traditional?: string;
}

function buildExternalSearchLinks(opts: ExternalSearchOptions): ExternalSearchLink[] { ... }

// The Images group's two links, both scoped to the L2 (see below).
function buildImageSearchUrls(term: string, l2Code: string): { bing: string; google: string } { ... }
```

The builder groups links by the three headings and preserves insertion order (images → reference → dictionaries). It filters out inapplicable sources using the same availability predicates as Classic. The title is an i18n key (e.g. `external.wiktionary`) so both apps localize it independently.

### Language-scoped image search (2026-10-05)

A same-spelling word is not the same word across languages — `pies` is pastry in
English, *feet* in Spanish and *dog* in Polish — so the Images links must not
send the bare term and let the engine guess from the visitor's location. Both
engines are scoped through `buildImageSearchUrls(term, l2Code)`:

| Engine | URL | Scoping |
|---|---|---|
| Bing | `https://www.bing.com/images/search?q={term}&mkt={market}&setlang={l2}` | `mkt` from `BING_MARKETS`, `setlang` = L2 |
| Google | `https://www.google.com/search?q={term}&udm=2&hl={l2}&lr=lang_{x}` | `hl` = L2, `lr` = `lang_{l2}` |

Rules the builder follows:

- **`mkt` only for languages Bing publishes a market for.** The rest get
  `setlang` alone. Verified 2026-10-05: Bing accepts and ignores an unknown
  value (`setlang=yue` → `200`) rather than failing, but an invented market is a
  silent no-op, so it is omitted instead.
- **Han languages map to the Chinese market** (`zh-CN` for `lzh`, `nan`, `hak`,
  …); `yue` keeps its own documented `zh-HK` market.
- **Google's `lr` uses `lang_zh-CN` for Han languages.** Google lists no bare
  `lang_zh`, and it files Cantonese under Chinese, so `lang_yue` would be
  ignored.
- **Google uses `udm=2`, not `tbm=isch`.** Verified 2026-10-05: `tbm=isch` now
  answers with a `302` to `udm=2`.

**This biases the result language; it does not filter it.** ADR-0024 measured
that Bing's `mkt` is not a true language filter, and that still holds on
re-measurement: for `pies`, `mkt=en-US` returns pastry pages, `mkt=es-ES`
returns Spanish *feet* pages — but `mkt=pl-PL` mixes Polish and leftover Spanish
results. The parameters fix the failure mode this section exists for (a bare
`pies` returning pastry for a Spanish learner) without making the result set
single-language. See the 2026-10-05 amendments to
[ADR-0024](../adr/0024-use-bing-image-search.md) and
[ADR-0046](../adr/0046-china-blocked-third-party-hosts.md).

**Bing is first, and both engines are always present.** ADR-0046 (2026-10-05
amendment) allows a blocked link only as a secondary option behind a reachable
equivalent: from mainland China the Google link does not open, while the Bing
link does.

**The Chrome extension is the remaining outlier.** It still hardcodes an
unscoped `https://www.google.com/search?tbm=isch&q=<head>` at two call sites in
`apps/chrome-extension/src/components/DictionaryCard.tsx` — Google-only and
unscoped, so from mainland China the action is dead and elsewhere the term is
not biased to the L2. It is now in scope: SPEC-135 EXT-27 replaces both with
`buildImageSearchUrls` (Bing first), and EXT-26 adds the External Search panel
itself.

### Favicons

Each site's own `/favicon.ico`:

```
https://{domain}/favicon.ico
```

Not Google's `s2/favicons` service: that service is blocked in mainland China
(ADR-0046 rule 3), so it rendered blank for exactly the learners the panel is
also for. A site without a root favicon shows no icon, which is what both apps
already do on error — including `www.google.com`'s, which is blank in China
alongside the dead link.

### Web (`apps/web`)

- `apps/web/src/components/dictionary-popup.tsx` — replace the icon-only image button with an **External Search** button (globe + `t('action.external_search')` + chevron). Clicking toggles the panel below, matching the Context Sentence button's expand/collapse. The panel renders the shared list. Web links open in a new tab (`target="_blank" rel="noopener noreferrer"`).
- Remove the old `<a href={googleImagesUrl}>` image button (Google Images is now one item inside the Images group).
- The panel renders only when there is at least one applicable link.
- `apps/web/src/components/dictionary-entry-card.tsx` — the source line's single "Search images" link (which hardcoded an unscoped `google.com/search?tbm=isch&q=…`) becomes one link per engine, labeled with its own title key (`external.bing_images` / `external.google_images`) and built by `buildImageSearchUrls`. The line is `flex-wrap` so the second link wraps on the compact popup card. The L2 is the card's `l2Code` prop, falling back to the routed L2 from the language context (the prop is optional on several call sites).

### Mobile (`apps/mobile`)

- `apps/mobile/components/dictionary/DictionaryPopup.tsx` — same button in place of the icon-only image button. Toggling expands a panel. Links open via `Linking.openURL(url)` (or the existing `WebViewSheet`/in-app browser pattern).
- Remove the old image-button `ImageIcon` path.
- `apps/mobile/components/dictionary/DictionaryEntryCard.tsx` — mirrors the web entry card: two engine links in the source row, and the single `showImageSearch` boolean becomes `imageSearch: { url, titleKey } | null` so the one `WebViewSheet` serves either engine and titles itself accordingly.

### Chrome extension (`apps/chrome-extension`) — implemented (SPEC-135 EXT-26/EXT-27, `a8a3bfa39` / `b37a1910b`)

The extension popup used to be the remaining outlier; it now renders the same panel and scoped image links. `DictionaryCard.tsx` previously had no
External Search panel and built its two image links inline as an unscoped
`https://www.google.com/search?tbm=isch&q=<head>` — Google-only, so from
mainland China the action is a dead link (ADR-0046), and unscoped, so a
same-spelling word can return the wrong language's images.

Required when implemented — detail in SPEC-135 §EXT-26/§EXT-27:

- Render the same External Search panel from the shared option set
  (`packages/shared/src/external-search.ts`, `EXTERNAL_SEARCH_GROUP_TITLES`);
  links open in a new tab (`target="_blank" rel="noopener noreferrer"`).
- Replace both hardcoded links with `buildImageSearchUrls(term, baseCode(l2Code))`
  — Bing first, Google second, both L2-scoped.
- Add the surface-form copy button beside the popup headword.
- New strings use flat, dot-free `chrome.i18n` keys mapped through
  `CSV_LOOKUP` (AGENTS.md "Chrome Extension i18n — Special Rules"); no new
  manifest permission or host match.

### i18n

New keys (all 18 locales): `action.external_search` ("External Search") and `external.google_images` ("Google Images") — the latter re-added after the 2026-10-05 amendment to ADR-0046, having been deleted by that ADR. Group headings reuse `title.external_images` / `title.external_reference` / `title.external_dictionaries` or add new keys. The per-source titles come from existing keys where available (`category.music` etc. are unrelated); otherwise add per-source keys (e.g. `external.wiktionary`) following the CSV workflow in `AGENTS.md`.

## States

- **Collapsed** — only the External Search button shows; the panel is hidden.
- **Expanded** — the panel lists grouped links. A group with no applicable links is omitted entirely. If no links apply at all (unlikely — Bing Images and Wikipedia always apply), the button is hidden.
- **Loading / error** — none; the list is computed synchronously from static templates.
- **Unreachable target** — from mainland China the Google Images link does not open and its favicon is blank; the Bing Images link beside it works. Bing is first for that reason (ADR-0046, 2026-10-05 amendment).
- **Chrome extension (implemented, SPEC-135 EXT-26/EXT-27)** — the panel is rendered and both image links are L2-scoped with Bing first, so the "unreachable target" state has the Bing fallback there too.

## Dependencies

- SPEC-033 (selection actions) / SPEC-084 (mobile selection) — the popup this panel lives in.
- [SPEC-135](135-chrome-extension-web-parity.md) — Chrome extension parity program; the extension panel and scoped image links are EXT-26/EXT-27.
- Classic `LookUpIn.vue` / `EntryExternal.vue` — source of truth for sources.
- No new backend endpoints; the links are static URLs.

## Open Questions

- ~~Favicon proxy: Google's `s2/favicons` service is used; confirm it's reachable and acceptable~~ **Resolved** — favicons come from each site's own `/favicon.ico` (ADR-0046 rule 3), which is reachable from China but absent for sites without a root favicon.
- Moedict/Youdao URLs use an aggressive/legacy URL shape; keep them as Classic does for faithfulness.
- ~~Should the panel pre-fill the L2 language on Wikipedia (like the Wiktionary fragment) rather than always the L1 wiki?~~ **Resolved** — the panel links the L2 Wikipedia (see the note on the Wikipedia row above). This intentionally differs from Classic, which uses the L1 wiki.
