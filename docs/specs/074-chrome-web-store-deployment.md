# SPEC-074 — Chrome Web Store Deployment

## Metadata
- **Spec ID**: SPEC-074
- **Feature**: Publish the Language Player Chrome extension to the Chrome Web Store
- **Status**: complete — published 2026-08-25; live on the Chrome Web Store
- **Created**: 2026-08-12
- **ROADMAP Phase**: Chrome Extension

> ✅ **Published 2026-08-25.** The extension is approved and live on the Chrome Web Store at
> `https://chromewebstore.google.com/detail/language-player/cbkhenammkocfidciagbbibkleoenbej`
> (item ID `cbkhenammkocfidciagbbibkleoenbej`, manifest version `1.0.110.14`).

> ⏳ **Update submitted 2026-12-09:** manifest `1.0.110.242`, built from
> `c854546da` and tagged `ext-v1.0.110.242`, uploaded and submitted for public
> review through the API (`state=PENDING_REVIEW`, no warnings; the ZIP carries
> `fonts/`). The store keeps serving `1.0.110.145` until Google approves it, so
> "live version" and "submitted version" differ until then. Release history:

| Submitted | Manifest version | Contents | Outcome |
|---|---|---|---|
| 2026-08-13 | `1.0.77` | first release | rejected 2026-08-16 (keyword spam in the listing); listing copy rewritten |
| 2026-08-25 | `1.0.110.14` | first approved release | approved, live |
| 2026-12-09 | `1.0.110.242` | SPEC-135 web-parity catch-up + AI-reply fixes + `/get-apps` link fix | approved — live |
| 2026-12-09 | `1.0.110.269` | transcript scroll fix (SPEC-026 autoscroll decision, gap persistence, window-scoped translation skeleton), errors-only logging in store builds, refreshed description in 18 locales | pending review |

### Store listing follow-up — Detailed description (blocked while under review)

`1.0.110.269` carries the new **Summary** inside the package, and the dashboard
shows it as "Summary from package", so no manual edit is needed for that field.
The **Detailed description** is listing-only (the API cannot write listing text,
ARCH-029 § 6.3) and the dashboard disables every listing field while a submission
is under review — so the refreshed copy in [Description](#description) must be
pasted into **Store listing → Description** and resubmitted after Google
approves `1.0.110.269`. Until then the store serves the pre-refresh description
(758 characters) with the new Summary.

## Overview

Publish `apps/chrome-extension/` (Language Player — interactive dual subtitles for language learning on streaming sites) to the Chrome Web Store. This spec captures the exact store requirements, listing copy, packaging steps, and the upload flow so the extension can be published and then updated repeatably.

## Extension Snapshot (2026-08-12)

| Item | Value |
|---|---|
| Name | Language Player |
| Manifest | MV3, version `1.0.77` |
| Locales | 18 (`_locales/`) |
| Streaming sites | Netflix, YouTube, Prime Video, Disney+, Hulu, Max |
| Target languages | 110 (CONTENT_L2S) |
| Backend | `https://pythonvps.zerotohero.ca` |
| Privacy policy | `https://language-player.netlify.app/en/en/docs/privacy-policy` |

## Store Listing Requirements (Chrome Web Store)

### Graphic assets

| Asset | Size | Required | Status |
|---|---|---|---|
| Extension icon (in ZIP) | 128×128 PNG (artwork 96×96 + 16px transparent padding) | ✅ | ✅ `icons/icon128.png` (RGBA) |
| Screenshots | 1280×800 or 640×400, full bleed, no padding | ✅ ≥1 (max 5) | ❌ **TODO** |
| Small promo tile | 440×280 PNG/JPEG | ✅ | ❌ **TODO** |
| Marquee promo tile | 1400×560 PNG/JPEG | optional | ❌ optional |
| Promo video | YouTube URL | recommended | ❌ optional |

### Text fields

| Field | Limit | Copy |
|---|---|---|
| Name | 75 chars | Language Player |
| Summary | 132 chars | Interactive dual subtitles, instant dictionary lookups and AI explanations while you watch videos or read web pages. (116 chars) |
| Detailed description | 16,000 chars | See [Description](#description) below |
| Category | — | Education |
| Language | — | English (en) |
| Homepage URL | — | `https://languageplayer.io` |
| Support URL | — | `https://language-player.netlify.app/en/en/docs` (or contact) |

### Description (draft)

```
Language Player turns the subtitles of the shows you already watch into an
interactive language lesson.

Click any word in the transcript to see its meaning, save it to your
vocabulary list, and get an AI explanation of how it's used in context.

Works on popular streaming sites — just open a video with subtitles and the
transcript panel appears. Turn on page reading to get the same lookups on
ordinary web pages.

Features:
• Interactive, time-synced transcript panel for the video you're watching
• Click any word for an instant dictionary definition
• Save words to your Language Player account and review them later
• AI explanations of words in context (Pro)
• Page reading: clickable words and full-page translation on web pages
• 110 learning languages and 18 interface languages
• Works with your free or Pro Language Player account

Learn a language with the shows you already love.
```

The same text is the source for the manifest description (`extensionDescription`
in `_locales/en/messages.json` + the `MANUAL` block of
`scripts/generate-locales.js`, which supplies the other 17 locales) — keep the
Summary and the manifest string in sync, both ≤132 characters, both brand-free.

### Rejection fix (2026-08-16)

Google rejected the 2026-08-13 submission for **keyword spam**: the Summary and
Detailed description named six third-party streaming brands (Netflix, YouTube,
Prime Video, Disney+, Hulu, Max), which Google treats as excessive/irrelevant
keywords in metadata. Removed all brand names from:

- Manifest `extensionDescription` in all 18 locales (`_locales/*/messages.json`).
- The Store listing Summary and Detailed description above (use the generic
  "streaming sites" wording going forward).

Do **not** restore the brand list to any store metadata (Summary, Description,
screenshots, promo images). The extension still supports the same sites — the
support is evidenced by the manifest host permissions, not by listing copy.
The in-app `popupInstructions` string (which names Prime Video, YouTube, and
Netflix) is user-facing UI, not store metadata, and was left unchanged.

### Permissions & justification (from manifest)

| Permission | Why |
|---|---|
| `host_permissions: http://*/*, https://*/*` | Intercept subtitle files and inject the transcript panel on the six supported streaming sites |
| `webRequest` | Capture subtitle network requests on streaming sites |
| `storage` | Persist language preferences and session (`chrome.storage`) |
| `scripting` | Inject the content script and Netflix MAIN-world hook |
| `sidePanel` | Open/close the native transcript/dictionary side panel (user gesture only — button, Alt+T, Ctrl+Shift+Y) |
| `tabs` | Find the active tab and message its content script (panel state, language change); track open/close to keep the panel in sync |

## Data collection (Privacy tab — must certify)

The extension:
1. **Authenticates users** via the Flask API (email/password → Supabase JWT stored in `chrome.storage.local`).
2. **Sends subtitle text** to the backend for tokenization/dictionary/translation (and to AI providers when the user uses those features).
3. **Reads the current video page's subtitles only** — does not collect browsing history or other pages.
4. **Stores locally**: language prefs, settings, session (chrome.storage.local/sync).

Privacy policy updated 2026-08-12 (`packages/docs/content/privacy-policy.md`) with a **Browser extension data** section covering the above. Regenerated in all 18 locales.

Privacy practices form answers:
- Does this comply with the Single Purpose policy? → Yes
- Uses privacy policy? → Yes → `https://language-player.netlify.app/en/en/docs/privacy-policy`
- Data usage: **User authentication** (email/password), **User-provided content** (subtitle text), **Website content** (reads current page subtitles). Not sold, not for ads, not for personalization/analytics beyond the product.

## Packaging

```bash
# Build the STORE variant (must be run after any src/ change — auto-bumps the
# 4th version component: MAJOR.MINOR.PATCH.BUILD, per SPEC-076).
# --store is REQUIRED for anything uploaded: it builds minified with
# errors-only logging (LOG_LEVEL=1). A build without the flag is the verbose,
# unminified dev build and must not be submitted — store users would get the
# [SYNC]/[PUSH]/[CUE] console trail.
node apps/chrome-extension/build.mjs --store

# Create upload ZIP (manifest.json must be at ZIP root)
VERSION=$(node -p "require('./apps/chrome-extension/manifest.json').version")
rm -rf /tmp/lp-ext-pkg && mkdir -p /tmp/lp-ext-pkg
cp -R apps/chrome-extension/{manifest.json,src,dist,_locales,icons,fonts} /tmp/lp-ext-pkg/
cd /tmp/lp-ext-pkg && rm -rf src/content.js   # legacy dead file
zip -r -X /tmp/language-player-extension-v$VERSION.zip . -x "*.DS_Store"
```

**ZIP contents**: `manifest.json`, `src/`, `dist/` (content.js, content.css, netflix-main-world.js, lang-names.json, popup-options.js), `_locales/` (18), `icons/`, `fonts/` (the phonetic WOFF2 plus its OFL licence). `fonts/` was missing from this list until 2026-12-09 — see [ARCH-029 § 6.2](../arch/029-production-deployment-runbook.md).

Built ZIP: `/tmp/language-player-extension-v1.0.77.zip` (373 KB, 2026-08-12).

## Upload Flow

1. Go to `https://chrome.google.com/webstore/devconsole` (Chrome Web Store Developer Dashboard).
2. Register developer account if not already registered ($5 one-time fee, developer@zerotohero.ca account).
3. **Add new item** → upload the ZIP.
4. Fill the Store listing tab (name, summary, description, category=Education, language=en).
5. Upload graphic assets: ≥1 screenshot, 440×280 small promo tile.
6. Fill the Privacy practices tab (certify data usage, privacy policy URL).
7. Set distribution (public by default).
8. Submit for review.

### ✅ Completed 2026-08-13 (user signed in via passkey)

- Sign-in to `https://chrome.google.com/webstore/devconsole` done (longjiang2005@gmail.com).
- Publisher account already existed: **longjiang2005**, Publisher ID `650ad6b1-a9d4-43b6-9ff5-a8ae11ada6ad`, member `龙江 (longjiang2005@gmail.com)` Admin since 2015.
- **Contact email added + verified**: `jon.long@zerotohero.ca` (publicly displayed).
- **Trader declaration**: selected "This is a trader account" + agreed to marketplace rules (the checkbox is required — Next stays disabled until both are set).

### ✅ Publisher settings gate COMPLETED 2026-08-13 (with user)

- Trader declaration = **trader account** + marketplace-rules checkbox (both required).
- Address on file: **Zero to Hero Education, 2955 Atlantic Ave, Unit 602, Coquitlam, BC V3B 0H9, CA** (pre-existing).
- Payments profile selected: **Jiang Long** (Individual, 2955 Atlantic Ave #602, Coquitlam, BC V3B 0H9 — same profile used by Google Play Apps / Chrome Web Store).
- Identity verification flow entered; user uploading ID (Driver's License front/back) + proof-of-address. Earlier upload attempt showed "Couldn't verify identity — make sure your ID document shows your full name as Jiang Long" → likely name-mismatch; re-upload or update payments-profile verified name as needed.

### ✅ Identity verification SUBMITTED 2026-08-13 (user + agent)

- Verification flow completed: selected **Jiang Long** payments profile (Individual, 2955 Atlantic Ave #602, Coquitlam, BC V3B 0H9), user uploaded ID (Driver's License front/back) + proof-of-address + phone, agreed to privacy notice.
- Status: **"Verification in progress — thanks for submitting your information. We'll review it and get back to you in a few days."**
- Trader declaration now SAVED as **trader account** (confirmed checked on Settings page).
- Google gates publishing on verified publisher → wait for approval before "Submit for review".

### ✅ Extension ZIP uploaded + draft created 2026-08-13

- Item ID: **`cbkhenammkocfidciagbbibkleoenbej`**, status **Draft**, name "Language Player".
- Store listing partially filled + saved:
  - Title: Language Player (from manifest) · Summary (from manifest): "Interactive dual subtitles for language learning on Prime Video, YouTube, Netflix, Disney+, Hulu, and Max."
  - **Description** (723/16,000): full copy from this spec ✅
  - **Category: Education** ✅
  - **Homepage URL**: https://languageplayer.io ✅
  - **Support URL**: https://language-player.netlify.app/en/en/docs ✅
  - **Store icon** 128×128 uploaded (apps/chrome-extension/icons/icon128.png) ✅

### ✅ Privacy tab COMPLETED 2026-08-13 (agent, saved)

Filled and saved on the item's Privacy page:
- **Single purpose description**: interactive time-synced transcript + clickable word definitions for language learning on the 6 streaming sites.
- **Permission justifications** (all required, saved 2026-08-19 to match manifest v1.0.110.14): webRequest (subtitle interception), storage (language prefs + session token), scripting (content-script + MAIN-world Netflix injection), sidePanel (opens the interactive transcript/dictionary panel after a user gesture), tabs (finds the active tab and syncs panel state — no browsing-history access), host permission (only the 6 streaming domains; no browsing history). `downloads` was removed from the manifest and its justification deleted after the Purple Potassium rejection (2026-08-19).
- **Remote code**: **No** (all code bundled via esbuild — no eval/external JS).
- **Data usage**: Personally identifiable information (email login), Authentication information (credentials/token), Website content (subtitle text). All 3 certifications checked (no selling, single-purpose only, no creditworthiness).
- **Privacy policy URL**: https://language-player.netlify.app/en/en/docs/privacy-policy

### Remaining (2026-08-13)
- [ ] **WAIT for identity verification approval** (Google review, "a few days"). Check Settings → Profile or payment profile for status.
- [ ] **Screenshots** (≥1, max 5; 1280×800 or 640×400, JPEG or 24-bit PNG no-alpha) — **THE ONLY remaining blocker**; "Why can't I submit?" says "At least one screenshot or video is required." None exist; capture the extension UI in action (transcript panel on a streaming show, dictionary popup on word click, popup UI).
- [ ] **Small promo tile 440×280** (JPEG/PNG no-alpha) — recommended.
- [ ] **Submit for review** (button enabled once screenshots added; verification approval also gates publishing).

> ✅ **Submitted + approved 2026-08-25.** The extension was approved by Google and is now live on the Chrome Web Store (item ID `cbkhenammkocfidciagbbibkleoenbej`, manifest version `1.0.110.14`). The historical checklist above is retained as a record of what was pending at the time.

## Update Process (future versions)

1. Edit `apps/chrome-extension/src/` → run `node apps/chrome-extension/build.mjs` (auto-bumps the 4th build component in `manifest.json`, per SPEC-076).
2. Rebuild the ZIP (see [Packaging](#packaging)).
3. Upload + submit via the browserless API (see ARCH-029 § 6.3):
   `node scripts/upload.mjs chrome status` → `node scripts/upload.mjs chrome <zip> --publish`.
   Fallback: Developer Dashboard → the item → **Package** → upload new ZIP → submit.
4. Note: `content.css`, `popup.html`, `popup.css`, `_locales/`, `icons/` are NOT bundled — they're loaded directly, so changes to those only need a new ZIP + resubmit (no build step).
5. The API cannot edit listing text (Summary / Detailed description), screenshots, or promo assets — update those in the dashboard when they change.

## Open Questions
- [ ] Do we want a promo video (YouTube) for the listing?
- [ ] Marquee tile (1400×560) — only needed if seeking featured placement.
- [ ] Which email registers the developer account (jon.long@zerotohero.ca?) and is the $5 fee accepted?
