# ROADMAP.md — Project Plan

> **Canonical phase numbering.** All specs and ADRs reference phases defined here.
> See `docs/specs/002-repo-migration.md` for when legacy repos get merged into this monorepo.

## Legend
- ⬜ Not started
- 🔄 In progress
- ✅ Complete

---

## Phase 1: Foundation ✅

- ✅ Monorepo setup (Turborepo + npm workspaces)
- ✅ `@langplayer/shared` package (types + constants)
- ✅ `@langplayer/api-client` package (typed API client)
- ✅ `@langplayer/utils` package (formatting, language, difficulty)
- ✅ `apps/web` scaffold (Next.js App Router, Tailwind, shadcn/ui — since upgraded to Next.js 16.3, ADR-0025)
- ✅ Landing page, Explore page, Login/Register pages
- ✅ Dark mode support (next-themes)
- ✅ Build pipeline verified
- ✅ Documentation (AGENTS.md, README, ROADMAP, docs/specs/, docs/adr/, docs/arch/)
- ⬜ Contextual social link previews, static brand covers and bounded public metadata snapshots — [SPEC-164](docs/specs/164-contextual-social-link-previews.md) (draft).

## Phase 2: Auth + Core Navigation ✅

- ✅ NextAuth.js v5 (beta.31) with a credentials provider that posts to Flask `/auth/login` → Supabase GoTrue (ADR-0023; Directus is no longer in the auth path)
- ✅ Auth middleware (cookie-based session check, protect routes, redirect to login)
- ✅ User registration flow (3-step: form → email verification → auto-login)
- ✅ Required "How did you hear about us?" acquisition survey on registration (web + mobile, SPEC-042)
- ✅ Password reset flow (Supabase GoTrue, proxied through Flask)
- ✅ L1/L2 language selector (onboarding dual-picker + search)
- ✅ Header/navbar with language switcher + swap button
- ✅ URL-based language routing (`/[l1]/[l2]/...`)
- ✅ Dashboard — the language-pair home with 15 configurable, auto-packed widgets, Media > Dashboard entry, logo/home redirects, and Settings > Dashboard visibility switches (SPEC-146). **Web delivered 2026-12-17; mobile parity delivered 2026-12-17** (verified on iPad 10 and compared with web in Brave; the remaining accessibility-matrix checks are listed in the spec).
- ✅ Login, Register, Forgot Password, Language Select pages
- ✅ Onboarding level step and the level prompt on switching to a language with no level, on web and mobile (SPEC-128)

## Phase 3: Explore + Video Player ✅

- ✅ `/explore` page — fetch videos from API, lazy load, level filter
- ✅ Explore + Channels content filters — Category and Locale menus (persisted per L2 on Explore, page-local on Channels), category/locale labels on every video card, localized names for both (SPEC-140)
- ✅ Video cards with thumbnails, difficulty badges, duration, views (grid + list variants)
- ✅ Video player page (`/[l1]/[l2]/watch/[videoId]`)
- ✅ YouTube iframe integration with IFrame API (play/pause/seek/speed)
- ✅ Video control bar (play/pause, prev/next line, rewind, speed 1×/0.75×/0.5×, progress bar)
- ✅ Player queue (recommended/tvShow/search types, prev/next video skip)
- ✅ Up Next sidebar with scrollable queue list, current video highlighted
- ✅ Subtitle display — L2 captions always shown, L1 translation below (DeepSeek LLM)
- ✅ Subtitle improvements — duration prefix stripping, click-to-seek, subtitle-based line nav
- ✅ Live translation via Python /translate_array (10 lines/chunk, progressive)
- ✅ Loading skeletons, error states, empty states
- ✅ Client settings (localStorage) for translation toggle
- ✅ `lib/utils.ts` — `cn()` classname utility

## Phase 2.5: UI Internationalization ✅

> 📋 **Spec**: `docs/specs/005-phase2.5-i18n.md`

- ✅ Wire up `next-intl` with App Router (proxy, provider, request config)
- ✅ Locale pipeline: `translations.csv` (18 locales) → `packages/shared/locales/*.json`, consumed by web, mobile, and the Chrome extension
- ✅ Supported L1 languages (18): en, zh-Hans, zh-Hant, ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, th, tr, vi — ADR-0033 removed 13 locales in 2026-08
- ✅ Replace hardcoded English strings with `t()` in all pages and components (~70 strings across 12 files)
- ✅ Add ~35 missing keys (title, action, msg, placeholder, subtitle categories) through the CSV workflow
- ✅ L1 cookie → locale passthrough via the `next-intl` proxy

## Phase 4: Dictionary ✅

- 🔄 [SPEC-153](docs/specs/153-saved-word-context-sources.md) — Unified context cards and navigable saved source references across web, mobile and extension (implemented locally; release QA pending).
- 🔄 [SPEC-158](docs/specs/158-saved-words-filtering-performance.md) — Exact filtering and lightweight metadata-first index implemented locally; physical QA recorded, remaining performance gates and release pending.
- ⬜ [SPEC-154](docs/specs/154-llm-cost-optimization.md) — Cross-platform LLM cost attribution, cache reuse, in-flight deduplication, demand-driven translation and paid provider evaluation (draft).

- [SPEC-148](docs/specs/148-tabbed-popup-dictionary.md) — Tabbed dictionary popup with context, entry tools and in-place search on web and mobile.

- ✅ Tap-to-lookup (click a word → dictionary popup)
- ✅ Dictionary search page
- ✅ Word saving / vocabulary list (web + mobile, SPEC-034)
- ✅ Tokenization + lemmatization display
- ✅ Pronunciation (TTS) — Web Speech API with per-language quality-ranked voice auto-selection (ARCH-031) + VoicePicker settings
- ✅ TV Shows page — browse shows with search, sort (views/title), locale filter, poster grid
- ✅ Localized video category names on watch page + subs search; TV-show badge linking to the episode list; TV-shows toolbar polish, no-op year sort removed (SPEC-092)
- ✅ Dictionary database rebuild, add classifier for cedict, gender and audio for wiktionary, and add python code to supply inflections via inflectors
- ✅ Shared Radix sidebar primitive (dictionary, reader, EPUB, web-reader) + Radix migration of all web ui primitives (SPEC-030, ADR-0020)
- ✅ Corpus tab in the web dictionary (Sketch Engine collocations, examples, related words, and Chinese learner mistakes) (SPEC-047)
- ✅ External search panel — dictionary popup and entry tabs (SPEC-094)
- ✅ Glyph rendering — `lang` attributes and per-script font stacks (SPEC-080, SPEC-088)
- ✅ Phonetic transcription rendering — readings are typeset with a vendored IPA face (LP Phonetic, a renamed Andika subset) so combining marks (`ɔ̃`, `œ̃`), tone letters and `ꜜ` position correctly on web, extension and mobile (SPEC-131, ADR-0059)
- ✅ Ruby pronunciation-guide languages — canonical list settled (SPEC-136: Japanese hiragana furigana per kanji, Chinese/Cantonese per-character pinyin/jyutping, word-level romanization for Korean/Thai/Arabic/Persian/Cyrillic-Greek-Armenian-Georgian and now Hindi; Latin-script + Burmese suppressed); Hindi ruby shipped online (`romanize_hi`, ISO 15919-style) and offline (`romanize.ts`); saved-word readings obey the language gate on web/mobile/extension through one shared `rubyReading()` helper
- ✅ Literary Chinese (`lzh`) — CEDICT definitions, HSK levels, modern-Chinese translation (SPEC-103)
- ✅ Rare-Han codepoints via on-demand font subsets + chip fallback (SPEC-104)
- ✅ Subs-search result rows and the entry card's textbook example render tokenized L2 text — Chinese script preference (simp/trad) and phonetics now apply; result rows are display-only (no dictionary popup, no saved-word highlight, no interlinear gloss), textbook examples stay tappable (SPEC-114)
- ✅ Popup dictionary shows the clicked word's own entry as well as its lemma's — `liasse` (noun: a wad/bundle) no longer resolves to only `lier` (verb); lemma cards stay first, the surface form's exact entries are appended (SPEC-125)
- ✅ Popup dictionary looks up **every** lemma analysis, not just the first — French `fréquente` (lemmas `fréquent`, `fréquenter`) now shows the `fréquenter` (verb) card too; lemma order is the tokenizer's, the surface form stays last, and only the primary analysis runs the rich fuzzy/LLM chain (SPEC-132)
- ✅ Chrome extension web-parity catch-up — 36 gaps closed across the dictionary popup, transcript, page reader/translation, saved words, settings, Pro/auth and rendering: every lemma/surface lookup, SPEC-125/132 parity, streaming-chat-style multi-turn AI (relay non-incremental), external search + scoped images, selection tooltip, phrase cards, rare-Han subsets, tokenized-text display controls, SettingsV2 account sync, karaoke visual, durable saved-word queue, resilient Pro state (SPEC-135; EXT-24 Examples-from-Videos and EXT-33 examples entitlement deferred by product decision)

## Phase 5: Content Features

- ✅ TV Shows page
- ✅ Live TV page
- ✅ Reader and Notes
- ✅ Music and entertainment content in Explore (with an "exclude music" toggle — there is no separate music page)
- ✅ Level system
- ✅ Documentation / Help
- ✅ Ebook reader — bookshelf, EPUB, paginated reader, notes reader, web reader, PDF (web + iOS mobile; Android PDF reads without a TOC) and image reader (vision OCR) (SPEC-085, SPEC-087, SPEC-089, SPEC-090)
- 🚧 Speech and continuous reading (SPEC-150) — shared sentence playback; 90-language enhanced voice local pilot, four empty catalog matches use system speech; ten-page auto-read cap; production rollout pending.
- ✅ Interactive textbook — `book > unit > lesson > task` with interactive blanks and per-activity widgets (SPEC-095). Unit 6 is complete at 28 tasks: lesson 六C's *Focus on Form* spread (➎ usage notes, ➏ dialogue analysis by tagging, ➐ the role-play that opens two AI Chat conversations) landed 2026-11-29 with three new stimulus kinds and the `chat` blank (ADR-0056)
- ✅ Task data sync and student recordings — server-side answers/attempts (cross-device) and in-app audio capture for speaking tasks (SPEC-111), on a reusable private user file store (SPEC-113, ADR-0053). Shipped: backend sync (`task_response`/`task_attempt`, `GET /tasks/state`), both clients' adoption/outbox, web `MediaRecorder` capture, mobile `expo-audio` capture, and dev builds 45 (Android) / 46 (iOS) with the microphone permission verified in the artifacts. Open: a real-device pass (take sizes and native lock/background finalization; screen-off recording is not required) and per-take retention for Pro
- 🔄 Grammar browser — Study → Grammar for Chinese: an HSK 2025 (1,144 items) / HSK 2010 (1,016 rows) syllabus switch, level + keyword + field-scoped + category + lecture filters, a three-level category tree, and a detail view with tokenized examples, LLM translations, the lecture, the dictionary tabs, and per-point study progress with a row checkbox and a Mark complete button (SPEC-117, SPEC-118, SPEC-119, SPEC-120). Code is complete on web, mobile (the browser, the detail route and the matched-2010 links — SPEC-119 § Mobile port) and Flask. Open: `npm run build:check -w apps/web`, the mobile typecheck, and a live pass on both clients with the Flask server running.
- 🔄 Word List — Study → Word List: the syllabus' vocabulary one level at a time as the saved-words card grid, with an HSK 2025 / HSK 2010 (or CEFR) scale switch, level pills, keyword + advanced search, and a list/categories fold by part of speech. No completion checkboxes — browsing only (SPEC-126). Code is complete on web, mobile and Flask. Open: a live pass and `npm run build:check -w apps/web`.
- 🔄 Level Test — Study → Level Test: a 24-item adaptive vocabulary test that places a learner on the 1–7 scale (CEFR / HSK / JLPT labels) with a 90% interval and per-band detail, answered as 4-option definition choices with LLM-generated confounds, and applied with one tap. No new table — results are device-local, only the accepted level syncs (SPEC-127)
- 🔄 Learning Path — Study → Learning Path: the seven-stop route map showing only the hour activities and milestone (no cards), an HSK 2025 / HSK 2010 switch for Chinese with the year in the labels, and a pulsing "you are here" marker from `progress[l2].level`. Hours come from the FSI-derived model (88 weeks × 35 h to C1, one-significant-digit ranges); exam names/URLs live in the shared code table, so the page works offline and the names are i18n'd (the DB `exams` table stays for Classic). Code complete on web and mobile (SPEC-129). Open: a live visual pass
- ✅ Focus on Form chips — one chip per HSK 2025 grammar point at the foot of a task (A ➍, B ➎, D ➊, D ➋), with the syllabus title, LLM translation, the first example (task-specific sentences when authored) and its translation; the chip opens the SPEC-119 detail view in a dialog, on web and mobile, with SPEC-120 progress (SPEC-121)
- ✅ Lesson Can-Do section — the last task of every lesson (A ➍, B ➏, C ➐, D ➐, E ➍) closes with the workbook's CAN-DO statement: the completion line naming the lesson, then the statement tokenized in a card with its L1 translation underneath, on web and mobile, after the Focus on Form section and before the task controls (SPEC-123)
- 🔄 Corrective feedback — a report of overall feedback, each ungrammatical span with its rule and a matched HSK 2025 grammar point, and a savable list of misused headwords (SPEC-122). Available in the notes reader and, on web + mobile, in composition tasks (`freeWrite`/`noteCards`) and role-play AI Chat tasks (whole transcript as context, only the student's turns marked). On-demand two-stage LLM analysis (analyse → local retrieval → adjudicate), SPEC-121 chips, saved-words dictionary cards. Open: a gold-set precision check, persisted reports, Pro gating, a lean mobile catalog endpoint
- 🔄 AI Chat — role-play a real-world conversation with a conversational AI in the L2: situation (with auto-fill), both roles, AI-opened scene, narrated physical action, absorbed student actions, tokenized segments with the standard action menu, 200-face avatar casting, server-synced history. Code is complete on web, mobile and Flask (SPEC-115, ADR-0055; Pro-only). Migration applied 2026-11-29. Open: run the live Pro-account probe/device QA.

## Phase 6: User Features

- ✅ Watch history
- ✅ Video likes + playlist management (SPEC-040)
- ✅ Go Pro / Subscription management
- ✅ Pro upgrade surfaces — one unified Pro banner (block explanation → standard benefits sentence → `[ Upgrade → ]` → sale → log-in prompt) behind the shared `pro` token, reused by every Pro upsell on web, mobile and the Chrome extension (SPEC-134)
- ✅ Delete account (SPEC-041)

## Phase 7: Mobile Integration ✅ (pivoted)

> 🗄️ **Repo merge**: `language-player-3` → `apps/mobile-go-legacy/` (see docs/specs/002)
> 🔄 **Pivot**: ADR-0010 — fresh port from Next.js → React Native at `apps/mobile/` (formerly `apps/mobile-v2/`)

### GO App (Legacy) — preserved at `apps/mobile-go-legacy/`

- ✅ **Step 1: Expo SDK upgrade (51 → 57)** — two-hop strategy
  - ✅ Hop 1: 51 → 54 (Legacy Architecture bridge)
  - ✅ Hop 2: 54 → 57 (modernization leap)
- ✅ **Step 2: Wire shared packages** — refactor to use `@langplayer/shared`, `@langplayer/utils`, and `@langplayer/api-client`
- ✅ **Step 3: Merge** — merge React Native app into monorepo with full Git history at `apps/mobile-go-legacy/`

### Fresh Port (Active) — `apps/mobile/`

- ✅ **Scaffold** — new Expo SDK 57 app, NativeWind, shared packages, i18n pipeline
- ✅ **Porting** — porting all Next.js pages/components to React Native (see AGENTS.md Mobile Porting Rules)
- ✅ **Interaction primitives** — `@rn-primitives` (Dialog, Select, Switch, Tabs, Portal) with NativeWind + design tokens; the web half became Radix (SPEC-016, SPEC-030, ADR-0014, ADR-0020)
- 🔄 **Feature parity** — every Next.js screen is ported (50 screens across the 4 tabs); remaining work is validating behaviour against Classic (SPEC-049)

## Phase 8: Sunset Classic

**Classic lifecycle policy (2026-12-28):** Maintenance only; no new features
or improvements. Consider only critical bug fixes. Record Classic feedback
privately under SPEC-156 without planning enhancement work. New development
targets the current Language Player.


> 🗄️ **Repo merge**: `zerotohero-nuxt` → `apps/classic/` for archival (see docs/specs/002)

- ⬜ Full feature parity audit (web + mobile vs Classic)
- ✅ Redirect strategy from classic URLs (`languageplayer.io/en/zh/...` → new URLs) — `classic-route-redirect.ts` wired into `proxy.ts`, verified by `scripts/check-redirects.mjs` (SPEC-071)
- ⬜ Data migration verification
- ⬜ Merge Nuxt code into monorepo for historical reference
- ⬜ Archive `zerotohero-nuxt` GitHub repo (read-only)
- ⬜ Shut down Classic deployment

## Phase 9: Backend Consolidation

> 🗄️ **Repo merge**: `zerotohero-python` → `apps/api/` (see docs/specs/002)

- ⬜ Merge Python backend into monorepo with full Git history
- ⬜ Wire `apps/api/` into Turborepo pipeline (`npx turbo dev` starts backend too)
- ⬜ Directus decommission — content and user data already read/write Supabase; the remaining Directus-era paths and tables need retiring
- ⬜ CI/CD pipeline (GitHub Actions)
- ⬜ Testing infrastructure (unit + E2E)
- ⬜ Monitoring + error tracking

## Phase 10: Admin Console
- V3 activation and retention cohorts — [SPEC-163](docs/specs/163-admin-activation-and-retention.md), implemented locally pending migration and rollout.

- ✅ Admin console app (`apps/admin`) — separate Next.js 16 app, admin-or-affiliate
  NextAuth login, proxy route guard (SPEC-060, ADR-0032, SPEC-102)
- ✅ User search — email, name, phone, auth/legacy IDs, payment and
  subscription information
- ✅ User detail — subscriptions, learning progress, saved words, watch
  history, likes, playlists, notes, phrases, bookshelf, SRS, settings,
  acquisition source
- ✅ Subscription management — grant, change, and remove via gated Flask
  admin endpoints
- ✅ Admin privilege management — grant/remove admin via the GoTrue admin API
  (self-demotion blocked)
- ✅ Video ingestion API — add a video, a list, a whole channel or a whole
  playlist; resolve channel handles; talk / TV-show assignment; unavailable
  sweep; discovery from search terms (SPEC-096, SPEC-098)
- ✅ Legacy crawler removed — the Directus/MySQL crawl path and its storage
  layer are deleted; the import API replaces them
- ✅ Content management (videos / shows / talks / channels by L2) in the admin
  console — Users/Content nav shell, videos manager (search, edit, create,
  delete, bulk assign), importer with cursor paging, discovery review,
  shows & talks CRUD with member videos, channels browser, unavailable sweep
  (SPEC-099)
- ✅ Analytics — daily chart toggling between New Signups and estimated
  Revenue for the last 7/30 days, this month, this year, and all time.
  Signups exclude imported Directus accounts; Revenue reuses the Transactions
  inclusion rules and pricing (ledger amount, else list-price estimate)
  (SPEC-100, SPEC-101)
- ✅ Transactions — subscription sales with purchaser/plan/date filters,
  search, sortable date/price columns, pagination, and CSV export. Each row
  shows the exact amount collected from the `payment_events` ledger (coupon
  discounts included); rows with no ledger payment fall back to the current
  USD price list and are labelled as estimates (SPEC-101, SPEC-102)
- 🔄 Affiliates and coupon codes — SPEC-102 v1 implemented: admin affiliate
  management, opt-in attribution, lifetime Stripe coupons, payment ledger,
  commissions, statements, and manual PayPal payouts. Invitation emails,
  Classic, automated payouts, and the Stripe refund webhook are deferred
- 🔄 Coupon-driven sales — SPEC-112 implemented: a featured coupon served by
  `GET /coupons/featured` drives the landing banner, pricing table, go-pro page
  and upgrade prompts; admin has the expiry time zone and LLM title
  translations; `sale_windows` and the client window are sunset; no sales in
  the mobile apps. Ops: apply the migration and set `BF50` as featured
- ✅ Account actions — permanent user deletion from the admin user page
  (guards: self, other admins, active auto-renew, affiliate history;
  type-the-email confirmation). SPEC-060 § Danger zone
- ⬜ Payment log viewer and a password-reset action

## Known Issues

- **Email-verification "Having trouble?" link is Classic-only** — the Next.js
  register page has no contact mailto, so web users have no path into the
  support pipe (Classic has it at `zerotohero-nuxt/pages/verify-email.vue`).
  Add the same pre-composed mailto, now to `support@zerotohero.ca`. Tracked
  from SPEC-110 Phase C.
- **Arabic lemmatization (offline arabic-stem)**** — logged 2026-08-08. The server
  side was resolved 2026-08-09 via CAMeL Tools MLE (`calima-msa-r13`): the
  Qalsadi bugs (`كتبتها→تب`, `أعني→أعنة`, `تقرأ→أقرأ`) are fixed and
  pronunciation comes from CAMeL diacritization. Offline `arabic-stem` still
  mangles pronouns/conjunctions (`أنا→اني`, `هنا→هني`, `وكيف→وكف`) and resolves
  inflected words to roots (`صديقي→صدق`). See SPEC-055 TC-11.

## Resolved

- **Thai (server)** — 2026-08-08: PyThaiNLP `newmm` segmentation +
  `thaiphon` Paiboon+ pronunciation (`thai_g2p.py`); offline mobile gets the
  same readings from the re-downloaded dictionary. No PyICU needed for Thai.
  See SPEC-055 TC-12.

---

## Currently Working On

- **[Web and mobile redesign (SPEC-160)](docs/specs/160-web-redesign-and-mobile-parity.md#localized-tablet-comparison)** — Compared the web redesign (`10c3967ff`) and native adaptation (`ddba47648` plus fixes) side by side on 2026-12-29. Checked Simplified Chinese and Arabic on iPad 10 in both themes. Aligned the header, Dashboard, Explore and Settings and fixed RTL paging and language changes. The [December 30 motion audit](docs/specs/160-web-redesign-and-mobile-parity.md#motion-follow-up--2026-12-30) fixed dictionary and dialog transitions, sidebar dismissal and reader Reduce Motion handling. Verified iPad word taps in English and Arabic, both themes, and simulated reduced motion. The [light-mode audit](docs/specs/160-web-redesign-and-mobile-parity.md#light-mode-control-audit--2026-12-30) checked Brave and iPad 10, strengthened picker and control contrast and aligned all five Workbench destinations. Native phones, Android, rotation, split view, wider RTL and accessibility coverage, reader and Watch motion, frame timing and theme latency remain open.

- **Search/filter field consistency (SPEC-149):** implemented and verified locally 2026-12-23; shared in-field icons across web/native and representative Brave/iPad checks complete. Deployment not requested.

- **Cross-platform promotion (SPEC-133):** shipped 2026-12-08 — `/get-apps`
  with per-platform anchors, the web/extension/mobile About rows, review-page
  footers, the extension's save-card banner with synced per-account dismissals,
  Explore and watch-page cards, and `web_app` / `chrome_web_store` acquisition
  survey values. Open: the `?src=` read side, A3/A4's dismissible cards, the
  frequency caps they need, and the A3 QR image.
- **Phase 10 — Admin Console:** affiliates/coupons rollout (SPEC-102 v1
  shipped; invitation emails, automated payouts, and the Stripe refund
  webhook deferred), then the payment log viewer and a password-reset action
  (permanent user deletion shipped 2026-11-03).
- **Mobile release maintenance:** iOS is at 3.7.3 / build 28 (TestFlight) with
  b25 submitted to the App Store; Android's last upload was 3.5.0 / b21
  (Internal testing) while Production still runs b2 — Android Production needs
  a catch-up release (`docs/versioning/build-ledger.md`). Rare-Han device
  verification is outstanding (SPEC-104).
- **Docs:** the 2026-10-18 documentation audit is complete (links, statuses,
  index, ARCH/ADR/AGENTS/ROADMAP, release runbooks). The free-tier word-example
  copy now matches the enforced limit in all 18 locales.
