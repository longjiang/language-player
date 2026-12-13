# SPEC-140: Explore & Channels Content Filters (Category + Locale)

## Metadata

- **Spec ID**: SPEC-140
- **Feature**: Category and locale filters on the Explore/Media feed and the
  Channels directory (web + mobile), plus localized category/locale labels on
  every video card
- **Status**: ✅ Complete (2026-12-11)
- **Created**: 2026-12-11
- **ROADMAP Phase**: Phase 3 — Explore + Video Player (channels: Phase 5 —
  Content Features)
- **See also**:
  - [SPEC-004 — Explore + Video Player](004-phase3-explore-video.md) — the
    filter bar this extends, and the persisted per-L2 filter preference
  - [SPEC-072 — Channels Directory](072-channels-directory-and-subscriptions.md)
    — the directory this adds filters to
  - [SPEC-043 — Recommendation Pipeline Performance](043-recommendation-performance.md)
    — the `category_mode` contract and the feed/page cache keys
  - [ARCH-011 — Settings Architecture](../arch/011-settings-architecture.md)
    — `l2[code].content.explore`, where the new filters are stored
  - [SPEC-092 — Media metadata localization](092-media-metadata-localization-tv-show-badge.md)
    — the locale/category labels reused on cards
  - [ARCH-037 — Video content schema](../arch/037-video-content-schema.md) —
    `youtube_videos.category` / `.locale` / `.channel_id`

## Overview

The Media/Explore feed could already be narrowed by proficiency level and by
one coarse "music & entertainment" switch, but not by *what* a video is about
(YouTube category) or *which variety* of the language it is in (locale). The
Channels directory could not be narrowed at all.

This spec adds two filters — **Category** and **Locale** — behind a "Filters"
toggle next to the existing exclude-music switch, available on both the
Explore/Media page and the Channels page, and shows each video card's category
and locale next to its view count as plain text.

The two filters change the recommendation request itself (not just the rendered
list), so the recommendation pipeline gained real category/locale predicates.
Before this spec `/recommend-videos` only knew the coarse `category_mode`
(`mixed` / `discovery` / `music`), and its `preferred_categories` parameter was
accepted and ignored.

## Decisions (2026-12-11)

| # | Decision | Why |
|---|---|---|
| 1 | A channel's category and locale are its **dominant** values (the most common over its stored videos; ties broken by the lowest category id / alphabetically lowest locale). | Channel cards show one identity. A channel that posts mostly education with a few vlogs belongs under Education. |
| 2 | Channel facets are **derived in `GET /channels`** from `youtube_videos`, cached per language for 5 minutes. No schema change, no backfill. | `youtube_channels` has no category or locale column, and channels are a small, read-only directory (≈400–3,100 rows per language). A denormalized column set would need a migration plus an importer maintenance path that can silently go stale. |
| 3 | The category filter is **authoritative**: while a category is selected the exclude-music switch is disabled in the UI and clients do **not** send `category_mode`. | Otherwise "Music" + "Exclude music & entertainment" yields a guaranteed-empty feed the user has to debug by hand. |
| 4 | Filtering is **strict**. A filter combination with no matches shows the existing "No videos found" empty state; the server never relaxes a filter to fill the page. | A filter is a promise. Returning off-filter videos makes the UI lie, and an honest empty state tells the user to widen the filter. |
| 5 | The filters **persist per L2** in `settings_v2` → `l2[code].content.explore` (`category`, `locale`), like the level pill and exclude-music. The "Filters" panel open state is ephemeral. | Matches the 2026-12-11 decision in SPEC-004 that made the filter bar survive navigation/reload and follow the account across web + mobile. |
| 6 | The Explore header subtitle line ("Find videos matched to your level …") is **removed** on web and mobile. | It restated what the filter bar already does; the page reads better as title → filters → feed. |

## Behaviour

### Explore / Media page (web + mobile)

- The page header is the title only: `msg.explore_media_for`. The subtitle line
  (`msg.find_videos_matched`, and on web also the captions / Live TV hints) is
  gone.
- The filter area keeps the existing mutually-exclusive level pill group
  (All / level / Kids) and the "Exclude music & entertainment" switch.
- A **Filters** toggle sits next to the exclude-music switch (same row on
  desktop; wrapped on narrow screens). Turning it on reveals a panel directly
  below with two menus:
  - **Category** — `All categories` by default, then the categories present in
    this language's catalog, resolved to localized names through
    `youTubeCategoryLabel` (`category.music`, `category.education`, …).
  - **Locale** — `All locales` by default, then the distinct
    `youtube_videos.locale` values present in this language's catalog, resolved
    to localized names through `Intl.DisplayNames` when available
    (`es-419` → "Latin American Spanish", `zh-Hant` → "Traditional Chinese").
- While a category other than "All categories" is selected the exclude-music
  switch is disabled (dimmed) and does not affect the request. Clearing the
  category restores whatever the toggle was set to.
- Changing either filter refetches page 1 of the feed. The web cache key that
  restores the previous page on navigation includes both filters.
- On mobile, changing the level, Kids, exclusion switch, category or locale
  replaces the old cards with the grid spinner through page one and cover checks.
  Only the latest request can show results or a retryable error. Pagination
  and pull-to-refresh keep the current cards visible.
- With no matches the existing empty state is shown.

### Video cards (all surfaces, web + mobile)

- Grid cards show the duration only on the thumbnail. Below the video title,
  a round channel avatar sits beside two lines of text. The first shows channel
  name · views and the second shows category · locale. Omit missing values and
  their separators. Cards share one channel directory lookup per language.
- Values are resolved at render time from `video.category` and `video.locale`,
  so the label follows the current UI language (L1) without a refetch.
- Empty/unknown values render nothing (no placeholder dash):
  - an unknown category id falls back to `label.category_n`;
  - a video with no locale shows no locale label.
- The compact `list` layout shows the same labels, truncated to one line.

### Channels page (web + mobile)

- The same Filters toggle and the same two menus sit above the channel list.
- A title field fills the row to the left of Filters. Match partial titles as
  the user types, ignoring case and surrounding whitespace. Combine the query
  with both menus and clear it when the learning language changes.
- Menu options come from the **channels' dominant** category/locale, not from
  the video catalog, so a language whose channels are all `es-419` does not
  offer a filter that matches no channel.
- Filtering is client-side: `GET /channels` already returns the whole directory
  for a language, and each row now carries its dominant `category`/`locale`.
- These two selections are **page-local** (component state, like the TV-shows
  locale filter), not a persisted preference: the channels directory is a
  browse-once surface and a stale filter would silently hide most of it on the
  next visit. They also reset when the language changes.
- Channel cards themselves are unchanged (no labels added).

## API

| Endpoint | Change |
|---|---|
| `GET /recommend-videos` | New optional `categories` (comma-separated category ids) and `locale` (one locale tag). Both are hard AND filters. The page cache key includes them. |
| `GET /videos/facets?l2=<code>` | **New.** `{ "categories": [10, 27, …], "locales": ["es", "es-419", …] }`, most common first. Cached per language for 5 minutes. |
| `GET /channels?l2=<code>` | Each row gains `category` and `locale` (dominant over the channel's stored videos, or `null`). Values are derived from `youtube_videos` and cached per language for 5 minutes. |

Web adds a thin Next.js proxy for the facets endpoint
(`/api/videos/facets`) so the explore page keeps using `/api/...`; the existing
`/api/videos` middleware bypass already covers it. Web `/api/videos/recommend`
forwards `categories` and `locale`.

### Filter semantics

- `categories` is a list of YouTube category ids; comparison is
  `youtube_videos.category = any(…)`.
- `locale` is compared **exactly** against `youtube_videos.locale`. `es` and
  `es-419` are different options: selecting Spanish returns only videos tagged
  `es`, not Latin American Spanish. Videos with a `NULL` locale only appear
  with "All locales".
- Both filters compose with the existing ones (level band, Kids /
  `made_for_kids`, excluded ids, not-interested channels) as AND.
- An explicit `categories` list wins over the coarse `category_mode`: if both
  are sent, the category list is applied and the music/discovery predicate is
  not added (the client does not send both; this keeps a stale client from
  producing an empty feed).
- The category list also scopes the user's preference signal: likes and watch
  history outside the selected categories are ignored when building the
  preference vector, so the HNSW neighborhood starts on-filter. If that scoped
  signal is thinner than `R6_MIN_SIGNAL`, the full signal is used (existing
  fallback) and `_filter_neighbors` still applies the hard filter.
- An empty result is a normal empty page (`200` with `[]`), never a relaxed
  feed.

### Vector path (the hot path)

The filters thread through every stage that can produce a row:

| Stage | Change |
|---|---|
| `_filter_neighbors` | adds `v.category = any(%s)` / `v.locale = %s` |
| `_cold_start_seed` | seed is the most-viewed video **matching the filters**; cache key includes them |
| `_fallback_neighbors` | cache key includes the filters (the seed vector depends on them) |
| `_fill_random_in_band` | random fill respects the filters |
| `_cache_key` | includes sorted categories + locale, so filtered and unfiltered feeds never cross-contaminate |
| `_mode_preference_ids` | optionally scoped to the selected categories |

### Legacy path

`recommend_videos` falls back to `_legacy_recommend_videos` /
`_recommend_videos_core` when the vector path yields nothing. Those pass the
filters to `get_videos_from_l2_except` → `content.search_videos`, which already
supports `categories` and `locale`.

## Channel facets implementation

`GET /channels` keeps one query for the directory rows and adds two grouped
queries (dominant category, dominant locale) per language:

```sql
select distinct on (channel_id) channel_id, category
from (
  select channel_id, category, count(*) as total
  from public.youtube_videos
  where l2 = %s and channel_id is not null and category is not null
  group by channel_id, category
) counted
order by channel_id, total desc, category asc
```

and the locale twin (`total desc, locale asc`). Both results are merged into a
`channel_id → (category, locale)` map cached per language for 5 minutes
(`_CHANNEL_FACETS_CACHE`); a channel with no stored videos keeps `null` for
both and is only visible under "All".

## Settings

`ExploreFilterSettings` (`packages/shared/src/explore-filter.ts`) gains:

| Field | Type | Meaning |
|---|---|---|
| `category` | `number \| null` | Selected category id; `null` = All categories. |
| `locale` | `string \| null` | Selected locale tag; `null` = All locales. |

`normalizeExploreFilter` accepts a positive integer category and a non-empty
locale string, and coerces anything else to `null`. The fields are independent:
saving a category does **not** clear `excludeMusic` (the toggle stays as the
user left it and simply has no effect while a category is selected).

## i18n

| Key | Status |
|---|---|
| `label.filters` | exists — the Filters toggle |
| `label.category` | exists — category menu title / aria |
| `label.locale` | exists — locale menu title |
| `filter.all_locales` | exists — the "All locales" option |
| `filter.all_categories` | **new** — the "All categories" option |

Category and locale *values* need no new keys: category names come from the
existing `category.*` keys and locale names from `Intl.DisplayNames`.

## Implementation

### Shared (`packages/shared`)

| File | Change |
|---|---|
| `src/explore-filter.ts` | `ExploreFilterSettings.category` / `.locale` (+ defaults, normalization), `exploreFeedFilters` (the authoritative-category rule), `isExcludeMusicOverridden`, `hasContentFilters`, and the `ContentFacets` type + `EMPTY_CONTENT_FACETS`. |
| `src/explore-filter.test.ts` | Normalization, the no-cross-field-coercion rule, and every `exploreFeedFilters` combination. |

### Web (`apps/web`)

| File | Change |
|---|---|
| `src/app/api/videos/facets/route.ts` | **New** proxy → Flask `/videos/facets`. Covered by the existing `/api/videos` middleware bypass. |
| `src/lib/video-service.ts` | `getVideoFacets(l2)`; a facets failure logs and returns `EMPTY_CONTENT_FACETS` so the feed still renders. |
| `src/components/video/content-filter-bar.tsx` | **New** "Filters" toggle + Category/Locale panel. Renders as a fragment so the toggle joins the caller's row and the `w-full` panel wraps below it. Uses the shadcn `Select` (same primitive as the TV-shows toolbar). Lists a saved value even when it is no longer in the facets, so it can still be cleared. |
| `src/app/[l1]/[l2]/explore/page.tsx` | Removed the subtitle line; reads/writes `category` + `locale`; disables the exclude-music switch while a category is selected; loads facets; passes both filters to `useVideos`. |
| `src/hooks/use-videos.ts` | `category` / `locale` options, request params (`categories`, `locale`) and cache-key components. |
| `src/components/video/video-card.tsx` | Category and locale labels after the views in both layouts (`·`-separated, plain text, omitted when absent). |
| `src/app/[l1]/[l2]/channels/page.tsx` | The same `ContentFilterBar` above the directory; options derived from the channels' dominant values (count-ordered) and applied client-side. |
| `src/components/video/channel-card.tsx` | `Channel` gains `category` / `locale`. |

### Mobile (`apps/mobile`)

| File | Change |
|---|---|
| `packages/api-client/src/videos.ts` | `getRecommendations` accepts `category` / `locale` and sends `categories` / `locale`. |
| `packages/shared/src/language-data.ts` | `localeDisplayName(tag, uiLocale, t)` — `Intl.DisplayNames`, then the `lang.*` keys (including region/script variants), then the raw tag. Used for the card and menu labels so `es-419` reads "Latin American Spanish" rather than "Spanish". |
| `components/ui/dropdown-picker.tsx` | **New** — the app's native `MenuView` dropdown, extracted from the TV-shows screen (which now imports it) so the filter menus are the same control as every other select in the app. |
| `components/video/ContentFilterBar.tsx` | **New** toggle + panel; renders the two native dropdowns. |
| `app/(tabs)/(media)/index.tsx` | Removed the subtitle line; filters, facets fetch, disabled exclude-music switch, and both filters on the recommendation call. |
| `components/video/VideoCard.tsx` | Category and locale labels in both layouts (`·`-separated plain text, omitted when absent). |
| `app/(tabs)/(media)/channels.tsx` | Same filter panel above the directory; options from the channels' dominant values, filtering client-side, reset on language change. |
| `components/video/ChannelCard.tsx` | `Channel` gains `category` / `locale`. |

### Backend (`zerotohero-python-server`, commit `c22a369`)

`app_recommendations.py`, `routes/video.py`, `utils_content.py` and
`test_video_filters.py` — see § API and § Vector path above.

## Testing

- **Backend unit tests** (`zerotohero-python-server/test_video_filters.py`):
  facets query shapes and ordering, channel dominant facets (including ties and
  channels with no videos), `_normalize_categories` / `_normalize_locale`,
  `_filter_neighbors` predicates, `_cache_key` separation, route parameter
  plumbing, and the strict empty result.
- **Shared unit tests** (`packages/shared/src/explore-filter.test.ts`): new
  field defaults and normalization, and that a category does not alter the
  stored exclude-music value.
- **Type checks**: `npx turbo typecheck` (web), `cd apps/mobile &&
  ./node_modules/.bin/tsc --noEmit`.
- **Manual**: filter by a category and a locale on both apps, confirm the card
  labels, confirm the empty state for an impossible combination, confirm the
  filters survive reload / tab switch, and confirm the Channels filters narrow
  the directory.

## Open Questions

- Should the category/locale menus be multi-select? Single-select is what this
  spec ships; a union ("Music or Entertainment") is a plausible follow-up.
- Should the facet lists be scoped to the current level, so a menu never offers
  a category that has no videos at that level? Today they are catalog-wide.
- Should a base language option (`es`) also match its regional variants
  (`es-419`)? Exact matching is predictable but makes the menu long for
  Spanish/Portuguese/Chinese; grouping needs a product decision.
- Should channel cards show their dominant category/locale as text, now that
  `/channels` carries them?
