# Production Deployment Runbook

## Metadata

- **Arch ID**: ARCH-029
- **Feature**: End-to-end production deployment runbook for every shipped surface of Language Player
- **Type**: runbook / reference
- **Status**: draft
- **Created**: 2026-08-14
- **Last Updated**: 2026-12-30
- **ROADMAP Phase**: Cross-cutting (all phases)
- **Scope**: Classic web (v2), Next.js web (v3), admin console (`apps/admin`), iOS App Store, Google Play, Chrome Web Store, Flask backend
- **See also**:
  - [ARCH-028 — Local Development Runbook](028-local-development-runbook.md)
  - [ARCH-001 — Classic App Architecture](001-classic-app-architecture.md)
  - [ARCH-003 — Python Backend Architecture](003-python-backend-architecture.md)
  - [ARCH-019 — Chrome Extension Architecture](019-chrome-extension-architecture.md)
  - [SPEC-048 — Mobile Release Plan](../specs/048-mobile-release-plan.md)
  - [SPEC-060 — Admin Console: User Management](../specs/060-admin-console-user-management.md)
  - [SPEC-067 — Google Play Release Runbook](../specs/067-google-play-release-runbook.md)
  - [SPEC-074 — Chrome Web Store Deployment](../specs/074-chrome-web-store-deployment.md)
  - [SPEC-076 — Versioning & Build Number Strategy](../specs/076-versioning-strategy.md)
  - [SPEC-071 — Classic Route Redirect Adapter](../specs/071-classic-route-redirect-adapter.md)

---

## Overview

Language Player ships six production surfaces from three codebases plus one
shared monorepo. This runbook is the "how do I push to prod" answer for each
one: the deploy command or click path, the URLs that must respond, and what
to check after deploy.

| Surface | Source | Production URLs / store IDs | Deploy trigger | Detailed guide |
|---|---|---|---|---|
| **Classic web (v2)** | `zerotohero-nuxt` (separate repo, reference-only in monorepo) | `zerotohero-nuxt.netlify.app` · `v2.languageplayer.io` · `beta.languageplayer.io` (domain alias) | Git push to Classic repo's production branch → Netlify | § 1 |
| **Web (v3)** | `apps/web` (monorepo) | `language-player.netlify.app` · `languageplayer.io` | Git push to monorepo production branch → Netlify (`netlify.toml`) | § 2 |
| **Admin console** | `apps/admin` (monorepo) | `language-player-admin.netlify.app` | `cd apps/admin && npx netlify deploy --build --prod` (CLI; site linked) | § 11 |
| **Flask backend** | `zerotohero-python-server` (local checkout of `zerotohero-python`) | `https://pythonvps.zerotohero.ca` | SSH to DreamHost VPS → `git pull` → restart gunicorn | § 3 |
| **iOS app** | `apps/mobile` (Expo/React Native) | App Store Connect app ID `6520385296`, bundle `ca.zerotohero.go` | Build IPA → `scripts/upload.mjs ios` (or Xcode Organizer / Transporter) | § 4 |
| **Android app** | `apps/mobile` (Expo/React Native) | Google Play app ID `4975392680448759197`, package `ca.zerotohero.go` | Build AAB → `scripts/upload.mjs android` (or Play Console) | § 5 |
| **Chrome extension** | `apps/chrome-extension` (monorepo) | Chrome Web Store item ID `cbkhenammkocfidciagbbibkleoenbej` | `node apps/chrome-extension/build.mjs` → zip → Dashboard upload | § 6 |

**Versioning rule (SPEC-076):** web + mobile share one SemVer product version
(`packages/shared/src/version.json`); iOS and Android share one monotonic
build number recorded in `docs/versioning/build-ledger.md`. The Chrome
extension has its own 4-part `MAJOR.MINOR.PATCH.BUILD` version. Never reuse a
store build number.

---

## 1. Netlify — Classic (v2)

### 1.1 Site & domains

- Netlify site default URL: **`zerotohero-nuxt.netlify.app`**
- Custom primary domain: **`v2.languageplayer.io`**
- Domain alias: **`beta.languageplayer.io`** — an alias of the same site, not
  a separate deployment or deploy preview. Deploying the site updates all
  three URLs.
- The site is connected to the **`zerotohero-nuxt`** Git repository (not the
  monorepo). Build settings live in that repo's Netlify config / dashboard
  (Nuxt 2 static or server build; Node version pinned in the site settings).

> **Classic backend URL:** `zerotohero-nuxt/lib/utils/servers.js` defaults to
> the production `https://pythonvps.zerotohero.ca/`. Do **not** set a
> `PYTHON_SERVER` env var on this Netlify site (a localhost value there would
> break production — AGENTS.md). Local development overrides it in the
> gitignored `zerotohero-nuxt/.env` only.

### 1.2 Deploy

1. Commit and push to the production branch of the `zerotohero-nuxt` repo.
2. Netlify builds and deploys automatically.
3. Optional local trigger (if the CLI is linked to the site):

   ```bash
   cd zerotohero-nuxt
   npx netlify deploy --build --prod
   ```

### 1.3 Verify

```bash
curl -sSI https://v2.languageplayer.io/en/zh/explore-media | head -5
curl -sSI https://beta.languageplayer.io/en/zh/explore-media | head -5
curl -sSI https://zerotohero-nuxt.netlify.app/en/zh/explore-media | head -5
```

All three should return `200` (or a valid app redirect) with the **same**
deploy. `v2.languageplayer.io` is what the v3 web app and the legacy iOS
Capacitor wrapper redirect Classic-only routes to (SPEC-071), so confirm it
after every Classic deploy.

---

## 2. Netlify — Web (v3)

### 2.1 Site & domains

- Netlify site default URL: **`language-player.netlify.app`**
- Custom primary domain: **`languageplayer.io`**
- The site is connected to the **monorepo**; build settings come from
  [`netlify.toml`](../../netlify.toml) at the repo root.

### 2.2 Build & redirects (committed in `netlify.toml`)

```toml
[build]
  command = "npm install && npx turbo build --filter=@langplayer/web"
  publish = "apps/web/.next"
  base = "/"

[build.environment]
  NODE_VERSION = "22"

[[plugins]]
  package = "@netlify/plugin-nextjs"
```

Key production behaviors:

- `/api/python/*` → `https://pythonvps.zerotohero.ca/:splat` (200 rewrite)
- `/api/directus/*` → `https://directusvps.zerotohero.ca/zerotohero/:splat`
  (200 rewrite)
- `/api/asset-proxy/img.youtube.com/*` → `https://img.youtube.com/:splat`, and
  the same for `i.ytimg.com` (200 rewrites) — video thumbnails are blocked in
  mainland China (ADR-0046), so they are relayed same-origin. Proxied at the CDN
  rather than served by a function, so they cost no invocation (SPEC-108
  Phase 1). The asset-proxy route handler still serves Wiktionary audio, whose
  `Special:FilePath` redirects off-host.
- `/api/glyph-font/*` is **not** proxied: Netlify's firewall answers the
  `manifest` path with `429` (`copper-block-reason: Global blocklist`) before the
  request reaches Flask, so the Next route handler still serves rare-Han font
  subsets (SPEC-104). The immutable files would proxy fine; splitting the prefix
  is not expressible in a redirect rule.
- `/*` with `lp_legacy` cookie → `https://v2.languageplayer.io/:splat`
  (200 rewrite for the legacy iOS Capacitor wrapper; must stay **after** the
  API rules — the committed file already has this order). The full cookie
  mechanism, edge-function interaction, and caveats are documented in
  [SPEC-071 § 12 — Capacitor wrapper redirect](../specs/071-classic-route-redirect-adapter.md#12-capacitor-wrapper-redirect-cookie-gated-proxy).

### 2.3 Environment variables

Set in Netlify site settings (production):

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://pythonvps.zerotohero.ca` |
| `NEXT_PUBLIC_LOG_LEVEL` | optional; default logging is off in production |

`apps/web/src/lib/api-url.ts` is the single source of truth and falls back to
the production URL in release builds, but set the env var explicitly so the
build never accidentally embeds localhost (SPEC-059).

### 2.4 Deploy

1. Run the release QA checklist (SPEC-059 § 1) and `npm run build:check -w
   apps/web` + `npx turbo typecheck` locally first.
2. Push to the monorepo's production branch. Netlify builds `apps/web` and
   deploys automatically.
3. Optional local trigger (if the CLI is linked to the site):

   ```bash
   npx netlify deploy --build --prod
   ```

### 2.5 Verify

```bash
# Landing + app route on both URLs
curl -sSI https://languageplayer.io/ | head -5
curl -sSI https://language-player.netlify.app/en/zh/explore | head -5

# API proxy must hit the production Flask backend
curl -sS "https://languageplayer.io/api/python/health" -o /dev/null -w "%{http_code}\n"
```

Confirm the HTML/JS bundle references `https://pythonvps.zerotohero.ca` and
contains no `localhost`/`127.0.0.1` API URL. Spot-check login, Explore, one
watch page, and one Classic-only redirect (e.g. `/en/ja/books` →
`https://v2.languageplayer.io/en/ja/books`, SPEC-071).

> **Note:** `curl .../api/python/health` returns whatever the Flask app
> returns for that path (even a 404 proves the proxy reaches it). Check the
> response body for the actual backend host if in doubt.

**Last verified production deploy:** 3.37.2 (2026-12-30 local, tag
`v3.37.2-b81`, commit `82fbd34b3`, Netlify deploy
`6b35b456e2a9d8254c45c75d`, `ready` on `master`). The production build check
and seven workspace typechecks passed. Homepage, Explore, language selection
and login returned 200; the Classic-only books route redirected (307) and
`/api/python/health` matched the direct Flask 404 response. This was a route
smoke check, not authenticated end-to-end QA.

---

### 2.6 What a deploy costs: the metered Functions add-on

Legacy Pro includes **125,000 serverless invocations per site per month**.
Crossing it auto-upgrades the site to **Functions Level 1 — $25/month for 2M
requests and 1,000 runtime hours** — and the level persists into the next cycle
(it does not fall back on its own). Past 2M requests the plan buys add-on packs
at **$19 per 500k requests + 500 runtime hours**. Edge Functions are a separate
meter: 2M invocations included, then $2/million.

This is a property of the rendering model, not a Netlify setting. A route
rendered on demand costs one invocation per request, and — because nine routes
carry a `loading.tsx` — every prefetch of a dynamic route costs one too.
`language-player` crossed the line in September 2026 (403,611 invocations in 11
days); SPEC-108 returned the hot paths to cached static rendering.

Measure it per site (totals only — there is no per-route breakdown):

```bash
curl -s -H "Authorization: Bearer $NF_TOKEN" \
  "https://api.netlify.com/api/v1/sites/796f983a-ac9c-42e4-a066-5605d8b73e5c/usage"
```

Attribute cost from the code instead: a page is cached when it answers
`x-nextjs-cache: HIT` with a `s-maxage`, and uncached when it answers
`cache-control: private, no-cache, no-store` (see SPEC-108 § Verification).

## 3. Flask backend — `pythonvps.zerotohero.ca`

The backend is deployed from the **DreamHost VPS** checkout at
`/home/dh_rqe96h/zerotohero-python` (production mirror of the
`zerotohero-python-server` directory in the monorepo). The user manages the
server process — never start/stop it from the workspace (AGENTS.md).

### 3.1 Deploy

SSH into the VPS, then:

```bash
cd /home/dh_rqe96h/zerotohero-python
git pull
source venv/bin/activate
pip install -r requirements.txt
systemctl --user restart gunicorn
```

Run each command and stop on failure. If `git pull` conflicts with local
changes, inspect before discarding anything — the checkout may contain
server-only config (`.env`) that must be preserved.

> **The server's `.env` must carry `REMOTE_CACHE_KEY`.** Since 2026-12-12 it is
> the only source of the shared host's `X-Cache-Key`; the `~/.lp_cache_key`
> fallback was removed (ARCH-034). Without it, every offload and remote read
> gets a `401` that the code treats as a miss — nothing raises, but the shared
> cache silently goes unused and `prune_cache.py` stops draining the local
> buckets. `.env` is gitignored, so a fresh checkout needs the value copied in.

> **Data artifacts are not in git.** Large generated databases are gitignored,
> so `git pull` does not ship them. The SPEC-124 word bands live in
> `data/word_frequency.db` (generated; its size depends on the completed register ingestion and will grow
> with the full platform catalog): copy it from a development checkout (`scp`/`rsync`) or rebuild it on the host with
> `import_word_frequency.py` (needs Supabase, the spaCy models and Sketch
> Engine quota). `data/word_bands/*.csv` is committed and arrives with the
> pull. The gunicorn restart above is also what clears the per-process band
> cache (`_load_word_bands`) — without it, new bands are not served.
>
> **Keep the checkout clean enough to pull.** Before a deployment, run
> `git status --short` on the host. The recurring offenders are
> `data/word_frequency.db.bak-*` backups from each rollout: they are gitignored
> now (`.gitignore`), but a host pulled before that change still shows them as
> untracked. Delete the superseded ones after the live database is verified —
> keeping the single newest backup — because each is 0.8–2.9 GB.
>
> `passenger_wsgi.py` is a **dead DreamHost/Passenger artifact**: nothing on the
> VPS runs it (there is no `.htaccess`, gunicorn serves the app, and the
> committed `INTERP` path `/home/dh_6gj25p/...` does not exist under
> `dh_rqe96h`). If it shows as modified, `git checkout -- passenger_wsgi.py`
> rather than committing a host-specific interpreter path.
>
> `utils_dictionary.py` showing as modified usually means the host is behind the
> commit that changed it (for example the CJK single-character fix `e457b14`).
> Stash and `git pull --ff-only` instead of discarding, or the fix is lost.

### 3.2 Verify

```bash
systemctl --user status gunicorn      # active (running)
curl -s -o /dev/null -w "%{http_code}\n" https://pythonvps.zerotohero.ca/          # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://pythonvps.zerotohero.ca/dictionary/lookup \
  -H 'Content-Type: application/json' -d '{"text":"eau","l1":"en","l2":"fr"}'       # 200

# The upload path must be multipart (SPEC-113). A raw body containing a NUL byte
# is answered 418 by the gate in front of the API, before Flask runs, and the 418
# carries no CORS header — the browser shows a CORS error for what is really a
# gateway rejection (verified 2026-12-09). A multipart `file` part reaches Flask
# and answers 401 without a token. Anything else means the wire format regressed.
printf '\x89PNG\r\n\x1a\n\x00\x00' > /tmp/lp-part.bin
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  "https://pythonvps.zerotohero.ca/files/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/chunk?index=0&total=1&kind=image&mime=image%2Fjpeg" \
  -F 'file=@/tmp/lp-part.bin;type=application/octet-stream'    # 401, not 413/418/502
```

> The old `/api/python/health` check returns 404 on the host directly (2026-12-04);
> use the root and a dictionary lookup instead.

Then smoke-test the endpoints the web/mobile apps depend on (login, saved
words, dictionary lookup) from the deployed web app — the mobile builds embed
this URL, so a broken backend is immediately visible to every client. For the
image/ebook shelf, import one image in the image reader and confirm it appears
as an online-only card in a second browser profile (SPEC-130); a failed upload
there is the upload-path regression above, not a reader bug.

#### Verify PDF OCR reuse after a rollout (SPEC-089)

Deploy Flask before web. Check `POST /vision/pdf` with a JSON prompt and
no image or credentials. Expect 403. A 404 means the new route is missing.
Never send a real image for this probe. The clients require a versioned reply
before sending speculative work.

1. Use the same signed-in account and identical PDF bytes on both devices.
   Record the app build, web commit and PDF page number shown by the controls.
   Printed page numbers can differ. Leave Re-recognize alone.
2. In the VPS checkout, watch `tail -n 0 -F logs/application.log | grep --line-buffered 'PDF OCR '`.
   Compare the opaque key and page across clients. Log only timestamps, page
   numbers and event counts in reports. Never copy tokens, images or text.
3. Open a page on one device, wait for text, then open the same page on the
   other. A cold page should show one `model call`, one `stored`, then a
   `hit` for that key. A warm page should have zero calls. A hit with
   `lookup=True` avoided image upload. Older apps can upload and still get
   a hit with `lookup=False`. A device-local hit generates no request, so it
   alone cannot prove cross-device reuse. Check nearby pages by key separately.
4. After sync, reopen the book on the other client. Only the selected page
   should appear in the progress row (SPEC-065). Restore the original page.

A server call count measures application requests, not provider invoices or
SDK retries. Locks and attempt markers rely on a shared cache filesystem.
Keep `pdf-locks` outside eviction jobs. Independent hosts with separate disks
cannot rely on this lock. A prompt, model, account or file change creates a
different key. If lookups fail, check the shared cache credentials and status
before enabling more speculative work. Never clear the cache to test reuse.

### 3.3 Rollback

```bash
cd /home/dh_rqe96h/zerotohero-python
git log --oneline -5
git checkout <previous-good-commit>
systemctl --user restart gunicorn
```

Restart with the previous dependency set if a new requirement broke the app
(`pip install -r requirements.txt` again after checkout).

### 3.4 Lemma corrections (SPEC-139)

The correction layer ships **in git** — no generated artifact to copy:

- `zerotohero-python-server/lemma_corrections.py`
- `zerotohero-python-server/data/lemmatization-corrections/es.json` (small, committed)
- `zerotohero-python-server/data/participle-alternatives/es.json` (29,183 entries, committed)
- `data/lemmatization-lists/lemmatization-es.txt` (already on the host)

Deploy with the normal pull + restart — **no `pip install` change** and no
database migration:

```bash
cd /home/dh_rqe96h/zerotohero-python
git pull
systemctl --user restart gunicorn
```

The restart is required even though only data changed: each gunicorn worker
loads the correction JSON and the 67,739-lemma lexicon lazily and caches them
for its lifetime.

**Do not purge caches.** The layer is read-path: the per-text
`spacy-trim-v2` raw entries and the whole-video `lemmatized_subs/spa/*` raw
entries still contain the old lemmas, but `/lemmatize-normalized`,
`/lemmatize-normalized/batch`, and `/lemmatize-video-normalized` normalize on
read and therefore return the corrected lemmas. Do **not** add `spa` to the
`v3/` cache namespace for this change; that is only for rewriting raw output.

Verify on the host:

```bash
curl -s https://pythonvps.zerotohero.ca/lemmatize-normalized \
  -H 'Content-Type: application/json' \
  -d '{"text":"las comisarías que omitirán el pago","l2":"es"}' \
  | python3 -c "
import json,sys
t=[x for x in json.load(sys.stdin)['tokens'] if x['text']=='omitirán'][0]
print([(l['lemma'], l['part_of_speech']) for l in t['lemmas']])"
# [('omitir', 'VERB')]

curl -s https://pythonvps.zerotohero.ca/lemmatize-normalized \
  -H 'Content-Type: application/json' \
  -d '{"text":"Piel disecada de pollo","l2":"es"}' \
  | python3 -c "
import json,sys
t=[x for x in json.load(sys.stdin)['tokens'] if x['text']=='disecada'][0]
print([(l['lemma'], l['part_of_speech']) for l in t['lemmas']])"
# [('disecado', 'ADJ'), ('disecar', 'VERB')]
```

Also confirm a **cached** video is corrected without a rebuild: open a Spanish
video whose subtitle contains `omitirán` (or call
`/lemmatize-video-normalized?video_id=…&lang=es`) and check the returned token
lemmas. If the normalized response still shows `omitier`, the worker did not
restart or the JSON did not arrive.

**Offline table.** The export endpoint now emits the corrected order:
`omitirán → [omitir]`, `estampado → [estampado, estampar]`,
`disecada → [disecado, disecar]`, and `puesto/puesta → [puesto, poner]`.
`LEMMA_TABLE_VERSION` is `4` in the mobile app, but that constant is compiled
into the app: existing v2/v3 installs will not force a re-download until they
pick up the new build. After the update, the older table stays readable while
`isLemmaTableCurrent()` fetches v4, so offline users are not dropped to
Snowball. Server-side correction is immediate; offline
parity for existing installs is gated on the next mobile release (section 4).

Rollback:

```bash
cd /home/dh_rqe96h/zerotohero-python
git checkout <previous-good-commit>
systemctl --user restart gunicorn
```

No cache cleanup is needed on rollback either; the old raw caches were never
modified.

### 3.5 Spanish resolver artifacts (SPEC-141)

The resolver code ships in git; two generated artifacts do **not** and must be
built on the host against its own data:

- `data/spanish-candidates-es.sqlite` (from the Spanish TSV, reviewed
  corrections and participle data) — `scripts/build_spanish_candidates.py`
- `data/spanish-verb-heads.bin` (verb heads from the host's
  `data/dictionaries.db`, bound to the candidate digest and the dictionary
  size/mtime/WAL revision) — `spanish_heads.py`

```bash
cd /home/dh_rqe96h/zerotohero-python
git pull
venv/bin/python scripts/build_spanish_candidates.py --report /tmp/spanish-candidates-index.json
venv/bin/python scripts/build_spanish_candidates.py --verify
venv/bin/python spanish_heads.py
systemctl --user restart gunicorn
```

Run `spanish_heads.py` after the candidate build; it prints the snapshot meta
(`candidates` must equal the candidate index `content_sha256`). The restart is
required even when the artifacts were already present: each worker caches a
missing/failed resolver as "unavailable" for its lifetime (`_resolver()`
lru_cache). Both files are gitignored; no `pip install`, cache purge or
migration is needed. Without them the resolver fails open and returns the
SPEC-139 output only (the symptom is `unirte → unirte`, `desayunamos →
desayunamo` on the live API).

Verify on the host with **curl** (the gate in front of the API answers 403 to
Python `urllib`'s User-Agent):

```bash
# unirte a nuestra membresía -> unirse VERB, unir VERB
# Por la mañana desayunamos ... -> desayunar VERB
# ¿Dónde lo sacas? -> sacar first; Las sacas de correo -> saca first
curl -s https://pythonvps.zerotohero.ca/lemmatize-normalized   -H 'Content-Type: application/json'   -d '{"text":"unirte a nuestra membresía.","l2":"es"}'
```

Live process shape (systemd user unit `gunicorn.service`): `--workers 3
--worker-class=gthread --threads=4`, no `max_requests` (so no worker recycle),
preload off. The `gunicorn.conf.py` defaults (4 workers,
`max_requests=1000`) are not what the unit runs — quote the live shape when
comparing budgets.

Rollback: check out the previous commit and `systemctl --user restart
gunicorn`; the generated artifacts are ignored by the old code and no cache or
saved-word migration is involved.

---

## 4. Apple App Store (iOS)

**Store record:** App Store Connect app ID `6520385296` · bundle ID
`ca.zerotohero.go` · full build/QA/upload details in [SPEC-048 § 3](../specs/048-mobile-release-plan.md) ·
**last upload:** 3.37.2 build 81 → TestFlight, **internal testing only**
(2026-12-30, tag `v3.37.2-b81`, commit `82fbd34b3`). Production API,
export compliance, version and native Firebase exclusion verified before export.
Apple accepted the IPA; processing is `VALID`,
`internalBuildState = IN_BETA_TESTING`, and
`externalBuildState = READY_FOR_BETA_SUBMISSION`. The en-CA and en-US tester
notes were set and read back (879 characters each). This release includes
light-mode contrast, language-picker spacing and categorized design workbench
parity. No external submission, App Store review, or Android upload was made.

**previous upload:** 3.37.1 build 80 → TestFlight, **internal testing only**
(2026-12-30, tag `v3.37.1-b80`, commit `1fad3b016`). The production API,
export compliance, version checks, and absence of native Firebase Analytics
were verified before export. Apple accepted the IPA; processing is `VALID`,
`internalBuildState = IN_BETA_TESTING`, and
`externalBuildState = READY_FOR_BETA_SUBMISSION`. The en-CA and en-US tester
notes were set and read back (837 characters each). This build includes mobile
dictionary and dialog animation improvements. No external submission, App Store
review, or Android upload was made.

**earlier upload:** 3.29.1 build 60 → App Store Connect / TestFlight, **internal
only** (2026-12-19, tag `v3.29.1-b60`, commit `6e4e3ff24`). Apple processed it
to `VALID`; `internalBuildState = IN_BETA_TESTING` and
`externalBuildState = READY_FOR_BETA_SUBMISSION`. The en-CA and en-US tester notes
were set and read back. Neither the external tester group nor App Store review
was used. The archive had the production API URL and normal microphone usage,
with no background audio mode. The previous cut, 3.29.0 build 59, was cancelled
locally and was not uploaded to either store; the number was not reused.

**previous upload:** 3.28.0 build 58 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-18 from `0219e3d8c` — dashboard, reader and
saved-word polish since b57: compact Customize toolbar replacing the dashboard
heading with Review prioritized, mobile header strip titles/controls aligned,
light cards separated from the page with accessible secondary text preserved,
due totals emphasized and the extra action removed from caught-up Review,
widget content/captions/loading layouts/paging adapted to size and input
method; channel tiles centered with avatars aligned across wrapped names,
Chinese dashboard NTD streams filtered with channel details below playback;
saved-word badges resolved per carousel page with cards separated from
controls, linked saved lemmas/levels and the Explore library count shown on
both dashboards, Spanish saved highlights matched by dictionary ID across
lemmas with heads retained on sync; Web Reader history and recent searches
centered with room for paging; Design Workbench previews dashboard sizes,
states and surface contrast; shared locales updated; minor bump from 3.27.0;
no native or dependency changes since b57; native projects reused with
`Info.plist` and `android/app/build.gradle` synced to 3.28.0 (58) — no prebuild
or `pod install`) ·
**b58 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-18, 1471 chars each, sha256
`debf1895…`, byte-identical); normal release-note copy covering dashboard
layout/customization/responsiveness, Review due totals, channels/NTD streams,
saved-word badges/lemmas/Spanish highlights and Web Reader history — no
"internal-only" wording (verified against both ASC readbacks; the scope is
recorded here and in the ledger) ·
**internal-only release:** b43, b44, b45, b46, b47, b48, b49, b50, b51, b52,
b53, b54, b55, b56, b57 and b58 were **not** added to the external group
*Language Player Public Testers* and have **no** Beta App Review submissions
(all `externalBuildState = READY_FOR_BETA_SUBMISSION`); internal testers get
them automatically through *Zero to Hero Internal Testers*
(`internalBuildState = IN_BETA_TESTING`). Do not POST an external relationship
or submit a beta review for an internal-only build ·
**previous uploads:** 3.27.0 build 57 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-17 from `53b9b98c9` — the SPEC-146 widget
dashboard and sync/redirect fixes since 3.26.0: Dashboard replaces Explore as
the default Media landing on mobile and web with 15 widgets (Continue Watching,
Explore Media, Playlists, Liked Videos, Review, Image Reader, Books, Web
Reader, TV Shows, Live TV, Channels, Notes, AI Chat, Saved Words, Study Tools)
on a 2/4/6/8-column auto-fill grid with RTL-aware carousels, independent
loading/empty/error/sign-in/plan states and return/pull refresh; Settings >
Dashboard holds one synced global switch per widget with per-widget timestamps;
Live TV adds muted autoplay, 5s failover, a mute toggle, a five-logo carousel
with 0.5px white logo shadow and device-local last-channel memory; thumbnail
duration chips; login/language/verify/level landings and the logo open the
dashboard; sync push treats 413/418 as request-level refusals and splits the
batch so only the rejected op is gateway_blocked with a translated status, and
the explore field is renamed profileLevelAtSelection → levelAtSelection with
legacy queued settings normalized so stuck batches drain; web /index stays
dynamic for Netlify builds; 18-locale copy; Liked Videos durations need backend
zerotohero-python-server@9642517; minor bump from 3.26.0; no native config or
dependency changes since b56; on-disk native project synced from 3.26.0 (56) to
3.27.0 (57) — no prebuild or `pod install`) ·
**b57 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-17, 2197 chars each, sha256
`28d2ebe7…`, byte-identical); normal release-note copy covering the Dashboard
landing/widgets/settings, Live TV, duration chips (with the backend caveat),
landing/navigation and Sync Status gateway/legacy fixes — no "internal-only"
wording (verified against both ASC readbacks; the scope is recorded here and in
the ledger) ·
3.26.0 build 56 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-17 from `ba76b0ce9` — two app commits since
b55: the mobile web reader now matches the web home (centered title, in-field
clear X, recent-search/visited-site columns with clear actions, dimmed visited
results, lazy dimmed-primary title translations, preserved search state/results
across reading) and opens pages directly into the native immersive reader
(spinner, hidden chrome, dimmed title, Show toolbars/Close; Close cancels load;
TOC modal height-bounded), History shows translated titles, and standalone
image taps offer Follow link or Open in Image Reader via a proxy-backed URL
handoff into the mobile gallery (`29334aa91`); web and mobile replace the
bottom-bar Translation label with the Lucide Languages icon and add a "..."
action menu at the end of the web reader bottom bar with History moved into it
plus Copy URL and Open in Browser in all 18 locales (`7dda0141e`); minor bump
from 3.25.0; no native config or dependency changes since b55; on-disk native
project synced from 3.25.0 (55) to 3.26.0 (56) — no prebuild or `pod install`) ·
**b56 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-17, 1697 chars each, sha256
`e9dbe07b…`, byte-identical); normal release-note copy covering the mobile web
reader home/chrome/image actions, the Languages icon and the web reader "..."
menu — no "internal-only" wording (verified against both ASC readbacks; the
scope is recorded here and in the ledger) ·
3.25.0 build 55 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-17 from `773949f6b` — 29 app commits since b54:
dictionary popups share Review's deck through a root `SrsProvider`, so
save/unsave updates its Review dot; speech plays in iOS Silent Mode and voice
menus show regional locales; book imports keep uploading cards in sorted order,
refuse books over 32 MiB before upload, remove failed new imports with a file
error and continue the batch; reader topic search offers up to 10
language-scoped result cards on web and mobile while URLs still load;
per-language visited-sites history moves into a History dialog (latest 50,
rename/delete/open, clear this language or all with count); reader TOC adds
Site navigation with anchors, hidden dead entries, title-only headings omitted
and empty TOC disabled; page conversion keeps pretty-printed links valid and
linked figures/headings out of labels, and Chinese line wrapping is restored
inside ruby runs; web reader gets an immersive reading view, recent-search/
visited-sites home columns, History API Back/Forward, dimmed visited results,
lazily translated page titles, image actions (follow link, image reader),
no-referrer images, TOC jump scroll, a borderless image reader and a shared
learning-language Test Voice sentence; minor bump from 3.24.0 (b54 was 3.24.1);
no native config or dependency changes since b54, and the on-disk native
project was synced from 3.24.0 (53) to 3.25.0 (55) — no prebuild or `pod
install`) ·
**b55 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-17, 1992 chars each, sha256
`9d23fc28…`, byte-identical); normal release-note copy covering the
popup/shared Review deck, Silent Mode speech and voice locales, book-import
limits/rollback/order, reader topic search and history dialog, TOC/site
navigation and the web reader changes — no "internal-only" wording (verified
against both ASC readbacks; the scope is recorded here and in the ledger) ·
3.24.1 build 54 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-16 from code tip `f32e2152` — ten commits past
the b53 cut: dictionary popup phrase-skeleton spacing/empty state; admin video
feedback queues and confirmed catalog actions; reader scroll arrow separated
from PDF/image counters; PDF Contents and text recognition moved into More;
switch between originals and interactive text in place; fitted-original zoom,
swipes and source controls; per-book bookshelf import progress; Review
quick-access header button with due-card dots on web and mobile (dimmed and
disabled when nothing is due, immediate dot updates on save/unsave, pending new
dot); minor bump from 3.24.0; **no committed release cut or tag existed** —
recorded retroactively from ASC build 54 and its 1542-char tester note, and
`v3.24.1` / `v3.24.1-b54` placed at `f32e2152`, the last code commit it
shipped) ·
**b54 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back when the build was uploaded (2026-12-16, 1542 chars each); normal
release-note copy covering the Review header button/dots, PDF Contents and
recognition, original/interactive switching and fitted zoom/swipes, bookshelf
import progress, transcript selection/columns, dictionary popup loading, watch
suggestions and AI examples — no "internal-only" wording ·
3.24.0 build 53 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-16 from `446d7f72c` — code commits `2d95cb0dc`,
`efaa66fec`, `ff3203925`, `068fbc17d`, `0d24d1b56` and `917c65c0e` plus docs:
uncatalogued videos swap Like for a Plus suggestion button, hide Report and
send suggestions as feedback with a receipt acknowledgement in all 18 locales
while catalog videos keep Like/Report in both player modes; multiline
transcript phrase selection no longer seeks on release (mobile cancels pending
seeks, Android excludes blank-line whitespace, web guards row clicks);
transcript original/translation columns stay 3:2 regardless of line length or
active row and inherit the panel background (web switches at 640px); subs
search mounts a fresh player at each matched line so timestamp-free switches
cannot race and stale time reports are ignored; AI examples keep up to three
distinct matches when usage ranking fails; web Review treats blocked or missing
voices as unavailable and retries on demand; Android ruby-text gains the
blank-line tap guard while iOS ruby-text sources were already current (italic
faces from b50) and were recompiled; minor bump from 3.23.3; the on-disk native
project still read 3.23.0 (49), so `Info.plist` and `android/app/build.gradle`
were synced to 3.24.0 (53) — no prebuild or `pod install`) ·
**b53 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-16, 1895 chars each, sha256
`0214425e…`, byte-identical); normal release-note copy covering watch
suggestions, multiline phrase selection, transcript columns, subtitle-search
player, AI examples fallback and web voice fallback — no "internal-only"
wording (verified against both ASC readbacks; the scope is recorded here and in
the ledger) ·
3.23.3 build 52 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-16 from `8abed844e` — code commits
`df3a21cd7` and `427981b0c` plus docs: PDF reader looks up cached
transcriptions before rendering and, after reading settles, preloads up to
three pages either side sequentially, stopping on navigation or failure;
saved vocabulary indexes are shared across paragraphs on web and mobile to
avoid repeated scans and sorts after saves and page changes while keeping
gloss selection local to each block; production PDF OCR reuse verification
documented; patch bump from 3.23.2; no native or dependency changes since b51;
native projects reused with `Info.plist` and `android/app/build.gradle` synced
to 3.23.3 (52) — no prebuild or `pod install`) ·
**b52 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-16, 967 chars each, sha256
`e3dd7f73…`, byte-identical); normal release-note copy covering cached PDF
text, nearby-page preloading and shared saved-vocabulary indexes — no
"internal-only" wording (verified against both ASC readbacks; the scope is
recorded here and in the ledger) ·
3.23.2 build 51 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-16 from `858508a6e` — code commits
`4c7ee61c4` and `81d58971f` plus docs and web-only SPEC-144 commits: PDF reader
resume pages sync across mobile and web through the portable location,
reconciling downloads before opening and preserving local pages on legacy rows;
dictionary popups display recovered lemmas on web and mobile, sending the
tapped surface to validate missing heads, preserving alternatives, and keeping
recovered cards out of text-only caches; the Spanish imperfect correction
(`enfurecía`) is documented; patch bump from 3.23.1; no native or dependency
changes since b50; native projects reused with `Info.plist` and
`android/app/build.gradle` synced to 3.23.2 (51) — no prebuild or `pod install`) ·
**b51 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-16, 1016 chars each, sha256
`c3509971…`, byte-identical); normal release-note copy covering PDF resume sync,
recovered dictionary lemmas and the Spanish imperfect correction — no
"internal-only" wording (verified against both ASC readbacks; the scope is
recorded here and in the ledger) ·
3.23.1 build 50 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-16 from `964159f16` — ten fixes since b49:
reader page translations recover across navigation and temporary failures,
aligned translations use shared highlight colors, source text stays steady
while tokens load with reserved mobile translation space, PDF transcriptions
are cached with a stable device identity, emphasized reader text requests
italic faces on iOS, mobile reader controls are centered below the status bar,
dictionary level badges and save icons follow the subtle theme palette,
saved-word glosses use translated context for a unique sense, review limits
are not reset by startup or stale saves, and web settings/theme sync stays
consistent across tabs; Spanish reader correction cases documented; ruby-text
native source updated for italic faces; patch bump from 3.23.0; native projects
reused from b49 with `Info.plist` and `android/app/build.gradle` synced to
3.23.1 (50) — no prebuild or `pod install`) ·
**b50 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-16, 1387 chars each, sha256
`5a4129fa…`, byte-identical); normal release-note copy covering the reader,
dictionary, settings and italic-text fixes and what to test — no "internal-only"
wording (verified against both ASC readbacks; the scope is recorded here and in
the ledger) ·
3.23.0 build 49 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-15 from `c3ca733d2` — SPEC-142 visual-usability
work: semantic-token AA contrast across saved-word, key-term, selected-token,
muted/translation, note-badge and level-badge states in both themes; saved
words on a solid theme-aware tint; consolidated level colors/filter pills with
level 6 = theme primary and level 1/3 tuned toward legacy gold/orange; one
shared typography line-height map; normalized tokenized line pitch across web
and mobile (ruby on/off, Korean byeonggi/Hanja, iOS paragraph pin
compensation); aligned shared controls/inputs/tabs; plus SPEC-143 web
settings/theme sync across tabs; shared contrast baseline, SPEC-142 docs and
the dev-only Design Workbenches ride along; minor bump from 3.22.0; native
projects reused from b48 with `Info.plist` and `android/app/build.gradle`
synced to 3.23.0 (49) — no prebuild or `pod install`) ·
**b49 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-15, 1876 chars each, sha256
`6f6e053b…`, byte-identical); normal release-note copy covering contrast/colour
states, level palette/filter pills, typography/controls, tokenized line pitch
and web tab sync — no "internal-only" wording (verified against both ASC
readbacks; the scope is recorded here and in the ledger) ·
3.22.0 build 48 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-15 from `b7ae8decf` — code commit `712172d35`:
the PDF reader's right-side thumbnails sidebar is replaced by a bottom page
carousel toggled by Show pages, with the current page highlighted and centered
and Show pages/Refresh labels shown only when space allows, and the image
reader's home is now a masonry shelf of image tiles with a dashed drop/upload
block last, opening a tile into the reader and Close returning to the shelf
with no carousel or Show pages button; web and mobile parity plus docs and
translations; minor bump from 3.21.1; native projects reused from b47 with
`Info.plist` and `android/app/build.gradle` synced to 3.22.0 (48) — no prebuild
or `pod install`; archive reported the known Xcode 27 `ExpoModulesJSI` false
positive, archive verified complete and exported cleanly) ·
**b48 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-15, 901 chars each, sha256
`ddb0834b…`, byte-identical); release-note copy covering the PDF page carousel
and image shelf home and what to test — the internal-only scope is recorded here
and in the ledger, not in the tester-facing note ·
3.21.1 build 47 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-14 from `06c1289d2` — five mobile fixes since
b46: single-line subtitles span the available width and height (portrait band
grows below the player and the player column scrolls; card chrome removed; the
subs-search playback modal keeps a fixed-height scrollable subtitle area),
collapsed tab icons are vertically centered, native menu dismissal taps are
swallowed by a shared `MenuTapShield` so closing a menu no longer activates the
control underneath, and dictionary lookups strip attached OCR footnote
references (`raptaban¹² → raptar`) while keeping the displayed token; the rest
of the range is a docs-only Spanish inflector coverage record; patch bump from
3.21.0; native projects reused from b46 with `Info.plist` and
`android/app/build.gradle` synced to 3.21.1 (47) — no prebuild or `pod install`) ·
**b47 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1445 chars each, sha256
`a1ce3e0d…`, byte-identical); normal release-note copy covering the subtitle,
compact-tab, menu-dismissal and footnote fixes — at the requester's preference
it contains **no** "internal-only"/"internal testing" wording (verified against
both ASC readbacks; the internal-only scope is recorded here and in the ledger,
not in the tester-facing note) ·
3.21.0 build 46 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-14 from `e3af6d2c8` — five mobile reader/
dictionary changes since b45: PDF and image readers navigate by source page or
gallery position with each page's OCR kept together and sheets dismissed before
previews, missing local PDF/EPUB covers rebuilt from local bytes without
downloading online-only books, right-aligned OCR credits preserved across soft
line breaks, dictionary footnotes split from lookup targets and merged phrases
keeping popup context/lemmas on the displayed token, and popup results
preserved when an individual fallback request fails; web/shared equivalents
ride along; minor bump from 3.20.0; native projects reused from b45 with
`Info.plist` and `android/app/build.gradle` synced to 3.21.0 (46) — no prebuild
or `pod install`) ·
**b46 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1688 chars each, sha256
`19c3732a…`, byte-identical; covers PDF/gallery navigation, cover recovery,
right-aligned OCR credits with the re-OCR/cache note, footnote/merged-phrase
tap alignment, and popup fallback; says web parity and SPEC-141 deployment docs
are not in the IPA) ·
3.20.0 build 45 → App Store Connect / TestFlight, **internal
testing only** (uploaded 2026-12-14 from `8d6d81aec` — the SPEC-141 Stage 5
mobile change (`c3d61210c`): Spanish verbs with attached pronouns now resolve
offline to the base verb against the existing v5 table (`unirte → unir`,
`hacerlo → hacer`, `suscribiéndote → suscribir`, `dímelo → decir`,
`vámonos → ir`, `concédeles → conceder`), false splits stay untouched, table
hits keep reviewed/participle order (`sacas → saca, sacar`), and there is no
table download or version change; the rest of the range is SPEC-141 stage docs;
minor bump from 3.19.2; native projects reused from b44 with `Info.plist` and
`android/app/build.gradle` synced to 3.20.0 (45) — no prebuild or `pod install`) ·
**b45 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1487 chars each, sha256
`cc54ae9c…`, byte-identical; states the only app-code change is the offline
Spanish enclitic resolution, the existing table is unchanged, and offline
returns base verbs only while online may add pronominal analyses — the Stage 4
server read path is a separate deployment) ·
3.19.2 build 44 → App Store Connect / TestFlight, **internal
testing only — rebuild** (uploaded 2026-12-14 from `38bdf1cce` — no app-code
commits since 3.19.1 (b43), only the two SPEC-141 docs commits that preceded the
rebased b43 cut; build 44 is the next shared build number and the patch bump was
required because plain `v3.19.1` already marks the pre-rebase b43 cut commit;
same mobile ebook cover-sync/shelf code as b43; native projects reused from b43
with `Info.plist` and `android/app/build.gradle` synced to 3.19.2 (44) — no
prebuild or `pod install`) ·
**b44 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1099 chars each, sha256
`fd8db601…`, byte-identical; states plainly that this is a rebuild of 3.19.1
(b43) with no user-visible changes) ·
3.19.1 build 43 → App Store Connect / TestFlight, internal
testing only (uploaded 2026-12-14 from `2c040a1d9` — two mobile ebook-reader
changes: shelf titles wrap to two lines on local, online-only and importing
cards, and the iPad shelf matches books to the account by content hash,
refreshes on focus/foreground/reconnect and every 30 s, shows online-only cover
previews, keeps the account copy and synced progress on "Make online only", and
removes an available-offline book from every device; the other six fixes since
b42 are web-only; native projects reused from b42 with `Info.plist` and
`android/app/build.gradle` synced to 3.19.1 (43) — no prebuild or `pod install`) ·
**b43 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1698 chars each, sha256
`bf8b7de7…`; the en-CA draft was the team's note text and ASC's auto-created
empty en-US localization was filled with the same text) ·
3.19.0 build 42 → App Store Connect / TestFlight (uploaded
2026-12-14 from `df09dd46c` — the mobile watch screen switching subtitles on
their cue without repainting, queue playback kept on one watch route with a
cancellable 15-second next-video countdown, word lookup pausing playback,
parallel 3:2 transcript columns in wide panels, action-menu-aligned
transcript/preview text, batched Ask AI replies with tappable inline video
timestamps, the compact native header menu on phones, reader source/title
grouping with dates and replay controls, the review-context dictionary save
control, and ordered report reasons with the new "Subtitles out of sync"
reason (also on web); web fixes for single-place session-token acquisition,
folder-EPUB naming, and reader progress sync; the on-disk `ios/` project was
still 3.14.0 (35) and lacked the `image-drop` pod, so `pod install` was run
(it added only `ImageDrop` — Podfile.lock/Manifest.lock in sync, pod in
`Pods.xcodeproj`, both prebuilt `Building from source:` lines `false`), then
`Info.plist` and `android/app/build.gradle` were synced to 3.19.0 (42) — no
`expo prebuild`) ·
**b42 tester note:** en-CA and en-US `betaBuildLocalizations.whatsNew` set and
read back through the App Store Connect API (2026-12-14, 1892 chars each,
verified against the drafted files; includes the corrected Report video reason
order and the iPad portrait/landscape transcript-columns behavior) ·
3.18.0 build 41 → App Store Connect / TestFlight (uploaded
2026-12-13 from `46fd5f5ac` — the localized report-video dialog beside the
watch-page bookmark, photo drops in the mobile Image Reader, stacked subtitle
and transcript spacing that scales with the text size, measured UI-thread
transcript scrolling with rows stable between translation batches, Watch
History percent and web-aligned rows plus web-matched video queue rows,
localized video Info language badges, refreshed Spanish offline lemmas, and
dialog/sheet edge tokens in both themes; the new local `image-drop` module had
already been installed into `ios/Pods` (Podfile.lock/Manifest.lock in sync and
the pod in `Pods.xcodeproj`) so the native projects were reused with
`Info.plist` and `android/app/build.gradle` synced to 3.18.0 (41) — no
prebuild or `pod install` was run) ·
**b41 tester note:** set with `scripts/appstore-beta-note.mjs 3.18.0 41`
(2026-12-13, 1421 chars, read back and verified) ·
3.17.0 build 40 → TestFlight (uploaded
2026-12-13 from `82c173fe2` — channel avatars with two lines of metadata on
video grid cards, a channel title search combined with the category and locale
filters, the mobile player's web watch-link share sheet with the stacked
dividers removed, dictionary sentence lookup across nearby subtitle cues,
DeepSeek replies that stay visible without Markdown blocks, and language-picker
emoji / experimental-badge spacing; native projects were reused from b39
because no native config changed since, with `Info.plist` and
`android/app/build.gradle` synced to 3.17.0 (40) instead of regenerated — no
prebuild or `pod install` was run) ·
**b40 tester note:** set with `scripts/appstore-beta-note.mjs 3.17.0 40`
(2026-12-13, 1261 chars, read back and verified) ·
**previous uploads:** 3.16.2 build 39 → TestFlight (uploaded
2026-12-12 from `1c73e1c25` — reader stacked-translation spacing that scales
with the text size, save/unsave progress inside dictionary popups, an Image
Reader translation that refreshes immediately plus the removed back arrow,
shelf image downloads that create their folder before writing, failed image
downloads reported as download failures, an Ask AI menu sized to its content
with a completed dialogue kept visible beside it, and web/mobile rejected-
session recovery that no longer logs offline users out; built after `expo
prebuild` recreated both native projects — see § 4.2 note 3 and § 5.2 for the
re-applied Android signing config) ·
**b39 tester note:** set with `scripts/appstore-beta-note.mjs 3.16.2 39`
(2026-12-12, 1523 chars, read back and verified) ·
3.16.1 build 38 → TestFlight (uploaded 2026-12-12 from
`7ba89992` — the review card restored immediately on undo, transcript loading
centered with Ask AI deferred, and the Explore loader shown when filters
change; note set with `appstore-beta-note.mjs 3.16.1 38`) ·
3.16.0 build 37 → App Store Connect / TestFlight (uploaded
2026-12-11 from `574c8e7b` — the Explore/Media category + locale filters with a
per-L2 remembered selection (SPEC-140), the Spanish lemma/participle index v4
and multi-analysis dictionary lookups (SPEC-139), instant unsaving with the
video name on saved-word review cards, pasted notes opening tokenized in the
reader, the watch player's orientation/focus fixes, Word List row-height and
loading fixes (SPEC-126), hidden broken cover images (SPEC-138), and phonetics
hidden where no reading renders; built after `expo prebuild --platform all`
cleared both native dirs — see § 4.2 note 3, § 5.2 for the re-applied Android
signing config, and § 10 for the Xcode 27 `ExpoModulesJSI` archive false
positive) ·
**b37 tester note:** set with `scripts/appstore-beta-note.mjs 3.16.0 37`
(2026-12-11, 2010 chars, read back and verified) ·
**previous uploads:** 3.15.0 build 36 → TestFlight (uploaded 2026-12-11 from
`f56dfe7bd` — the mobile image-reader gallery moved into the standard thumbnail
sidebar plus the current-thumbnail full-size preview, one spinner/highlight
while a cloud image downloads, shelf image text and upload-failure notices with
the multipart `bytes()` upload fix, and the review empty-state separator /
next-review day i18n fixes; note set with `appstore-beta-note.mjs 3.15.0 36`) ·
3.14.0 build 35 → TestFlight (uploaded 2026-12-10 from
`b080e318` — mobile PDF reader (ADR-0061), PDF reading position, format-aware
open-failure message, shelf-download format fix) · 3.13.0 build 34 → TestFlight
(uploaded 2026-12-09 from `4c811c58` — the unified auth-aware Pro banner
(SPEC-134), the cross-app promo cards and one shared product navigation
registry, image-reader and shelf sync polish including 2 MiB multipart uploads
(SPEC-130/113), every lemma analysis in the dictionary popup, and the canonical
ruby pronunciation guide plus offline Hindi romanization (SPEC-136); built after
a full `expo prebuild` + `pod install` because this checkout's `ios/` was
cleared by prebuild — see § 4.2 note 3 and § 10 for the Transporter retry) ·
**in review:** 3.16.2 build 39 — submitted for App Store review 2026-12-12
(review submission `d33f117f`, release type `AFTER_APPROVAL`; version
`c9806a4b`) and **REJECTED** (seen in `upload.mjs appstore status` on
2026-12-15; it never went live — check App Store Connect → Resolution Center
for the rejection reason). The version record was created with
`upload.mjs appstore prepare 3.16.2 --release-type after-approval`, which
carried over the previous version's listing copy and all 22 screenshots
(iPhone 6.7" ×10, iPad Pro 12.9" ×3, iPad Pro 12.9" 3rd gen ×9), then
`appstore submit` attached the version to the review submission · the public
What's New (1,751 chars) summarises everything since the 3.7.3 binary, and the
demo account password was carried over from the live version — the script's
built-in fallback password must never be used, so set `LP_ASC_DEMO_PASS` from
the existing review detail when preparing · the App Review note was refreshed
with the PDF reader, progress sync and the current free-tier explanation ·
**public beta:** 3.19.0 build 42 was added to the external group *Language
Player Public Testers* (public link enabled, `https://testflight.apple.com/join/dtJ4Esza`)
on 2026-12-14, with the same en-CA/en-US 1892-char build note, and submitted to
Beta App Review (submission `b6f574bf`); it is now **APPROVED** (checked
2026-12-14 17:16 PT; `externalBuildState = IN_BETA_TESTING`), so external
testers have 3.19.0 (b42) through the public link — which now serves b42. The
previous approved build, 3.18.0 build 41 (submission `817e59ca`, submitted
2026-12-13 13:56 PT, `APPROVED` with `externalBuildState = IN_BETA_TESTING`),
was the public link's build until then. Internal testers also have b42
(`internalBuildState = IN_BETA_TESTING`; the internal group *Zero to Hero
Internal Testers* has `hasAccessToAllBuilds = true`, so it includes every build
automatically and ASC rejects an explicit add with `422`). 3.19.1 build 43,
3.19.2 build 44, 3.20.0 build 45, 3.21.0 build 46, 3.21.1 build 47, 3.22.0
build 48, 3.23.0 build 49, 3.23.1 build 50, 3.23.2 build 51, 3.23.3 build 52,
3.24.0 build 53, 3.24.1 build 54, 3.25.0 build 55, 3.26.0 build 56, 3.27.0
build 57 and 3.28.0 build 58 are internal-only — not in the external group and
not submitted to Beta App Review (checked 2026-12-18) — so they do not affect
the public link ·
**live:** 3.7.3 build 28 is `READY_FOR_SALE` (checked 2026-11-08;
`upload.mjs appstore status` lists it alongside 3.7.0). Its binary is the
2026-10-05 upload, so everything merged after `c44aafd2` is *not* in it. All
later versions are TestFlight-only: 3.16.2 (b39) was submitted for App Store
review and REJECTED (see above), and no later App Store version has been
submitted — 3.8.0 (b29) through 3.16.2 (b39), 3.17.0 (b40), 3.18.0 (b41) and
the external-beta 3.19.0 (b42), plus internal-only builds 3.19.1 (b43), 3.19.2
(b44, rebuild), 3.20.0 (b45), 3.21.0 (b46), 3.21.1 (b47), 3.22.0 (b48),
3.23.0 (b49), 3.23.1 (b50), 3.23.2 (b51), 3.23.3 (b52), 3.24.0 (b53,
internal-only), 3.24.1 (b54, internal-only), 3.25.0 (b55, internal-only),
3.26.0 (b56, internal-only), 3.27.0 (b57, internal-only) and 3.28.0 (b58,
internal-only).
3.7.0 build 25 was approved earlier (checked 2026-10-01; submitted 2026-09-25,
review submission `6b81745f`, release type `AFTER_APPROVAL`). Note 3.5.0–3.6.2
and 3.7.1 (b26), 3.7.2 (b27), 3.8.0 (b29), 3.9.0 (b30), 3.10.0 (b31) and
3.11.0 (b32) were TestFlight-only, and 3.4.0 was the previous public version
before 3.7.x, so the listing copy covers everything since then.

### 4.1 Version gate

Before building, confirm `packages/shared/src/version.json` has the intended
version + build number, and the ledger has no consumed number >= N:

```bash
node scripts/next-build.mjs      # assigns the next shared build number N
node scripts/verify-version.mjs  # gate after prebuild AND after the archive
node scripts/tag-release.mjs --release   # v<version> + v<version>-bN at HEAD
```

> **The gate is supposed to be red *after* a recorded iOS-only release, and
> that is not a reason to bump anything.** It computes `pending` from
> `build > ledger max` per platform, so once `record-build.mjs` writes
> `3.9.0 — iOS TestFlight (b30, consumed)` while Android still has to consume
> 30, `pending` stays true and two errors appear: `iOS build N does not exceed
> the ledger max (N)` and `Release tag v<version> already exists at another
> commit` (the plain `v<version>` tag points at the cut commit, the ledger row
> at the record commit). Both clear on the next cut. Seen on 3.9.0 (b30),
> 2026-11-08.
>
> **Rebuilding the same code (b44, 2026-12-14):** a new upload always consumes
> the next build number. If no app code changed, still bump the patch version
> when the previous `v<version>` tag already exists at another commit:
> `verify-version` rejects a same-version upload (`Release tag v3.19.1 already
> exists at another commit`), and the plain tag is not movable. 3.19.2 (b44)
> rebuilds 3.19.1's code after the b43 cut was rebased onto docs commits;
> `v3.19.1` / `v3.19.1-b43` stay at the built commit `2c040a1d9`.

### 4.2 Build & verify

Build the Release archive with
`EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca` (SPEC-048 § 3.1), export
an **IPA** (Xcode Organizer → Distribute App, or `xcodebuild -exportArchive`),
and verify the embedded bundle contains the production URL and no localhost
(SPEC-048 § 3.2).

> **What the bundle check actually means (verified on b42, 2026-12-14):** the
> release gate from SPEC-048 § 3.2 is `https://pythonvps.zerotohero.ca` ≥ 1,
> `localhost:5001` = 0 and `127.0.0.1:5001` = 0 (also no `10.0.2.2`). The
> Hermes string table still contains three incidental `localhost` literals that
> are not the backend API: `http://localhost:8081/` (expo-router's dev RSC
> client), RN's `File URL host must be "localhost" or empty` error text, and
> `http://localhost:3000` from `lib/mock-app-url.ts` (guarded by `__DEV__`;
> release uses `https://languageplayer.io/mock-apps`). Do not fail a release
> on those — check the API host and its dev fallbacks specifically.

> **Signing — two things to know before you build (verified 2026-08-25):**
>
> 1. **`expo prebuild` drops the development team.** After any prebuild, the
>    archive fails with *"Signing for LanguagePlayer3 requires a development
>    team"*. In practice, passing `DEVELOPMENT_TEAM=9CS9PCBX32` on the
>    `xcodebuild archive` command line (together with `-allowProvisioningUpdates`)
>    was sufficient on Xcode 26.6 and produced a Development-signed archive that
>    exported cleanly. If a future Xcode ever rejects the env var alone
>    (SPEC-048 § 3.1 once documented this on an earlier Xcode 26), fall back to
>    writing `CODE_SIGN_STYLE = Automatic;` + `DEVELOPMENT_TEAM = 9CS9PCBX32;`
>    into both Debug and Release build configurations of
>    `ios/LanguagePlayer3.xcodeproj/project.pbxproj` (keep the env vars too).
>
> 2. **TestFlight export uses *Cloud Managed Apple Distribution* — no local
>    Apple Distribution certificate required.** The machine has only the
>    `Apple Development` identity in the keychain, yet the archive exports to a
>    TestFlight-ready IPA because Xcode signs with a *cloud-managed* Apple
>    Distribution certificate (see `DistributionSummary.plist` →
>    `certificate.type = "Cloud Managed Apple Distribution"`). Use the
>    `app-store-connect` export options
>    (`method=app-store-connect`, `signingStyle=automatic`, `teamID=9CS9PCBX32`),
>    exactly as produced by a prior export (committed at
>    `scripts/export-options/ExportOptions-app-store-connect.plist`),
>    and do **not** chase a missing local Distribution cert — that is expected.
>
> 3. **On a machine that has not built recently, regenerate the native
>    projects *and* install dependencies first — a stale `ios/` and a stale
>    `node_modules` fail differently and both look like a code bug.**
>    `apps/mobile/ios` and `apps/mobile/android` are gitignored, so each
>    checkout keeps its own copy and neither follows `package.json`. Before
>    archiving, run `npm install` (a dependency added by another machine is
>    simply absent here), then `npx expo prebuild --platform ios --clean`
>    and `--platform android` as well: `verify-version.mjs` checks *both*
>    native projects and fails the gate on the Android one even for an
>    iOS-only upload. Check the regenerated `ios/LanguagePlayer3/Info.plist`
>    reports the intended `CFBundleShortVersionString`/`CFBundleVersion`
>    and contains the current permission strings — a project from an older
>    release silently lacks `NSMicrophoneUsageDescription` and the ADR-0055
>    `UISceneConfiguration`, and the latter makes iOS 27 kill the app at
>    launch. Seen on 3.12.0 (b33), 2026-12-06.
>
>    **Every prebuild on this checkout behaves as destructive — assume it, even
>    without `--clean`.** On 3.16.0 (b37), 2026-12-11,
>    `npx expo prebuild --platform all --no-install` printed
>    `Clearing android, ios` / `Cleared android, ios code` and recreated both
>    projects from the template, so `ios/Pods`, `ios/Podfile.lock`, the
>    `.xcworkspace`, `android/key.properties`, `android/local.properties` and
>    the release signing config in `android/app/build.gradle` were all gone
>    afterwards. Budget for `pod install` (see § 10 for its sandbox and
>    prebuilt-flavor checks) and for re-creating the Android files per
>    [SPEC-067 § 3.4](../specs/067-google-play-release-runbook.md#34-configure-release-signing-one-time-per-generated-project):
>    `key.properties` from `~/.android/lp-upload-credentials.txt`,
>    `local.properties` with
>    `sdk.dir=/opt/homebrew/share/android-commandlinetools`, plus the
>    `keystoreProperties` loader and the `signingConfigs.release` block.
>    Confirm the AAB is signed with the upload key before uploading.
>
> 4. **Reusing the native projects between uploads is fine when they already
>    match HEAD — skip the destructive prebuild.** The native projects are
>    current when
>    `git diff <last-release-commit>..HEAD -- apps/mobile/app.config.js
>    apps/mobile/package.json apps/mobile/modules apps/mobile/plugins` is
>    empty, **or** every native change in it is already installed: a new local
>    pod appears in `ios/Podfile.lock` **and** `ios/Pods/Manifest.lock` (both
>    identical) and in `ios/Pods/Pods.xcodeproj/project.pbxproj`, and its
>    module is autolinked on Android. Then sync the version fields by hand:
>    `CFBundleShortVersionString`/`CFBundleVersion` in
>    `ios/LanguagePlayer3/Info.plist` (prebuild writes them as literals, and
>    `project.pbxproj` keeps its template defaults) and `versionCode`/
>    `versionName` in `android/app/build.gradle`, then run
>    `scripts/verify-version.mjs` — it is what proves the sync. Done for
>    3.17.0 (b40) with no native changes, and for 3.18.0 (b41) with the
>    `image-drop` pod already installed.
>
>    **Do not assume the previous release's sync is still on disk — check it.**
>    On 3.19.0 (b42), 2026-12-14, this checkout's `ios/` was still the
>    3.14.0 (35) project: `Info.plist` read 3.14.0 (35) and `image-drop` was
>    absent from `Podfile.lock`/`Pods.xcodeproj`, even though b41's record said
>    it was installed. Running `pod install` fixed it: it added only `ImageDrop`
>    (Podfile.lock/Manifest.lock in sync, pod in `Pods.xcodeproj`, both
>    `Building from source:` lines `false`), after which `Info.plist` and
>    `android/app/build.gradle` were synced to 3.19.0 (42) and the gate passed
>    with no prebuild. Check `Info.plist`, `Podfile.lock` and the local
>    `modules/*/ios/*.podspec` list before deciding to reuse the projects.

Release artifacts are **never stored on the Desktop**. They go to the
repo-local, gitignored temp folder `tmp/release/` (repo root) and are deleted
immediately after a successful upload (§ 4.4, § 5.4). Reference commands
(from the repo root):

```bash
mkdir -p tmp/release

cd apps/mobile
EXPO_PUBLIC_API_URL=https://pythonvps.zerotohero.ca \
  xcodebuild -workspace ios/LanguagePlayer3.xcworkspace -scheme LanguagePlayer3 \
    -configuration Release -destination 'generic/platform=iOS' \
    -allowProvisioningUpdates DEVELOPMENT_TEAM=9CS9PCBX32 \
    -archivePath ../../tmp/release/LanguagePlayer3-<version>.xcarchive archive

# Export the TestFlight IPA (reuse the committed app-store-connect ExportOptions):
xcodebuild -exportArchive \
  -archivePath ../../tmp/release/LanguagePlayer3-<version>.xcarchive \
  -exportOptionsPlist ../../scripts/export-options/ExportOptions-app-store-connect.plist \
  -exportPath ../../tmp/release/LP3-<version>-export
```

The IPA lands at `tmp/release/LP3-<version>-export/LanguagePlayer3.ipa`.

> **Export fails with `No signing certificate "iOS Distribution" found` or
> `Cloud signing permission error`? Check the Program License Agreement before
> touching signing.** The gate is account-level, not local: with the App Store
> Connect API key, `GET /v1/certificates`, `/v1/bundleIds` and `/v1/profiles`
> all return `403 FORBIDDEN_ERROR.PLA_NOT_ACCEPTED` — "your team's Account
> Holder … must agree to the latest Program License Agreement" — until the
> Account Holder accepts it (App Store Connect → *Agreements, Tax, and
> Banking*; the row must read **Active**). Until then Xcode cannot mint the
> cloud-managed Apple Distribution certificate, and the
> `-authenticationKeyPath/-authenticationKeyID/-authenticationKeyIssuerID`
> flags do **not** work around it (they fail the same way). Read-only API
> access to builds/metadata keeps working, so `upload.mjs appstore status` is
> not a PLA indicator. Once accepted, a plain
> `xcodebuild -exportArchive -allowProvisioningUpdates …` succeeds and
> `DistributionSummary.plist` reports
> `certificate.type = "Cloud Managed Apple Distribution"` — no local
> Distribution identity needed. Hit and resolved on 3.8.0 (b29), 2026-11-01.
>
> **If the probe above returns `200`s, the same export error is local, not
> Apple.** `xcodebuild` prints `No Accounts` next to
> `No signing certificate "iOS Distribution" found` when it can't reach the
> signed-in Apple ID / login keychain at all — e.g. when the build runs under a
> file sandbox that denies `~/Library/Developer/Xcode` and the keychain, even
> though `xcodebuild archive` itself succeeded (its Development-signed archive
> came from the project's automatic signing, not from cloud signing). Re-run the
> export (and the Transporter upload, which needs `~/.itmstransporter`) outside
> that sandbox instead of chasing certificates. Seen on 3.9.0 (b30),
> 2026-11-08: under a workspace-only sandbox the export failed with
> `No signing certificate` / `No Accounts` and the upload died in
> `Transporter … FileUtil.userHomeDirectory` (NullPointerException); the same
> commands succeeded unsandboxed, and `DistributionSummary.plist` again reported
> the cloud-managed certificate.

### 4.3 Upload (no EAS needed)

```bash
export LP_APPLE_ID="you@example.com"
export LP_APPLE_APP_SPECIFIC_PASS="xxxx-xxxx-xxxx-xxxx"  # appleid.apple.com → App-Specific Passwords

node scripts/upload.mjs ios tmp/release/LP3-<version>-export/LanguagePlayer3.ipa --dry-run
node scripts/upload.mjs ios tmp/release/LP3-<version>-export/LanguagePlayer3.ipa
```

`upload.mjs` resolves the artifact path against the repo root, so the
`tmp/release/…` path works as-is from anywhere.

Credentials may also be kept in the gitignored `scripts/.env.upload` (copy
`scripts/.env.upload.example`) — the script loads it automatically.
If the Apple ID belongs to multiple App Store Connect teams, set
`LP_APPLE_ITC_PROVIDER` (Language Player 3 uses `9CS9PCBX32`); without it
Transporter fails with "Client configuration failed".

The script wraps Transporter (`-assetFile`, required since 2026) and aborts
on version/build mismatch. Manual alternative: Xcode Organizer →
Distribute App → App Store Connect, or drag the IPA into the Transporter app.

### 4.3.1 TestFlight metadata (required for every build)

Uploading an IPA does not complete the TestFlight release. Every uploaded
build must have current tester-facing metadata before it is added to a testing
group:

| Scope | App Store Connect field | API resource / attribute | Rule |
|---|---|---|---|
| App-level | Beta App Description | `betaAppLocalizations.description` | Keep this aligned with the current Language Player 3 product description; update only when the product description changes. |
| Build-level | “What to Test” in the App Store Connect UI / “What’s New” in TestFlight | `betaBuildLocalizations.whatsNew` for the uploaded build | Required for every build. Apple recommends changing this text for every build. Describe the actual changes in this build and the areas testers should exercise. |

Apple’s UI calls the build-level input **What to Test** when a build is added
to an internal or external group; the App Store Connect API exposes the same
localized tester note as `betaBuildLocalizations.whatsNew`. Do not confuse it
with `appStoreVersionLocalizations.whatsNew`, which is App Store listing copy
for a submitted version. Apple documents the build-level resource as the
localized text shown to TestFlight testers for a specific build.

The current `scripts/upload.mjs ios` command only sends the IPA through
Transporter. The `appstore prepare` / `appstore metadata` commands update
App Store version metadata, not TestFlight build metadata. Therefore, after
Apple finishes processing the IPA, set the build's tester note:

```bash
# Draft the note from the actual commit range first (see the example below),
# then write it — inline, or @path/to/note.txt for multi-line text:
node scripts/appstore-beta-note.mjs 3.6.1 23 --whats-new @/tmp/whats-new.txt --dry-run
node scripts/appstore-beta-note.mjs 3.6.1 23 --whats-new @/tmp/whats-new.txt
```

`scripts/appstore-beta-note.mjs` uses the same App Store Connect API key as
`upload.mjs appstore …` (`LP_ASC_KEY_PATH` / `LP_ASC_KEY_ID` /
`LP_ASC_ISSUER_ID`; app ID from `LP_ASC_APP_ID`, default `6520385296`). It finds
the build by marketing version + build number, refuses to write anything unless
the build is in state `VALID` (an upload that is still processing is not
returned by the API, which is why it must run *after* processing), patches the
`en-CA` localization — creating it if the build has none — and reads the note
back before reporting success. Override the locale with `--locale`.

> **Internal-testing-only build (e.g. b43–b58, 2026-12-14 to 2026-12-18):** for
> an internal-only release, set the build's tester note and confirm the build
> appears automatically in *Zero to Hero Internal Testers*
> (`hasAccessToAllBuilds = true`; ASC rejects an explicit add with `422`). Do
> **not** add the build to *Language Player Public Testers*, do **not** submit
> it to Beta App Review, and leave App Store version records untouched —
> `externalBuildState` stays `READY_FOR_BETA_SUBMISSION`. Internal testers get
> the build without a Beta App Review wait. ASC may auto-create an empty
> `en-US` localization on upload; fill it with the same note if internal
> testers use en-US, as was done for b43–b58 (en-CA and en-US: 1698, 1099,
> 1487, 1688, 1445, 901, 1876, 1387, 1016, 967, 1895, 1542, 1992, 1697, 2197 and 1471
> chars respectively). The tester note is release-note copy, not a distribution
> record: from b47 on the requester asked that it not mention internal-only, so
> that scope lives in this runbook and the ledger instead (the b43–b46 notes do
> say so). For b54 nothing was recorded in git at upload time; its row/tags
> were backfilled from ASC on 2026-12-17.

The manual equivalent, if the script is unavailable:

1. Find the processed build by app ID `6520385296`, marketing version, and
   build number `N`.
2. List `GET /v1/builds/{buildId}/betaBuildLocalizations`.
3. Update the `en-CA` localization with
   `PATCH /v1/betaBuildLocalizations/{localizationId}` and
   `{"data":{"type":"betaBuildLocalizations","id":"{localizationId}","attributes":{"whatsNew":"<release-specific tester note>"}}}`.
4. If no `en-CA` localization exists, create one with
   `POST /v1/betaBuildLocalizations`, using `locale: "en-CA"`, the same
   `whatsNew` text, and
   `relationships.build.data = {"type":"builds","id":"{buildId}"}`.
5. Read the localization back and verify that `whatsNew` is non-empty and
   names the correct version/build. Only then add the build to the tester
   group and notify testers.

Use a release-specific note, not a generic legacy paragraph. For example:

```text
Language Player 3 <version> (build <N>)

What changed:
- <user-visible change 1>
- <user-visible change 2>

What to test:
- <focused workflow 1>
- <focused workflow 2>
- Confirm login, video playback, interactive subtitles, dictionary lookup,
  saved words, and any release-specific regression area.
```

The release operator owns the `<version>`, `<N>`, change list, and test focus;
do not reuse the previous build’s note without reviewing it against the
actual commit. Keep the stable Beta App Description separate from this
per-build note.

> **Xcode 26 note:** Xcode no longer bundles the full Transporter CLI — only a
> shim. If upload fails with OSStatus error `-10661`, install the free
> **Transporter** app from the Mac App Store; the script then uses
> `/Applications/Transporter.app/Contents/itms/bin/iTMSTransporter`
> automatically.

**App Store version metadata and submission (no browser):** with an App Store Connect API
key (`LP_ASC_KEY_PATH` / `LP_ASC_KEY_ID` / `LP_ASC_ISSUER_ID` in the
gitignored `scripts/.env.upload`; generate at App Store Connect → Users and
Access → Integrations → App Store Connect API, role **App Manager**), the
same script creates the version record, attaches the build, sets review info
(demo account + notes), updates the App Store listing’s What's New, and can
submit for review:

```bash
node scripts/upload.mjs appstore status                # current versions + builds
node scripts/upload.mjs appstore prepare 3.1.0         # create version, attach build, set metadata
node scripts/upload.mjs appstore submit 3.1.0          # send to App Review
node scripts/upload.mjs appstore metadata 3.1.0 \
  --description "<store description>" --promo-text "<170 chars>" \
  --keywords "<100 chars, comma-separated>"             # update listing copy
```

`prepare`/`submit` attach the build whose number matches
`packages/shared/src/version.json` (`PRODUCT_BUILD_NUMBER`) **and** whose
marketing version equals `<version>`; pass `--build <id>` to attach a specific
build when the two disagree. Both accept
`--release-type manual|after-approval|scheduled` (`MANUAL` is what Apple applies
when the attribute is omitted, so a promoted build otherwise sits
approved-but-unreleased until someone clicks Release): `after-approval`
publishes by itself once approved, `manual` holds it.

**Promoting an already-uploaded TestFlight build to the App Store** is just
`prepare` + `submit` for that build's marketing version — nothing is rebuilt or
re-uploaded, so no new build number is consumed:

```bash
node scripts/upload.mjs appstore status                     # find the newest VALID build
node scripts/upload.mjs appstore prepare 3.7.3 \
  --release-type after-approval --whats-new "$(cat tmp/whats-new-<version>.txt)"
node scripts/upload.mjs appstore submit 3.7.3 \
  --release-type after-approval --whats-new "$(cat tmp/whats-new-<version>.txt)"
```

⚠️ Pass `--whats-new` to **`submit` as well**: `submit` re-runs the prepare
steps, and omitting the flag overwrites the What's New you just wrote with the
script's built-in fallback text. This is how 3.7.3 (b28) was submitted
(2026-10-26); note that a promoted build ships the code from its own upload
date, not from `HEAD`.

This is exactly how 3.1.0 was submitted (2026-08-14). Listing copy
(description/promo/keywords) can be updated via `appstore metadata` even
while the version is waiting for review. Screenshots are per-version in App
Store Connect but are carried forward from the previous version (verified on
3.1.0: same sets as 3.0.0 — iPhone 6.7" ×10, iPad Pro 12.9" ×3, iPad Pro
12.9" 3rd gen ×9; re-verified on 3.7.3: the same 22 shots across the same three
sets). This does **not** replace the required per-build
TestFlight metadata in § 4.3.1.

### 4.4 After upload

1. App Store Connect → TestFlight: confirm the build appears and finishes
   processing.
2. Complete § 4.3.1: update and verify the build’s `en-CA` “What to Test” /
   `betaBuildLocalizations.whatsNew` note, and confirm the Beta App Description
   is current.
3. **Delete the temp release artifacts** — they are transient and never kept
   on the Desktop:

   ```bash
   rm -rf tmp/release
   ```

   (If you still need the archive for a re-export, keep `tmp/release/` until
   the upload is confirmed, then delete it.)
4. **Export compliance ("Missing Compliance"):** `app.config.js` sets
   `ios.infoPlist.ITSAppUsesNonExemptEncryption: false`, which prebuild bakes
   into Info.plist. App Store Connect then treats the build as "None of the
   algorithms mentioned above" and skips the compliance prompt, so TestFlight
   availability is immediate. This declaration is accurate for LP3 — it only
   uses standard exempt encryption (TLS/HTTPS via Apple frameworks). Caveat:
   the key is read from the binary, so a build uploaded **before** the key was
   added still prompts once; answer "None of the algorithms mentioned above"
   manually for that build (or bump the build number and re-upload).
5. Add testers / run the beta QA pass.
6. Submit for review from App Store Connect (review notes: demo account,
   sample video IDs, real backend note — SPEC-048 § 3.4).
7. Record the consumed build number immediately, even if rejected/rolled
   back:

   ```bash
   node scripts/record-build.mjs <N> ios "<track>" <version> --tag v<version>-b<N>
   ```

---

## 5. Google Play (Android)

**Store record:** Google Play app ID `4975392680448759197` · package
`ca.zerotohero.go` · full runbook in [SPEC-067](../specs/067-google-play-release-runbook.md) ·
**last upload:** 3.29.1 (versionCode 60) → **Internal testing** (2026-12-19,
tag `v3.29.1-b60`, commit `6e4e3ff24`). The signed AAB retained ordinary
`RECORD_AUDIO` but had no foreground-service permissions or components
(Bundletool checked the actual bundle). The Play API committed successfully
without a foreground-service declaration, and an independent track readback
confirmed build 60 as `completed`. No production changes were made.

**previous upload:** 3.18.0 (versionCode 41) → Internal testing (2026-12-13,
published from the console through the Brave MCP browser after the API again
uploaded the bundle (`Uploaded bundle versionCode 41`) and failed at
`edits:commit` with the foreground-service 403 — see § 5.5 — the console
accepted the identical AAB with only the benign "no deobfuscation file"
warning; release `41 (3.18.0)` is *Available to internal testers*).
**Previous:** 3.17.0 (versionCode 40) → Internal testing
(2026-12-13, console publish after the same API 403) · 3.16.2
(versionCode 39) → Internal testing
(2026-12-12, console publish after the same API 403) · 3.16.1 (versionCode 38) → Internal testing
(2026-12-12) · 3.16.0 (versionCode 37) → Internal testing
(2026-12-11, API upload succeeded, then `edits:commit` 403'd and a retry hit a
transient API 503 — see § 5.5) · 3.15.0 (versionCode 36) → Internal testing
(2026-12-11, published from the console). The API path has been blocked since
b35 by the outstanding foreground-service declaration.

### 5.1 Version gate

Same gate as iOS — one shared build number means `versionCode` == `ios
buildNumber`:

```bash
node scripts/verify-version.mjs  # after prebuild and after bundleRelease
node scripts/tag-release.mjs --release
```

### 5.2 Build

```bash
cd apps/mobile/android
./gradlew bundleRelease   # output: app/build/outputs/bundle/release/app-release.aab
```

Verify the embedded bundle has `pythonvps.zerotohero.ca` and no localhost
(SPEC-067 § 3.6). The AAB must be signed with the upload key
(`~/.android/lp-upload.jks`, configured via `android/key.properties`).
The AAB lands at the repo-local gradle output path above (gitignored) —
**never** copied to the Desktop; it is deleted after a successful upload (§ 5.4).

### 5.3 Upload (no EAS needed)

One-time setup (SPEC-067 § 4.5) is **done and verified (2026-08-14)** — the
service account `lp-play-billing-2@zh-zerotohero.iam.gserviceaccount.com`
has release access to `ca.zerotohero.go`, and credentials are wired through
the gitignored `scripts/.env.upload`. Then:

```bash
# Optional overrides (defaults come from scripts/.env.upload):
export LP_PLAY_SERVICE_ACCOUNT_JSON=/Users/longjiang/Projects/language-player/scripts/lp-play-service-account.json

node scripts/upload.mjs android \
  apps/mobile/android/app/build/outputs/bundle/release/app-release.aab \
  --track internal --status completed --dry-run
node scripts/upload.mjs android \
  apps/mobile/android/app/build/outputs/bundle/release/app-release.aab \
  --track internal --status completed
```

Promote an already-uploaded build to another track without re-uploading:

```bash
node scripts/upload.mjs android promote 3 --dry-run                    # full production rollout
node scripts/upload.mjs android promote 3 \
  --status inProgress --user-fraction 0.1 --dry-run                    # staged 10% rollout
node scripts/upload.mjs android promote 3 --status inProgress --user-fraction 0.1
```

Upload or inspect store-listing images:

```bash
node scripts/upload.mjs android listing-image <path> --type featureGraphic   # icon|phoneScreenshots|...
node scripts/upload.mjs android listing-status --type featureGraphic          # verify what is live
```

Default track is `internal` with status `draft`; use `--status completed` to
publish, `--track production` for a production release (staged rollout is
recommended), and `--no-commit` to finish manually in the console. Manual
alternative: Play Console → Release management → upload the AAB.

### 5.4 After upload

1. QA on the Internal testing track on a real device before promoting
   (SPEC-067 § 3.7).
2. Promote through closed/open testing → production with a staged rollout
   (e.g. 10% → 100%).
3. Record the consumed build number in the ledger (same command as iOS,
   with `android`).
4. **Delete the temp release artifacts** (the AAB is a transient build
   output, never kept on the Desktop — it stays at the repo-local gradle
   output path and can be removed with `./gradlew clean` or manually):

   ```bash
   rm -rf apps/mobile/android/app/build/outputs/bundle/release/app-release.aab
   ```

### 5.5 Foreground-service declaration (the Play gate that blocks `edits:commit`)

**For the next release after the SPEC-111 foreground-only change:** the app no
longer configures either Expo Audio foreground service. Its Android config blocks
the three foreground-service permissions (base, playback, and microphone) and
keeps ordinary `RECORD_AUDIO` for in-app speaking exercises. Before uploading,
inspect the exact AAB's merged manifest for no `FOREGROUND_SERVICE*` permissions
and no audio foreground services, and verify the speaking flow on a real device.
Older active bundles on any track can still carry the old declarations. If Play
continues to ask, inspect the active bundles and their declarations before
assuming the replacement bundle is at fault. The API/console behavior below is
historical; do not file demonstrations of background behavior removed from the app.

**Verified 2026-12-10 while shipping 3.14.0 (b35).** The app declares two
foreground-service types through `expo-audio` in `apps/mobile/app.config.js`:
`FOREGROUND_SERVICE_MEDIA_PLAYBACK` (background audio playback, the plugin
default) and `FOREGROUND_SERVICE_MICROPHONE` (`enableBackgroundRecording: true`,
so a 30-minute speaking task keeps recording with the screen off — SPEC-111 G7).
Because `targetSdk` is 36 (≥ 34), Play requires a declaration for each type, and
until it exists **`scripts/upload.mjs android` fails at the commit step**:

```text
✖  Play API 403: You must let us know whether your app uses any Foreground Service permissions.
```

What actually happened, in order — the ordering is the trap:

1. **The declaration is not offered until a build carrying the permission is on
   a track.** Before b35 was published, App content showed 10 actioned
   declarations, none for FGS, and Policy status said "No issues found". Both
   the API and the console looked like dead ends.
2. **The API cannot create it, and the console API is gone.** `androidpublisher`
   has no declaration endpoint; the undocumented console RPC used by some
   projects (`playconsoleapps-pa.clients6.google.com/v1/apps/<appId>/foregroundServiceTypes:save`)
   answers **404** now, as do its GET variants — do not build tooling on it.
3. **The console's release flow does not enforce the gate.** Uploading the same
   AAB through *Internal testing → Create release* validated with no FGS error
   and published normally; only the API commit refuses. That may be a
   console/API drift, so treat the console path as the release path when the
   API is blocked, and expect to file the declaration afterwards.
4. **Publishing is what surfaces the form.** Immediately after b35 went live,
   App content showed *"1 declaration needs attention — Foreground service
   permissions — Declaration overdue"* listing both permissions.
5. **The form wants a demo video per type.** Selecting a use case — *Media
   playback* under media playback, *Background audio input* under microphone —
   reveals a required **Video link** field for that type. The declaration cannot
   be saved without two links to recordings that show a user triggering each
   background behaviour. Budget for recording them before a release, not after.

Runbook consequence: if the commit 403s, publish through the console to unblock
the release, then complete the declaration (two screen recordings: audio
continuing while backgrounded/locked, and a speaking take still recording with
the screen off). Once it is saved, `scripts/upload.mjs android` works again.

**Recurred on 3.15.0 (b36), 2026-12-11 — and the console path still works.**
The declaration was still unfiled a day after b35, so `edits:commit` answered the
same 403 while the AAB itself uploaded fine (`Uploaded bundle versionCode 36`).
The console flow again accepted the identical AAB with no FGS error: only a
benign "no deobfuscation file" warning, then *Save and publish* → *Available to
internal testers*. The console release is done **through the Brave MCP browser**
(the user's Play Console session is signed in there — see § 10 "Agent operation
rules"), in this order:

1. **Test and release → Testing → Internal testing → Create new release.**
2. **Upload** the signed AAB. `upload_file` only accepts paths under the MCP
   server's own `os.tmpdir()` (e.g. `/var/folders/…/T/`), so copy the artifact
   there first; a path under `/tmp` or in the repo is rejected as "not within
   any of the configured workspace roots". The console also does **not** offer
   the bundle in *Add from library* when it was uploaded through an API edit
   session, so upload from disk.
3. Leave *Include app versions from your previous release* empty, keep the
   suggested release name (`36 (3.15.0)`), fill the release notes for `en-US`,
   then **Next → Save and publish** (confirm the "Publish change on Google
   Play?" dialog).
4. Verify the track summary shows `Latest release: 36 (3.15.0)` and *Available
   to internal testers*, then record the consumed number (`record-build.mjs`).

Do not retry the API commit until the declaration is actually saved; the 403 is
the declaration, not the bundle.

**Still unfiled on 3.18.0 (b41), 2026-12-13.** The API again uploaded the
bundle (`Uploaded bundle versionCode 41`) and failed only at `Committing edit…`
with the same 403; the console published `41 (3.18.0)` with the benign warning
alone (uploaded from disk — the bundle was not offered under *Add from
library*). The declaration remains the action that unblocks the API path — two
demo videos (audio continuing while backgrounded/locked, and a speaking take
still recording with the screen off) are still needed. The same recurrence was
seen on 3.17.0 (b40) and 3.16.2 (b39).

**Recurred again on 3.16.0 (b37), 2026-12-11**, with one extra wrinkle worth
knowing: the first API attempt uploaded the bundle and then failed at the track
step with `Play API 503: The service is currently unavailable` (transient
Google-side). The retry uploaded the same AAB again cleanly and only then hit
the same foreground-service 403 at `Committing edit…`, after which the console
flow above published `37 (3.16.0)` with no FGS error. So a 503 is not the
declaration — just retry the same command once; a 403 at commit is.

---

## 6. Chrome Web Store (extension)

**Store record:** item ID `cbkhenammkocfidciagbbibkleoenbej` · publisher
`longjiang2005` · full listing/packaging details in [SPEC-074](../specs/074-chrome-web-store-deployment.md).

### 6.1 Build (auto-bumps version)

```bash
node apps/chrome-extension/build.mjs --store
```

**`--store` is required for anything uploaded.** It injects `LOG_LEVEL=1`
(errors only) and minifies the bundles; without it the build is the verbose,
readable dev build and store users would get the `[SYNC]`/`[PUSH]`/`[CUE]`
console trail (see ARCH-019 § build settings and SPEC-074 § Packaging). Only the
store build goes into the ZIP — rebuild dev afterwards if you want to keep
debugging the unpacked copy.

Every source change rebuilds `dist/` and bumps the **4th** version component
in `manifest.json` (`MAJOR.MINOR.PATCH.BUILD`, SPEC-076). `content.css`,
`popup.html`, `popup.css`, `_locales/`, and `icons/` are not bundled — changes
to those need a new ZIP + resubmit but no build step.

### 6.2 Package

```bash
VERSION=$(node -p "require('./apps/chrome-extension/manifest.json').version")
rm -rf /tmp/lp-ext-pkg && mkdir -p /tmp/lp-ext-pkg
cp -R apps/chrome-extension/{manifest.json,src,dist,_locales,icons,fonts} /tmp/lp-ext-pkg/
cd /tmp/lp-ext-pkg && rm -rf src/content.js   # legacy dead file
zip -r -X /tmp/language-player-extension-v$VERSION.zip . -x "*.DS_Store"
```

**`fonts/` is required** (added 2026-12-09 to this list): every `dist/*.css`
resolves `@font-face` to `<root>/fonts/LPPhonetic-Regular.woff2`, the manifest
lists it in `web_accessible_resources`, and the SIL OFL licence file ships with
it. Copying only the five directories above produced a ZIP that installed and
loaded but silently lost the phonetic font for rare Han codepoints. Before
uploading, check that every path the manifest references is in the ZIP:

```bash
unzip -l /tmp/language-player-extension-v$VERSION.zip | grep -E "manifest.json|fonts/"
```

### 6.3 Upload & publish (browserless API, since 2026-08-16)

The Chrome Web Store API v2 (`node scripts/upload.mjs chrome …`) uploads the
ZIP and submits for review without the dashboard. One-time prerequisites:

1. **Enable the Chrome Web Store API** in the Google Cloud project
   (`chromewebstore.googleapis.com`; project `611434067` for the
   zh-zerotohero service account). **✅ verified 2026-08-16** — the status
   call below authenticated and returned the item without a 403.
2. **Link the service account** in the Web Store Developer Dashboard →
   **Settings** → **Service account** (only one service account per
   publisher). **✅ done 2026-08-16** — linked
   `lp-play-billing-2@zh-zerotohero.iam.gserviceaccount.com` (same key as
   Play, `LP_PLAY_SERVICE_ACCOUNT_JSON`). The dashboard UI path is the
   top-right **Settings** gear → **Service account** (verified 2026-08-16);
   the earlier "Account → Service account" label was from the old dashboard
   and no longer exists in the sidebar.
3. Credentials/IDs live in `scripts/.env.upload` (gitignored):
   `LP_CWS_SERVICE_ACCOUNT_JSON` (defaults to the Play key),
   `LP_CWS_PUBLISHER_ID` (default `650ad6b1-a9d4-43b6-9ff5-a8ae11ada6ad`),
   `LP_CWS_ITEM_ID` (default `cbkhenammkocfidciagbbibkleoenbej`).

```bash
# Read-only status check (auth + item access)
node scripts/upload.mjs chrome status

# Upload the new ZIP and submit for review
node scripts/upload.mjs chrome /tmp/language-player-extension-v$VERSION.zip --publish
```

**Limitation:** the API cannot edit listing text (Summary / Detailed
description), screenshots, or promo assets — those remain dashboard-only.
Update them in the dashboard before submitting when the listing copy changes.

**Dashboard fallback** (if the API is not set up):

1. Go to <https://chrome.google.com/webstore/devconsole>.
2. Select the item (`cbkhenammkocfidciagbbibkleoenbej`).
3. **Package** → upload the new ZIP.
4. Verify the new version is shown; update listing copy/assets if needed.
5. **Submit for review.**

> Publishing is gated by the Google identity verification (in progress as of
> SPEC-074) and at least one screenshot. First release only.

### 6.4 After upload

- Tag the release commit: `node scripts/tag-release.mjs --extension
  --no-build-tag` (`ext-v<manifest version>`, SPEC-076). **`--no-build-tag` is
  required here**: `PRODUCT_BUILD_NUMBER` is the iOS/Android build number, and
  without the flag the script also claims `v<product>-b<N>`, which no mobile
  artifact corresponds to and which then blocks the next mobile release with
  "Tag already exists — never reuse tags". (Hit on the 2026-12-09
  `ext-v1.0.110.269` release; that stray tag was deleted immediately, before any
  push.)
- Reload the unpacked dev copy in `chrome://extensions` and verify the new
  version number shows in `chrome://extensions` — the build suffix exists
  precisely so a stale/reloaded bundle is easy to spot.

---

## 7. Versioning & tags (SPEC-076)

| Surface | Version source | Release tag |
|---|---|---|
| Web + mobile (product) | `packages/shared/src/version.json` | `v<version>` for product releases |
| iOS + Android build number | `PRODUCT_BUILD_NUMBER` (shared, monotonic) | `v<version>-b<N>` before **every** store upload |
| Chrome extension | `apps/chrome-extension/manifest.json` (4-part) | `ext-v<manifest version>` |
| Flask backend | own repo (proposed `__version__` + `/api/version`) | tags in `zerotohero-python-server` repo |
| Web deploys | — | not tagged per deploy (Netlify deploy ID + git SHA) |

Consumed store build numbers are recorded in
`docs/versioning/build-ledger.md` — never reuse one, even after a rejection
or rollback.

---

## 8. Release order & rollback

### Order

1. **Flask backend first** — deploy API changes and verify
   `pythonvps.zerotohero.ca` (all clients depend on it; keep changes backward
   compatible so already-shipped apps keep working).
2. **Netlify web (v3)** and **Classic (v2)** — deploy and smoke-test the
   production domains.
3. **Mobile stores** — build with the production API URL, run the gate,
   upload, QA on TestFlight/internal testing, then submit/promote.
4. **Chrome extension** — package, upload, submit.

### Rollback

| Surface | Rollback |
|---|---|
| Netlify (either site) | Deploys tab → previous deploy → **Publish deploy** |
| Flask | `git checkout <previous-good-commit>` → restart gunicorn (never reset the checkout blindly) |
| iOS | TestFlight builds are per-build; if a release is live, upload a previous build or use App Store Connect release controls |
| Android | Pause the staged rollout, or unpublish and roll back to the previous AAB |
| Chrome extension | Dashboard → previous version → **Rollback** (if available) |

---

## 9. Quick command reference

```bash
# Web v3 (auto-deploy on push; local optional)
npx netlify deploy --build --prod

# Flask
ssh <vps> 'cd /home/dh_rqe96h/zerotohero-python && git pull && source venv/bin/activate && pip install -r requirements.txt && systemctl --user restart gunicorn'

# iOS upload (from repo root; env vars set; artifact is transient — delete tmp/release/ after success)
node scripts/upload.mjs ios tmp/release/LP3-<version>-export/LanguagePlayer3.ipa --dry-run

# Android upload (from repo root; env var set)
node scripts/upload.mjs android \
  apps/mobile/android/app/build/outputs/bundle/release/app-release.aab \
  --track internal --status completed --dry-run

# Chrome extension build + tag
node apps/chrome-extension/build.mjs
node scripts/tag-release.mjs --extension
```

---

## 10. Deployment gotchas (learned the hard way)

### iOS / Transporter

- **On Xcode 27 the archive reports `ARCHIVE FAILED` for a false positive in
  `expo-modules-jsi` — the archive is still complete, so export it.** Seen on
  3.16.0 (b37), 2026-12-11 (Xcode 27.2, `expo-modules-jsi` 57.0.4). The
  `[CP-User] Build ExpoModulesJSI xcframework` phase shells out to a nested
  `xcodebuild -quiet`; Xcode 27 prints
  `error: the following command failed with exit code 0 but produced no further
  output` for a `SwiftCompile` that actually succeeded, and the outer build
  treats that line as fatal ([expo#50482](https://github.com/expo/expo/issues/50482),
  fixed upstream in [expo#50587](https://github.com/expo/expo/pull/50587) /
  [#50483](https://github.com/expo/expo/pull/50483); upgrade
  `expo-modules-jsi` past 57.0.4 to drop it). Diagnose it before assuming a real
  failure: the log's only `error:` line is that one, `LanguagePlayer3.app` was
  built, code-signed and store-validated, and
  `tmp/release/<archive>.xcarchive` contains the app, `Frameworks/ExpoModulesJSI.framework`
  freshly built plus its `.dSYM`. Then run the normal
  `xcodebuild -exportArchive …` — it succeeds (`** EXPORT SUCCEEDED **`) and the
  IPA verifies and uploads normally. Do **not** burn a build number on a
  re-archive unless the export fails or the framework is missing.
- **Xcode 26 ships only a shim.** `xcrun iTMSTransporter` fails with OSStatus
  error `-10661` until the free **Transporter** app is installed (Mac App
  Store). The script prefers
  `/Applications/Transporter.app/Contents/itms/bin/iTMSTransporter` when
  present.
- **First run downloads its runtime.** Transporter pulls its Java/OSGi
  components into `~/Library/Caches/com.apple.amp.itmstransporter` on first
  use (allow a few minutes) and needs write access to the user's home
  directory — run it from a normal terminal or an unsandboxed agent, not a
  restricted sandbox.
- **Multi-provider Apple IDs fail with "Client configuration failed".** If
  the Apple ID belongs to more than one App Store Connect team, pass
  `-itc_provider <short-name>` (script: `--itc-provider` or
  `LP_APPLE_ITC_PROVIDER`). Find the short name with:
  `/Applications/Transporter.app/Contents/itms/bin/iTMSTransporter -m provider -u <id> -p <pass>`
  Language Player 3 uses `9CS9PCBX32`.
- **Only an app-specific password works** — the regular Apple Account
  password is rejected. Changing/resetting the primary password revokes all
  app-specific passwords. Keep them in the gitignored `scripts/.env.upload`
  (chmod 600) and never paste them into chat or terminal history; the script
  masks the password in its own error output.
- **TestFlight "Missing Compliance" prompt** is avoided by
  `ITSAppUsesNonExemptEncryption: false` in `app.config.js` (baked into
  Info.plist by prebuild). Builds uploaded without that key still prompt
  once — answer "None of the algorithms mentioned above" or re-upload a new
  build number.
- **Transporter needs an `.ipa`**, not the `.xcarchive`.
- **`Could not upload file` with `bytes transmitted: 0` right after "Creating
  reservations" is usually local resource pressure, not the IPA.** Seen on
  3.13.0 (b34), 2026-12-09: the upload ran while a concurrent `assembleDebug`
  Gradle build had the 8 GB machine at ~65 MB free RAM; Transporter created the
  reservation and then aborted the 29 MB transfer instantly with no ITMS
  detail. The identical command succeeded once the Gradle build finished (full
  29 MB transferred, `DBG-X: Returning 0`). Retry the same IPA before
  re-archiving, and keep a big concurrent build off the machine during an
  upload. The resumable state lives in
  `~/Library/Caches/com.apple.amp.itmstransporter/upload-tracking-files/<uuid>.upload.json`
  (`complete: false`, empty `etagByPartNumber`) when this happens.

### Android / Play API

- **Media uploads use a different base URL.** Bundle uploads go to
  `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/...`
  (note the `/upload/`). Using the normal API base makes Google try to parse
  the AAB as JSON: `400 Invalid JSON payload received. Unexpected token. PK…`.
  `scripts/upload.mjs` uses the correct URI.
- **The service account must have Release/Admin access.** A billing-only
  account fails on the first API call; verify before your first real upload
  (token mint + edit creation + track read all returned 200 in 2026-08-14).
  The key JSON is gitignored in both repos and should stay chmod 600.
- **versionCode must increase across ALL tracks** and is shared with iOS
  (`PRODUCT_BUILD_NUMBER`, SPEC-076). Never reuse a number, even after a
  rejection or rollback — record it in the ledger immediately.
- **A foreground-service 403 means "publish from the console, then declare".**
  `edits:commit` refuses a bundle whose manifest declares
  `FOREGROUND_SERVICE_*` without a declaration, while the console's own release
  flow accepts it, and the declaration form only appears *after* such a build is
  on a track. It then requires one demo video per declared type. Full sequence
  in § 5.5 — do not spend time hunting for an API, there is none.

### Chrome Web Store

- **After a rejection, the API publish may fail with `400 INVALID_ITEM_METADATA`**
  ("Your submission does not meet the requirements to be published in the
  store. Check the Developer Dashboard for steps to resolve."). This is a
  listing-metadata problem, not a ZIP problem — the upload succeeds
  (`crxVersion` bumps) but `items.publish` validates the store listing. The
  most common trigger: the manifest's permission set changed (added/removed)
  but the dashboard **Privacy practices** tab still holds stale permission
  justifications. Every requested permission needs a justification; a
  permission removed from the manifest leaves an orphaned justification that
  blocks publishing until removed/re-saved in the dashboard. The API cannot
  read or write listing/privacy metadata — the specific reason is only visible
  in the dashboard Edit page (see the `error.details[].Help` link). Fix the
  Privacy tab, then re-run `node scripts/upload.mjs chrome <zip> --publish`
  on the same ZIP (no re-upload needed, but re-uploading is harmless).
- **`tag-release.mjs --extension` fails when the shared build tag
  (`v<version>-b<N>`) already exists** — the script unconditionally creates
  the build tag even for extension-only releases, and `v3.2.2-b7` was already
  consumed by a mobile release. For extension-only releases, create the tag
  directly: `git tag ext-v<manifest version>` at the release commit.
- **`BROAD_HOST_USAGE` on publish is a non-blocking warning**, not a
  rejection: "Your item is requesting broad host permissions which may require
  an in-depth review." The extension legitimately needs `http://*/*`,
  `https://*/*` to intercept subtitles across streaming sites; expect a slower
  review, not a failure.

### Both stores / general

- **Run the version gate before uploading** (`verify-version.mjs`), tag
  `v<version>-b<N>` **before** the upload, and record the ledger entry right
  after — even if the build is later rejected.
- **Store processing is not instant.** iOS builds appear in TestFlight a few
  minutes after upload; Play internal builds may take a few minutes to become
  installable.
- **The AAB/IPA must embed the production API URL** and never
  `localhost`/`127.0.0.1` — check before upload (SPEC-048 § 3.2, SPEC-067 § 3.6).

### Agent operation rules (added 2026-12-11)

These are instructions for an AI coding agent running this runbook, not for a
human operator.

- **Never let one blocked platform stall a multi-platform release.** When the
  request covers several platforms (e.g. iOS and Android) and one of them hits a
  block — a store gate, a missing credential, or a step that only exists in a
  vendor UI — complete every other platform end to end first (build, verify,
  upload, record the ledger entry), then report the block with the exact action
  needed to clear it. Do not stop and wait for an answer while unblocked work
  remains; the user can answer while the other platform is being shipped.
- **Finish browser-only store steps with the Brave MCP browser; do not hand them
  back to the user as instructions.** The Brave MCP browser is signed in to the
  user's App Store Connect and Google Play Console sessions. Both consoles use
  the account **`longjiang2005@gmail.com`** — never switch to the other Google
  accounts on this machine. The Play Console lives at **`u/1`**
  (`.../console/u/1/developers`); `u/0` is a different Google account and lands
  on the developer-account signup page. Typical steps that need it: publishing a Play
  release when `edits:commit` is gated (§ 5.5), uploading a listing image, or
  answering a console-only declaration. Use the Play Console paths in § 5.5 /
  SPEC-067 (§ 10's console paths were re-verified there, 2026-12-11).
- **The MCP upload is restricted to the MCP server's temp dir.** `upload_file`
  rejects any path outside the MCP server's `os.tmpdir()` (on this Mac
  `/var/folders/<…>/T/`) with *"not within any of the configured workspace
  roots"* — copy the artifact there first. A copy under `/tmp` (canonical
  `/private/tmp`) or inside the repo is still rejected.
- **Keep the release ledger honest about how a build shipped.** A build
  published from the console is as consumed as an API upload; record it with
  `record-build.mjs` and note the console path in the store record, so the next
  agent does not mistake an API 403 for a failed release.

## 11. Netlify — Admin (`apps/admin`)

### 11.1 Site & domains

- Source: `apps/admin` (monorepo). Feature spec: SPEC-060.
- Netlify site **`language-player-admin`** →
  **`https://language-player-admin.netlify.app`**.
  The preferred name `lp-admin.netlify.app` is already registered to a
  **different** Netlify account, so the name follows the
  `language-player.netlify.app` convention instead.
- **The repo root `netlify.toml` is the trap.** It builds the public web app
  (`--filter=@langplayer/web`, publish `apps/web/.next`) and belongs to the
  `language-player` site. Any build for *this* site that resolves its base to
  the repo root reads that file and **deploys the web app here instead** — which
  happened repeatedly while setting the site up. `/api/auth/providers` is the
  fast way to tell the two apart: the web app exposes two providers
  (`credentials` **and** `link-token`), the console exposes only `credentials`.
- The console is server-rendered — NextAuth runs on the server — so it needs
  `@netlify/plugin-nextjs`, exactly like `apps/web`.

### 11.2 Build & config (committed in `apps/admin/netlify.toml`)

```toml
[build]
  command = "cd ../.. && npm install && npx turbo build --filter=@langplayer/admin"
  publish = ".next"

[build.environment]
  NODE_VERSION = "22"

[[plugins]]
  package = "@netlify/plugin-nextjs"
```

npm workspaces hoist `node_modules` to the repo root, so the command walks back
up. `publish` resolves from the **base directory**, not the repo root, which is
why it is `.next` rather than `apps/admin/.next`.

### 11.3 Environment variables

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://pythonvps.zerotohero.ca` |
| `AUTH_URL` | `https://language-player-admin.netlify.app` |
| `AUTH_SECRET` | random ≥ 32 chars, stored as a Netlify **secret** |
| `AUTH_TRUST_HOST` | `true` — NextAuth sits behind Netlify's proxy |

`NEXT_PUBLIC_API_URL` is inlined at **build** time, so its scope must include
`builds` and changing it needs a **redeploy**, not a function restart.

With `AUTH_URL` on HTTPS, the admin app's Auth.js cookies are
`__Secure-lp-admin.session-token`, `__Host-lp-admin.csrf-token`, and
`__Secure-lp-admin.callback-url` (locally, `lp-admin.*` without the prefixes).
They are deliberately distinct from `apps/web`'s `authjs.*` cookies so the two
apps never overwrite each other's session in a shared cookie jar
(SPEC-060 § "Session cookies are namespaced").

### 11.4 Backend CORS prerequisite

`zerotohero-python-server/app.py` must list
`https://language-player-admin.netlify.app` among its CORS origins (added
2026-09-25). Login itself is unaffected — NextAuth calls Flask **server-side** —
so when this is missing, **sign-in appears to succeed and then every admin API
call fails with a CORS error**. Deploy the Flask change to the VPS before
treating such an error as a frontend bug (SPEC-060 § "Flask CORS must allow the
admin origin").

**A 502/504 also looks like a CORS error.** Cloudflare (or any gateway)
generates those responses before Flask runs, so they carry no
`Access-Control-Allow-Origin` header and the browser reports the request as
CORS-blocked even when `app.py` is correct. Check the actual status in the
Network tab: a 502 is a gateway/origin failure — for the admin console this
was a long `/admin/channels/add` request (50 serial transcript downloads)
outliving the proxy timeout, not a missing origin. The two-phase import's add
phase therefore uses 25-id pages (SPEC-099 § `/content/import`).

### 11.5 Deploy

**Deploy from a directory outside the repo.** A CLI deploy run from inside the
monorepo resolves its base to the git root and picks up the root
`netlify.toml`, which builds the web app (§ 11.1). Neither `--filter
@langplayer/admin` nor the site's `base` setting changes that for CLI deploys.
The layout that works puts the config and a symlink outside the repo:

```bash
mkdir -p /tmp/lp-admin-deploy/apps
ln -sfn /Users/longjiang/Projects/language-player/apps/admin \
        /tmp/lp-admin-deploy/apps/admin
cat > /tmp/lp-admin-deploy/netlify.toml <<'EOF'
[build]
  command = "cd /Users/longjiang/Projects/language-player && npm install && npx turbo build --filter=@langplayer/admin"
  publish = "apps/admin/.next"

[build.environment]
  NODE_VERSION = "22"

[[plugins]]
  package = "@netlify/plugin-nextjs"
EOF

cd /tmp/lp-admin-deploy && nvm use 22
npx netlify link --id 5b05fa26-63d1-4105-a9a6-1bab15408fb8   # once
npx netlify deploy --build --prod
```

Three details are easy to get wrong:

- `publish` must be **relative** to the deploy directory and must resolve
  through the symlink (`apps/admin/.next`). Netlify joins an absolute `publish`
  onto the base directory, yielding
  `/private/tmp/lp-admin-deploy/Users/longjiang/...` and failing with
  "Your publish directory was not found".
- The site's `base` must be **empty** for this path. With `base: apps/admin` the
  CLI looks for `<deploy-dir>/apps/admin`, which does not exist, and fails with
  "Base directory does not exist".
- `netlify link` is required. With no `.netlify/state.json`, `@netlify/build`
  fails with `Failed retrieving site data for site <name>: Not Found` even
  though the site exists and is healthy (passing `--site` does not fix it).

**Preferred long-term setup** — removes the outside-the-repo scaffold: commit
and **push** `apps/admin/netlify.toml`, set the site's base directory to
`apps/admin`, and re-enable automatic builds. A push then deploys the console
from Netlify's own builders. Until that file exists in the repo, automatic
builds on this site are deliberately **stopped** (`stop_builds: true`), because
a push-triggered build would otherwise deploy the web app to this URL.

### 11.6 Verify

```bash
# /login renders, and / bounces an unauthenticated visitor to it
curl -sSI https://language-player-admin.netlify.app/login | head -5
curl -sS -o /dev/null -w "%{http_code}\n" https://language-player-admin.netlify.app/
```

Then log in for real and confirm the browser console shows **no CORS error** on
the first `/admin/users/search` call — that is the step § 11.4 can silently
break.

### 11.7 Verified manual admin-only release (2026-12-25 UTC)

The admin site now has base `apps/admin` and automatic builds enabled. Do **not** push the whole monorepo solely to publish the admin frontend, since that can also trigger the public web deployment. Netlify CLI 27.1.1 + Next runtime 5.16.13 exposed a packaging discrepancy: the old symlink scaffold uploaded a 502ing draft (Lambda module path mismatch), and using the workspace filter on a physical copy doubled `apps/admin` in the function bundler. A physical staging archive with the tested dependency tree (APFS clone) worked using the following two-step packaging and publication. Keep production untouched until the draft passes checks.

1. Extract the exact reviewed Git commit to a private temporary physical directory (git archive, not a symlink); clone the installed root node_modules using APFS `cp -cR` on the same volume. Keep the repository itself unchanged. In the temporary root package.json only, remove the workspaces field so Netlify does not prompt for or prefix a workspace. Link the root stage to the exact admin site ID. Stage-only admin netlify.toml uses `command = "../../node_modules/.bin/next build"`, `publish = ".next"`, and the Next runtime plugin. No npm install is necessary; it can otherwise prune extraneous local test dependencies and rewrite the lockfile.
2. Run the Netlify CLI directly using Node 22, with the production build context and no workspace filter. The runtime plugin generates `apps/admin/.netlify/static`, `functions` (manifest and ZIP with root handler and `apps/admin/.netlify/dist/run/handlers/request-context.cjs`), and `edge-functions-dist`. The CLI's first upload may miss these generated assets because it looks at the stage root. Copy the three generated directories to the stage root `.netlify/` (replace only the temporary generated copies for a new build). Then `netlify deploy --no-build --site 5b05fa26-63d1-4105-a9a6-1bab15408fb8 --dir .netlify/static`. This draft should upload static files, one server function and the edge function. Never publish a draft with missing assets or a 502.
3. Check the exact draft's /login HTTP 200, /transactions and /analytics unauthenticated 302 to /login, /api/auth/providers returns only credentials. Publish the verified ready deploy with `netlify api restoreSiteDeploy --data '{"site_id":"5b05fa26-63d1-4105-a9a6-1bab15408fb8","deploy_id":"<verified-draft-id>"}'`; confirm getSite published_deploy ID, then repeat the same HTTP checks on production. This publishes the same verified artifact, rather than rebuilding. Dec 25 production admin deployment `6b2e0eb16f2aa1a14cd0088b` (source `c260a33c0`) passed all four checks. Public web and mobile untouched; no Git push required.

### 11.8 Verified isolated SPEC-156 web and admin release (2026-12-28 UTC)

This release intentionally excluded study-time collection (SPEC-157) and other
unpublished master changes. The backend renamed the old video-feedback table
and introduced private feedback reports/issues first; the verified hardened
Flask revision was `2a31dce71808c031ecd9865f73d07451141eeacd` before either
frontend was published.

| Surface | Exact isolated source revision | Published Netlify deploy ID | Prior published deploy / rollback ID |
|---|---|---|---|
| Admin | `4bc95abcb8c0520d8dc0a667fcead643a9718022` | `6b31c8018ba7de70ae577919` | `6b2e1c8872f341212b392f78` (`87cf52a43bb10b555c59498b12bb6d1656373cd7`) |
| Web | `e10ae51a680daea96d21e46daa3ac6a7daa4b562` | `6b31c787e8ef8a3a94598ce8` | `6b31af37053852fb2a2d4176` (`6374409dc1c9b69478a9fa593dd53f4845385ce1`) |

Each release was based on the **live** published source, not the newest main
checkout, with only the matching SPEC-156 frontend, shared feedback module,
and locale keys from the feature commit. Both exact source archives passed
their own typecheck and nine focused tests. The admin build/draft was verified
and promoted first, followed by the web draft; no Git push, native or extension
release occurred.

**Additional isolation lessons:** stage in a physical directory outside any
parent monorepo/lockfile. Clone the exact installed dependency tree including
nested workspace dependencies required by the lockfile (e.g.
`packages/utils/node_modules` for the locked xmldom version), and verify archive
source hashes. An initial upload can have zero server functions even when
Next and runtime plugin builds succeeded; discard such a draft. The CLI's
prebuilt function manifest has a two-minute cache lifetime. Copy the three
admin artifact directories promptly; if the cache expired, a stage-only
manifest timestamp may be refreshed *only* after checking the exact already
built ZIP bytes/hash and paths. Never modify the function ZIP to make a draft
pass. The no-build admin upload can accidentally read the root web
`netlify.toml`; stage-only root config must instead retain the generated
admin image redirects and static cache header (three redirects, one header).
The web deploy retained eight redirects and one header. Each final draft
contained one server and one edge function and passed real HTTP checks before
publishing the same artifact via `restoreSiteDeploy`.

Public production checks: admin `/login` and credentials-only auth provider
200; unauthed `/transactions`, `/analytics`, and `/support-feedback` redirect
302 to login. Web landing, `/support`, Explore, auth provider, Flask proxy
root, and extension-to-web handoff 200; guest feedback sign-in guidance
present; unauthenticated submission denied 401; Classic-only route preserved
307 to V2. Published deploy IDs checked after promotion. Rollback: restore the
prior exact deploy above, after confirming it is the intended live predecessor.

Signed-in admin end-to-end verification also succeeded: legacy video feedback
still displayed the preserved 19 rows (15 grouped suggestions from 16 rows,
plus three reports). Both new lists initially showed empty state; an
owner-approved real external feature request was captured and linked privately,
and the canonical issue showed one report, Normal priority and Needs triage.
The actual customer correspondence and identifiers are deliberately omitted.
For the database/Flask sequence and verification scope see
[SPEC-156 § 9](../specs/156-feedback-intake-and-support-triage.md#9-production-rollout-and-end-to-end-verification-2026-12-28-utc).


### 11.9 Study Time backend and privacy-only production release (2026-12-28 UTC)

Flask `543778058a0b66a5cc95e98e65cb3af1d5083646` includes SPEC-157
and SPEC-158, with the previous feedback and settings behavior preserved.
Migrations 002 and 003 are present; reset tombstones protect against
stale offline interval uploads. Collection and measured reset enabled for
compatible authenticated clients only after the 18-locale notice was
published. Classic progress and time remain separate.

| Surface | Verified source | Published deploy | Prior deploy |
|---|---|---|---|
| Web privacy notice only | `98ae7ef6eb34ef4d176e259eb1313f1c50db0e3d` | `6b31fa8dd5c625dbec541e07` | `6b31c787e8ef8a3a94598ce8` |

Policy-only build used the existing live web source plus the 20-document
change set, not newer master features. Preserve root and nested installed
workspace dependencies in an isolated physical stage; use direct Next
build (avoid npm install or Turbo with the removed workspace selector).
Keep the generated eight redirects and one header, normalize absolute
base/publish paths for no-build draft upload. Verify every localized
rendered policy, current routes and the exact published deploy before
enabling collection. For detailed schema and authenticated read-only
verification, see SPEC-157 §13. Do not roll back Flask to its old writer
after enabling reset; disable collection/reset while retaining schema.
