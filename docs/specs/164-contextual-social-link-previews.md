# SPEC-164 — Contextual social link previews, without request-time image generation

## Metadata

- **Status:** Owner-approved for local implementation (2026-12-31); release not authorized.
- **Created:** 2026-12-31
- **Roadmap:** Cross-cutting public web metadata and invocation budgets (Phase 1 foundation)
- **Related:** [SPEC-046 — brand design](046-brand-design-primary-color.md), [SPEC-108 — web function invocation budget](108-web-function-invocation-budget.md), [SPEC-144 — Netlify Edge invocation budget](144-netlify-edge-invocation-budget.md), [SPEC-159 — public homepage](159-public-homepage-launch-video.md), [ARCH-010 — video loading pipeline](../arch/010-video-loading-pipeline.md), [ADR-0046 — same-origin media](../adr/0046-china-blocked-third-party-hosts.md).

## Goal

A shared Language Player link should tell the recipient where it goes and why it is useful. This is the **social link preview** (Open Graph and X/Twitter Card metadata), not the operating system's share dialog. The destination and permissions stay the same, whether the link comes from web, iOS, Android, or the extension.

Improve the title, description, cover, and canonical URL for public routes without increasing the cost or latency of normal navigation. Do not collect, fetch, translate, or render personalized material for an unauthenticated crawler.

## Current evidence

Read the [root layout](../../apps/web/src/app/layout.tsx), [watch metadata](../../apps/web/src/app/%5Bl1%5D/%5Bl2%5D/watch/%5BvideoId%5D/layout.tsx), [existing OG renderer](../../apps/web/src/app/og/route.tsx) and [Netlify proxy matcher](../../apps/web/src/proxy.ts). The root currently uses four English video IDs from `og-videos.json`; every new homepage-style image request can call the Node `/og` handler, fetch up to four YouTube thumbnails and composite them with Sharp. Its CDN cache helps repeats, but cold/variant requests still cost compute. The watch route deliberately avoids live metadata I/O (ARCH-010); its title is generic and it already uses a direct same-origin YouTube thumbnail. Dictionary words use a per-word dynamic `/og` URL. TV detail currently fetches show metadata on a miss. Child layouts that only provide a title or Open Graph image can lose inherited nested metadata or keep the unrelated default canonical URL.

Verified **local HTML** using a crawler user agent on December 31 (no image fetch or production cost measurement):

| URL | Current preview |
| --- | --- |
| `/?landing=1` | Generic Language Player title/description; four English thumbnails from `/og?videos=...`. |
| `/en/es/dictionary/word/abastecer` | Correct word-specific title and description; dynamic dictionary emoji cover. No `og:url` present in the probe. |
| `/en/es/watch/tFoUuFq3vHw` | “Watch Video”, generic description, same-origin thumbnail. No `og:url` present in the probe. |
| `/docs/vocab/learning-path?l1=en` | The HTML page title is specific, but Open Graph and X Card still advertise the homepage (including homepage URL and English thumbnails). |

The four-video montage is not an appropriate default for a multilingual product. Some previews are already route-specific; the task is to make this consistent, not replace working public thumbnails with generic art.

## Visual direction

Owner preference: **the real circular Language Player mark on the left and the exact homepage “Language Player” wordmark on the right, centred together on a plain dark background.** No unrelated video faces, taglines, emoji, promotional overlays or random art on the default. This is the shared homepage, Apps and About brand cover, not a universal fallback. No localized subtitle in the brand graphic; localized meaning belongs in the metadata. Use the same actual `Logo` component lockup as the [public header](../../apps/web/src/components/layout/public-header.tsx) and [logo](../../apps/web/src/components/ui/logo.tsx): `/img/logo.png`, vendored Inter Bold (700), nominal 28px mark, 8px gap, 16px wordmark scaled proportionally; confirm measured typography, kerning, optical centering and dark foreground against the rendered header before production export. No substituted Arial wordmark.

![Centered homepage cover — proposed 1200 x 630 PNG](assets/spec-164-default-cover.png)

Editable [default SVG source](assets/spec-164-default-cover.svg) uses the actual local mark and the vendored Inter Bold glyph outlines. The glyph viewport includes full ascenders and descenders, with the visible wordmark vertically centred against the mark; never clip the bottoms of letters such as g or y. This PNG is a review asset, not yet served by the app.

[Base Lucide template gallery — earlier concept reference](assets/spec-164/cover-gallery.png). The complete cards below supersede media and Help/Support imagery in this earlier gallery.

Each individual source below is a self-contained **editable layered SVG** (1200 × 630), with Inkscape layer names and the real brand lockup. All illustration icons use the installed `lucide-react` exports, including the exact primary [navigation icon](../../apps/web/src/components/layout/nav-icons.tsx) wherever one exists. [Source generator](assets/spec-164/generate-mockups.cjs) and [icon manifest](assets/spec-164/cover-list.json) preserve the icon provenance and make the concept set reproducible. Drafting uses structured vector markup; Inkscape 1.4.4 renders the review exports. Production exports are generated offline; deployment requires separate approval. The previous six-card board is superseded for cover artwork; compact/plain card layout still depends on the receiving app. No localized labels are baked into feature artwork: each recipient sees localized title/description separately.

### Complete social preview mockups

Review the full cards, including domain, title, description, illustrated and image-free modes. These are examples of English UI copy, not a promise of exact app layout or final translations.

- [Brand and Media — rendered cards](assets/spec-164/full-cards-media.png) · [editable Inkscape SVG sheet](assets/spec-164/full-cards-media.svg)
- [Reading and Study — rendered cards](assets/spec-164/full-cards-reading-study.png) · [editable Inkscape SVG sheet](assets/spec-164/full-cards-reading-study.svg)
- [Study, Help and ordinary links — rendered cards](assets/spec-164/full-cards-help-utility.png) · [editable Inkscape SVG sheet](assets/spec-164/full-cards-help-utility.svg)

### Real catalogue galleries for Media

Owner revision: **same exact logo position and size as every other illustrated feature cover** (top-left x=70, y=52, scale 1.7 of the header lockup). The cover should suggest a large browsable catalogue rather than imply that a handful of items are prescribed recommendations. Keep the grid centred with generous, even gutters, rounded corners, and independent tiles; do not pack thumbnails edge-to-edge.

| Public Media landing | Static gallery (per target L2) | Editable Spanish example | Fallback |
| --- | --- | --- | --- |
| Explore | 4 columns × 3 rows (12 landscape video thumbnails); ~230 × 129 px each, 40 px horizontal and ~28 px vertical gaps | [Explore](assets/spec-164/explore-es-example.svg) | [Lucide + assigned flag](assets/spec-164/examples/explore-es.svg) |
| Live TV | 4 columns × 2 rows (8 channel logos), centred inside neutral, contrast-aware tiles; contain marks without distortion | [Live TV](assets/spec-164/live-tv-es-example.svg) | [Lucide + assigned flag](assets/spec-164/examples/live-tv-es.svg) |
| TV Shows | 4 columns × 3 rows (12 catalogue show covers); use actual app artwork or its existing public thumbnail fallback. Contain portrait art if needed, never stretch | [TV Shows](assets/spec-164/tv-shows-es-example.svg) | [Lucide + assigned flag](assets/spec-164/examples/tv-shows-es.svg) |
| Channels | 4 columns × 2 rows (8 public YouTube channel avatars), shown as uncluttered circular identities with breathing room | [Channels](assets/spec-164/channels-es-example.svg) | [Lucide + assigned flag](assets/spec-164/examples/channels-es.svg) |

The Spanish examples use the existing public discovery, TV-show and YouTube-channel catalogues and the app's live-TV logo directory, with [public sample provenance](assets/spec-164/media-gallery-samples.json). The present selection is an illustrative visual concept, not final curation or a promise of stream availability. Choose representative, diverse, currently eligible items; avoid near duplicates (including seasons when possible), low-quality placeholder images, music/children-only mixes and unrelated languages. Generate one finite static image per public feature and supported target L2, independent of interface language, person, search term, or share count. If there are not enough good images, retain last-known-good complete gallery or use the feature's icon fallback; do not insert unrelated pictures or invent logos. No flag on actual thumbnail, channel-logo, avatar or poster galleries. Use only authorized public catalogue artwork in the final exports. [Example generator](assets/spec-164/generate-media-examples.py).

### Assigned language flags on icon-only covers

On illustrated, target-language-specific **icon-only** covers, add the same assigned language flag used by the homepage and language switcher (top right; balanced with the existing brand header). Derive it exclusively from shared [`flagEmoji`](../../packages/shared/src/language-data.ts) and its existing mapping, including explicit regional overrides; do not infer flags from a country or use a new mapping. If the existing entry is a globe fallback, sign-language gesture, or otherwise has no assigned flag, keep the cover flag-free. Do not add a flag to generic/homepage assets, Help/Support (no image), private routes (no image), or media/photo galleries. Offline flag variants stay bounded by supported L2s and use a deterministic export with a verified color glyph/authorized flag asset; no emoji rendering dependency at request time. Examples: [Spanish dictionary](assets/spec-164/examples/dictionary-es.svg), [Spanish Learning Path](assets/spec-164/examples/learning-path-es.svg), [Chinese grammar](assets/spec-164/examples/grammar-zh.svg). The source templates remain flag-free.

### Owner-requested cover inventory

The following is an explicit, finite menu-cover allowlist, reconciled with [shared navigation](../../packages/shared/src/nav.ts) and the web profile menu. **Unauthenticated public feature landing pages only.** Existing sign-in, Pro, visibility and guest navigation rules take priority: any destination that requires sign-in or contains account-specific resources is plain even if an illustration exists for its public guide. Do not create new routes or relax auth solely for previews. Before enabling any cover, verify the actual public landing route and locale availability. All dynamic public media entries may use public actual artwork instead of these generic feature illustrations.

| Menu item | Editable artwork | Route eligibility |
| --- | --- | --- |
| Homepage, Apps, About | [Brand lockup](assets/spec-164-default-cover.svg) | Public homepage, `/get-apps`, safe public About deep link; reuse identical brand PNG. |
| Explore | [4 × 3 gallery](assets/spec-164/explore-es-example.svg) / [Compass](assets/spec-164/explore.svg) | Public Explore: static curated video gallery per study language; mapped-flag Lucide fallback. |
| Live TV | [4 × 2 logos](assets/spec-164/live-tv-es-example.svg) / [Tv](assets/spec-164/live-tv.svg) | Public feature landing only; static per-language channel-logo gallery. |
| TV Shows | [4 × 3 covers](assets/spec-164/tv-shows-es-example.svg) / [Clapperboard](assets/spec-164/tv-shows.svg) | Public feature landing only; static per-language show gallery. |
| Channels | [4 × 2 avatars](assets/spec-164/channels-es-example.svg) / [Youtube](assets/spec-164/channels.svg) | Public feature landing only; static per-language avatar gallery. |
| Notes Reader | [FileText](assets/spec-164/notes-reader.svg) | Public Notes Reader landing only; never note IDs, text or user state. |
| Web Reader | [Globe](assets/spec-164/web-reader.svg) | Public Web Reader landing only; never external URL, fetched article or query text. |
| Ebook Reader | [BookOpen](assets/spec-164/ebook-reader.svg) | Public Ebook Reader landing only; never bookshelf state, uploaded book titles or covers. |
| Image Reader | [ImageIcon](assets/spec-164/image-reader.svg) | Public Image Reader landing only; never uploaded image or library selection. |
| Dictionary | [BookMarked](assets/spec-164/dictionary.svg) | Public feature landing only; use safe real public artwork for eligible detail routes. |
| Grammar | [Languages](assets/spec-164/grammar.svg) | Public Chinese Grammar where supported; not personal data. |
| Word List | [BookText](assets/spec-164/word-list.svg) | Public supported Word List only; no personal vocabulary. |
| Level Test | [Gauge](assets/spec-164/level-test.svg) | Public supported Level Test landing only; no test or results from a person. |
| Learning Path | [Route](assets/spec-164/learning-path.svg) | Public Learning Path; no level/progress data. Public Learning Path help article can reuse this feature cover. |
| Tasks | [ClipboardCheck](assets/spec-164/tasks.svg) | Public supported textbook Tasks landing only; no private assignment or progress. |
| Review (public guide only) | [RotateCcw](assets/spec-164/review-guide.svg) | Public help/feature guide only; actual Review route is enforced sign-in, thus plain. |
| AI Chat (public guide only) | [MessageCircle](assets/spec-164/ai-chat-guide.svg) | Public help/feature guide only; actual AI Chat is Pro-gated, conversations and new-chat routes plain. |
| Language Player Help / Support | None | Compact text-only, by owner request. No generic documentation/reader artwork; selected public feature guides may still use their distinct feature cover. Privacy Policy plain. |
| Dashboard, Local Media, Study Time, Settings, Watch History, Playlists, Liked Videos, My Channels, Profile, Saved Words | None | Plain: no illustrated preview for utility/account or potentially private content. |
| Contact (unless routed to Support), Privacy Policy, Terms, ordinary help articles, unknown pages | None | Plain for utility/unknown, compact text-first for ordinary help. |

### Cover system

- Standard export: 1200 × 630 PNG, editable vector source. Optimise opaque PNGs (a JPEG may be smaller for photographs). Suggested cap 250 KB for generated feature cards, default target under 75 KB; the draft default is approximately 36 KB. Use PNG/JPEG URLs, not SVG in Open Graph tags, for broad crawler compatibility.
- Shared static family, explicitly opted in by the owner-approved inventory above; use the primary UI Lucide icon and related Lucide supporting icons; high-contrast visual icons using the real brand. No feature text baked into these finite images except the English brand wordmark; title, language and description are localized text beside/below the image.
- Use content artwork instead of a template when appropriate: the original public video thumbnail; an existing approved, public landscape TV/channel image if it fits. Never stretch a narrow poster, fetch untrusted artwork in a request-time metadata renderer, or promise an image is available when it is not. Compose optional curated poster cards offline; otherwise use an explicitly approved family cover or no image. Avoid a collage on the default.
- Keep meaningful marks within the central safe area; test 1.91:1, square and small mobile crops. No dense caption bodies or microscopic type in the image. Use the original logo and the product's purple/dark semantic palette. The board's illustrated generic templates can evolve during implementation.

### Preview policy: images are opt-in

Use three explicit modes in the shared resolver: **illustrated** (public, useful content; approved artwork), **compact** (safe title and description, no image), and **plain** (no explicit social-card tags, retaining normal browser/SEO metadata). Default unknown, utility and private routes to plain; opt in deliberately to compact or illustrated. The brand-only cover is for the public homepage, Apps and About only, not a fallback on unrelated URLs. An approved illustrated public feature can use its own finite cover when public art is absent; otherwise degrade to compact, never to the homepage graphic.

No shared URL can guarantee a raw link across receiving platforms: Meta documents that its crawler guesses metadata and images when OG tags are absent, and Slack allows the sender/API to disable unfurls on a message, not a website to universally opt out. Compact mode should omit all image tags and use a summary rather than a large-image card where supported; plain mode should explicitly clear inherited Open Graph and X Card objects and suppress other share-image hints, while preserving ordinary titles, canonical URLs, accessibility, favicons, and existing indexing policy. Do not use transparent placeholder images, block crawlers, or manipulate URLs to force suppression. Some clients may still display a favicon, title, inferred image, or older cached preview; the receiving app/sender controls the final rendering.

## Route and privacy matrix

The metadata is a public description of the destination, *not* a snapshot of somebody's session, personal reading material or account.

| Route / category | Title | Description | Image |
| --- | --- | --- | --- |
| Public landing `/?landing=1`, get-apps, About | Language Player; or “Get Language Player” | Plain product/platform benefit (localized when URL provides a valid locale; stable default otherwise) | Illustrated: identical centered brand cover. |
| `/[l1]/[l2]/explore`, channels, search, live TV, TV shows list | “Explore Spanish videos”, “Spanish live TV”, etc. | One useful action and the study language; never echo arbitrary search text | Illustrated per finite four-gallery policy on Explore, Live TV, TV Shows and Channels; Search/other pages compact unless explicitly approved. |
| `/[l1]/[l2]/watch/[videoId]` | Exact public catalogue title when available; otherwise “Watch a Spanish video” | Interactive subtitle / word-lookup benefit; short verified public excerpt only when available | Existing same-origin public YouTube thumbnail URL constructed from a valid ID. Approved video cover on verified public art miss; unknown visibility: plain. No photo synthesis. |
| `.../channel/[channelId]`, `.../tv-shows/[id]` | Real public title on snapshot hit; otherwise “Spanish videos / TV show” (not internal ID) | Browse videos or episodes | Approved public artwork or opted-in TV/video cover; unknown visibility: plain. |
| `.../dictionary/word/[word]` | “abastecer · Spanish dictionary” | Look up meanings, examples, pronunciation; do not promise a particular definition exists | Static dictionary cover. No per-word image. |
| `.../dictionary/entry/[dictionaryId]/[entryId]` | Public headword if verified from an allowlisted local public entry catalogue; otherwise “Spanish dictionary entry” | Definitions / examples / pronunciation where supported | Same dictionary cover; never expose arbitrary internal entry IDs as display titles. |
| `/docs`, `/docs/[...slug]?l1=<supported>` | Actual localized help title, or Help centre | Short localized article summary derived from the existing public doc catalog during build (strip UI/icon markers and Markdown, never machine translate on request) | Compact text-only for docs index, public Support and ordinary articles; explicitly selected public feature guides may reuse the appropriate distinct feature cover. No documentation graphic. |
| Public study features (learning path, grammar, word list) | Feature name + study language | Short explanation of the public feature, no personalized level or study statistics | Illustrated only for approved public features, e.g. Learning Path; otherwise compact. |
| Contact (outside Support), Privacy Policy, Terms, utility, unknown routes | Ordinary safe page title | Ordinary safe page description where applicable | Plain by default: no explicit preview or image. |
| Public reading feature landings | “Read with Language Player” | Read and look up words in the app | Select corresponding Notes, Web, Ebook or Image Reader cover; private resource URLs always plain. |
| Auth-required / potentially private routes (actual Review and AI Chat, saved words, saved-source, playlists, profile, settings, history, liked videos, my channels, dashboard, study time, private notes/reader data, EPUB/PDF/image library/content, local media) | Generic feature or sign-in title; preserve existing authorization redirects and `noindex` | Generic capability or sign-in prompt, no resource title, book cover, reading text, query text, private media ID, user name, saved context, history or counts | Plain: no graphic or explicit social metadata. Never render or fetch private content for a crawler. |

Classify by route AND resource visibility. A route that can show both public and private material is private by default until a public catalogue record establishes eligibility. Explicit links to public videos use the existing public-thumbnail allowlisted relay (ADR-0046); do not use a user-supplied third-party image URL. Unknown IDs must return safe, truthful fallback metadata without network lookup. A user uploading a book or opening a web-reader article does not authorize its cover or content to be used in a public preview.

## Page-title and description audit (required)

Before implementation, inventory **every user-facing web page/route family**, including public, authenticated, utility, error and help routes, and dynamic detail variants. Reconcile the route tree, navigation/menu and help catalogue; explicitly classify each route in the preview matrix or its implementation inventory. Review the rendered browser title and safe initial crawler title/description separately, even when the route has plain preview mode. Provide short, accurate, human-readable titles that tell the recipient where the link goes (e.g. `Settings · Language Player`, `Learning Path · Spanish`, `Privacy Policy · Language Player`); avoid generic app-only titles, raw IDs, duplicated branding, awkward title casing, unnecessary jargon, and stale or misleading copy. Prefer the actual visible feature name and a useful one-sentence description; do not include marketing copy for utility pages. Put the distinguishing information first; use the existing localized UI labels and public titles, with supported locale fallbacks, no per-request translation. Do not truncate the browser title indiscriminately to meet a social-card character budget. Preserve normal SEO and authorization; personalized browser details must never leak into initial unauthenticated metadata or cache. For dynamic public routes, use verified catalogue content when available; otherwise a short, safe feature/language title. For private and unknown resources, generic safe titles are sufficient; no personal context.

Keep an audit checklist with route/family, current and proposed browser title, share title/description and mode, locale source and privacy decision. Cover compact and plain routes, not only pages receiving artwork. Verify representative localized crawler HTML and actual browser titles for all route families, including known/unknown public IDs and signed-out private routes, and record exclusions or unresolved gaps before declaring completion.

## Implementation decisions (2026-12-31)

- Owner approved the reviewed complete cards and implementation on the main branch. No release is authorized.
- Default root metadata is image-free; only an explicitly classified route may introduce a cover. A route inventory tracks every page and the current/target initial title.
- Reader, Ebook, Image Reader and Web Reader URLs can carry private resource identifiers or external content in query parameters. To preserve existing static page caching (SPEC-108) without inspecting those parameters at request time, these mixed-resource app routes remain plain; their public help guides receive the corresponding illustrated artwork. Do not create a dynamic metadata route, introduce a crawler bypass, or weaken the privacy policy solely to distinguish landing and query variants.
- Public catalogue visibility must come from curated local public input, not arbitrary IDs. Unverified media details remain plain. Static feature images may use assigned flags; only complete validated media galleries replace them. The approved Spanish examples seed the initial public catalogue; other languages without a curated complete gallery use icon fallbacks.
- Actual Netlify invocation/cost measurements are a release gate and cannot be inferred from local tests. The isolated production build and deploy require separate consent under AGENTS.md.

## Proposed architecture (low compute)

### 1. One pure, bounded metadata resolver

Create a single shared web resolver, e.g. `lib/share-metadata.ts`, with route classification and typed `ShareDescriptor` inputs. Build the metadata object according to the explicit preview mode, including `title`, `description`, `alternates.canonical`; for illustrated/compact use independent `openGraph` (`title, description, url, type, siteName, locale, images[{url,width,height,alt}]`) and `twitter` (`card: summary_large_image` only for illustrated, `summary` for compact, plus title/description and images only when illustrated). For plain, clear inherited `openGraph` and `twitter` (e.g. null where supported) and verify no file-based metadata convention or root layout reintroduces social tags. For compact, emit no `og:image`, `twitter:image` or inherited image fields. Set real dimensions for third-party thumbnails (existing 480 × 360 JPEG); do not claim 1200 × 630 unless that is actually the exported image. Use absolute HTTP(S) origin URLs from validated deployment configuration (production `https://languageplayer.io`, local/preview origins intentional), never arbitrary request Host/query values. Preserve existing document/browser titles and client updates as needed; explicitly control share tags independently. Next merges top-level metadata but replaces nested objects, so omissions in child routes must not silently inherit stale homepage tags.

Use validated supported URL locale codes and a small build-time localized string registry using existing shared locale catalogs; localize public summaries with authored keys and prefer the source's proper public title instead of translating it at request time. The landing page does not need a new language routing change for this spec. For docs, explicit validated `l1` in the URL selects the localized doc summary; otherwise use a stable default preview, not a private cookie. Retain relevant URL locale/pair/ID semantics in canonical metadata, remove analytics and transient UI parameters, and do not add arbitrary title/description/image query parameters. Safely decode once, normalize whitespace/control characters, limit inputs and preview strings by grapheme (suggest title 65–80, description 120–160); handle malformed route params and unknown IDs without errors. Use framework metadata escaping; never insert raw HTML.

**No request-time `fetch`, LLM, Directus, database lookup, image download, Sharp or browser call in metadata generation.** Read imported bounded JSON and pure URL data only. Preserve the existing watch navigation latency guarantee in ARCH-010. Watch title is still updated in the browser when data loads, but that is not a substitute for the initial crawler metadata.

### 2. Finite public catalogue snapshot, not a per-share job

Extend the existing `scripts/generate-og-cache.mjs` concept: a small precomputed public metadata manifest containing only trusted and authorized public fields (validated IDs, title, optional short description, public image reference, language, visibility). Seed from committed landing/demo/recommendation catalogues and existing approved public show/channel exports. Do not put existing account-specific or authenticated browsing data in the manifest. Suggested initial bound: at most 5,000 public video and 1,000 show/channel records or 2 MiB compressed artifact, whichever is reached first; choose the most useful public items first from existing catalogue data, not a personally identifiable share log. Verify practical size and build latency before raising the limit.

Refresh as part of an already-authorized periodic catalogue generation/publish step or a deliberate maintenance command, with capped fetches, timeouts, and last-good retention on failure. **Add a persistent source-image cache for the offline gallery generator:** index trusted public thumbnails, TV logos, show covers and avatars by canonical source identity (including size/variant and validators), retain normalized source bytes and a content hash across runs/builds, deduplicate identical images, and use ETag/Last-Modified revalidation only at a bounded refresh interval where supported. Reuse cached bytes when unchanged, and skip rebuilding unchanged gallery hashes. Keep cache and manifest in approved persistent build storage (verify retention across deploys; no ephemeral-only assumption); bound storage, age, item size, retries and refresh concurrency. On invalid/404/removed records, preserve only eligible last-good public assets or fall back to the corresponding cover; never retry on a crawler request. Publish gallery bundles and manifest atomically, keep older versioned images during transition, and retain one small static image per feature × L2; never include signed or per-user URLs. Normal deploys consume checked-in or generated artifacts without requiring network access. No all-language-pair or per-dictionary-word image explosion; the target locale does not multiply the record count. On cache miss use a meaningful route and language fallback immediately, not live retrieval. If arbitrary public media titles are later required, evaluate a separate budgeted public metadata refresh pipeline; do not move the lookup into `generateMetadata`.

### 3. Static image assets, generated once

Store exported assets in the **already excluded static path namespace**, e.g. `apps/web/public/img/share/v1/default.<content-hash>.png` and finite feature variants. Save SVG templates and generation script alongside other versioned design assets. Hash outputs or increment explicit versions when design changes, and configure immutable cache headers on versioned paths only. Generate with existing local SVG→Sharp tooling during build or an explicit asset build command, using vendored logo/fonts and no request-time dependencies. Homepage and opted-in card image requests must be served by static CDN, not Next image optimisation, an Edge function or Node handler. Verify static-file matcher tests; `img/` is already excluded in `proxy.ts`.

Use existing same-origin CDN media relay for eligible public YouTube thumbnails; no per-watch PNG composition, no extra thumbnail calls from the server. Preserve mainland-China compatibility (ADR-0046). Do not make the browser load a direct blocked third-party host.

Stop emitting new `/og?emoji=...&title=...`, `/og?head=...&def=...`, and `/og?videos=...` links from metadata. Audit both the exact `/og` pathname and `/og/` matcher behavior (the current negative lookahead contains `og/` but the handler route is `/og`). Old shared previews may retain cached image URLs: preserve compatibility while transitioning, for example with an inexpensive fixed mapping/redirect to an existing static fallback for legacy variants. Keep recognized public artwork where safe. Do not add an unbounded dynamic builder, image generator, image-proxy cache miss, per-link edge worker or bot-specific auth bypass; bound/sanitize legacy requests and never place arbitrary text or private definitions in an image URL.

### 4. Share the same canonical web link across platforms

Reuse the current public destination URL from web/mobile/extension share and copy actions. The native Share sheet passes a link; third-party platforms fetch its HTML. Add no native networking requirement. Only add an explicit user-visible public share URL in the future if genuinely needed; no opaque short links or share database in phase one. Private resources retain authorization and cannot become previewable via a query parameter or crawler user agent.

## Invocation budget and security

| Operation | Expected added request-time cost |
| --- | --- |
| Metadata resolver | Zero additional internal/external HTTP calls; small local lookup on existing page render. No new Edge Function. |
| Static cover / media gallery / flag variant | Static versioned CDN asset; zero runtime synthesis, upstream thumbnail/avatar fetching or Edge proxy execution when exclusions verified. |
| Public video thumbnail | Existing CDN media relay and its existing cache behavior; no additional server render or thumbnail composition. |
| Snapshot refresh / PNG generation | Bounded offline or build-time work, not proportional to shares. |

The original page can still execute existing proxy/auth, Next.js page functions, or locale logic. Do **not** claim all shared URL requests are free or zero-edge overall; specifically target zero *incremental* edge and image-generator invocations. Static assets avoid matcher invocations only when independently verified. Compare usage using SPEC-108/SPEC-144 measurement and report actual counts, not inferred savings from cache headers. Confirm no account-dependent preview, cookies or private data in any cacheable share asset. Never globally cache authenticated HTML, vary private content by crawler user agent, or fetch user-controlled image URLs. Restrict assets to curated public IDs and existing trusted origins; avoid open redirects, SSRF, XML injection, oversized inputs and high-cardinality request variants. No additional third-party content is sent during sharing beyond already authorized public metadata infrastructure.

## Acceptance and rollout

1. **Spec review first.** Approve the homepage lockup, opt-in feature cover families, route privacy allowlist, and snapshot size/refresh policy. Complete the page-title/description audit and preview-mode inventory; build static source images and test them before replacing old routes. No live deploy from this design document.
2. **Metadata unit tests:** homepage and docs canonical URLs, exact public hit/miss, dictionary safe decoding, valid/invalid IDs, unknown routes, all supported L1 fallback, long RTL/CJK words, control characters, tracking params, untrusted private names/content, and mode-appropriate independent OG/X tags (illustrated complete; compact no images; plain no explicit social tags), including root-inheritance regressions. Assert no network fetch in resolver and no arbitrary dynamic OG URL.
3. **Crawler HTML tests:** fetch representative routes with default UA and HTML-limited Facebook/Discord/Twitterbot-style UAs; inspect initial HTML without JavaScript, not only browser document.title. Test actual deployed platform preview once approved; use relevant official inspector or fresh test URL because third-party previews cache independently. Retain Next's default bot behavior; do not broaden bot special cases unless measured compatibility requires it. For illustrated, confirm text and thumbnail match and use public 200 image URL with actual content type/dimensions; compact and plain must not advertise or generate fallback images. Test Privacy Policy, About, Contact, Settings, ordinary docs, Learning Path and unknown routes, and record client heuristic/cached behavior separately from emitted metadata; private routes never leak data through redirects or tags.
4. **Visual QA:** PNG file sizes, 1200 × 630 proportions for templates, square crop, mobile readability, real header lockup/font, inspect full glyph bounds (especially g and y descenders) at full and thumbnail sizes, different platform themes, thumbnail fallback and inaccessible art. Compare against the Inkscape-rendered gallery and validate each individual SVG source.
5. **Cost/latency QA (release gate):** measure baseline and candidate on real Netlify preview/production-equivalent deployment with authorization: count Edge Function hits, serverless/Node function hits, image-transform/proxy requests, outbound source thumbnail/logo/avatar calls, CDN hit/miss and bytes and source-cache hit rate. Test HTML crawls, first and repeated static image requests, different L1s and shares of the same L2, cache-busted old `/og` URLs, and build-time cold/warm refresh. The four gallery routes must return their prebuilt static URL; no per-share edge/Node image generation, no `/_next/image` transformations, no outbound thumbnail/logo/avatar traffic from the metadata path, no Set-Cookie on assets; verify matcher exclusion for actual asset and legacy URL paths, immutable cache headers and CDN-served responses. Repeated image requests should have zero additional function invocations; report any observed incremental invocation or billable compute and resolve it before rollout. Compare actual page render/Netlify logs and original navigation p75 before/after; target zero incremental calls and no material p75 regression (suggest ≤100 ms). Quantify storage, bandwidth, offline refresh budget and projected monthly cost under representative share volume; do not infer runtime savings solely from Cache-Control. Confirm warm refresh reuses unchanged source bytes/artifacts rather than re-fetching every thumbnail or avatar. Do not change authentication, locale routing, production analytics, or Netlify billing rules.
6. Roll out homepage + opt-in feature + compact/plain docs and utility routes first, then public manifest improvements. Validate deployed previews and monitor request patterns (ARCH-029, SPEC-144). Rollback via versioned metadata/cover mapping and previously deployed assets; no migration needed. Keep the legacy /og compatibility path until its real demand is negligible.

## Open questions for owner review

- Owner approved the simple brand-only default and requested uncropped lettering; the review assets now include the full descenders. Owner further specified no universal graphic fallback; use images only for explicitly worthwhile routes, and prefer plain links for privacy, support and utility pages. Distinctive feature covers should not contain baked-in translated text.
- Which public catalogue inputs can be exported without authentication or personal context, and how frequently do they already refresh? Start with committed curated manifests, then grow within the bounded snapshot only if preview usefulness warrants it.
- Confirm how public/unknown video visibility is established. Public thumbnails are useful but user-supplied/unlisted/private destinations must not be automatically exposed by privileged catalogue access.
- Owner supplied the menu-cover inventory above. Confirm eligibility for guest-accessible feature landings and the exact public guide URLs; all unlisted routes remain compact/plain and all auth-required destinations plain. No dynamic per-link cover generation.

## Local implementation and operator workflow

- Pure resolver: `apps/web/src/lib/share-metadata.ts` and per-route server metadata exports; root is plain. The route audit is [here](../audits/2026-12-31-share-preview-routes.md).
- Locally regenerate localized titles, doc summaries and the finite approved public catalogue with `node scripts/share-preview/generate-catalogue.mjs` (no network). Repeat after relevant UI/help translation or public catalogue changes. Only the existing curated Chinese/English demo videos and reviewed Spanish public media examples seed the initial detail snapshot (40 videos, 12 shows and 8 channels). Unknown IDs remain plain.
- `node scripts/share-preview/generate-assets.mjs` exports reviewed SVGs and mapped flags on macOS to content-hashed JPEG files (1200×630, each <=250 KiB). Warm exports recognize unchanged input fingerprints and skip rendering. Committed self-contained SVGs and the static asset bundle are durable across deploys; the normal build does not execute this script.
- `node scripts/share-preview/refresh-galleries.mjs <l2> <reviewed-public-manifest.json> --refresh` is an explicit offline maintenance step, never a build or runtime request hook. It uses a one-at-a-time bounded fetch and persistent content-hash source cache under `tmp/share-preview-source-cache` on the maintenance computer; seven-day TTL, conditional ETag/Last-Modified, 2 MiB source cap, 128 MiB cache cap. Only approved HTTPS image hosts and complete, distinct public catalogue groups are accepted. Reviewed local source bytes can seed it with `--cache-only --seed-dir=<directory>`; cache-only verification does not replace SVGs. A failed refresh preserves the existing reviewed gallery, subject to continued public eligibility; remove obsolete/withdrawn source artwork during curation. After reviewing a new gallery, run the offline export and catalogue generator and commit both durable assets and manifests. Final deployment consumes only the checked-in results.
- Netlify's static versioned path has immutable cache headers; its exact legacy /og rule rewrites to the brand JPEG without exposing a new URL containing old text parameters. Local Next fallback redirects to that fixed static path, ignoring all parameters. The matcher excludes both /og and /og/ as well as static cover paths. Real Netlify routing and invocation billing must still be verified on an authorized deployed preview before rollout.
- Native video sharing already emits the same canonical public language-pair URL on iOS and Android; no additional native request is introduced. Exported local decks and OS-native attachments are not link previews.

## Reference

- [Open Graph protocol](https://ogp.me/) — canonical URL, title, image, description and image alt.
- [Next.js metadata API](https://nextjs.org/docs/app/api-reference/functions/generate-metadata) — nested field behavior and metadata rendering.
- [Next.js HTML-limited bots](https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots) — crawler HTML behavior.
- [Netlify Next.js framework support](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/) — existing adapter uses functions, middleware and caching; measure actual usage.

- [Meta sharing metadata](https://developers.facebook.com/docs/sharing/webmasters/) — crawler may infer a preview if tags are absent.
- [Slack link unfurls](https://docs.slack.dev/messaging/unfurling-links-in-messages/) — suppression is a sender/message-level option, not a universal website directive.
