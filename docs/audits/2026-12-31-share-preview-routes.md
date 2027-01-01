# SPEC-164 initial route inventory

All page files in the active web route tree, before metadata replacement. Pair routes use shared localized labels, help uses localized article title and summary, public media detail uses only verified public snapshot entries. Private/mixed resource paths receive no explicit social tags. Local crawler and cost checks tracked separately.

| Route | Prior initial title | Preview policy | New title/description source |
|---|---|---|---|
| /auth/confirm | Confirm Email | plain | Visible localized feature title; generic private fallback |
| /auth/verified | Email Verified | plain | Visible localized feature title; generic private fallback |
| /docs/[...slug] | Not Found | per article | Visible localized feature title; generic private fallback |
| /docs | Documentation | compact | Visible localized feature title; generic private fallback |
| /forgot-password | Forgot Password | plain | Visible localized feature title; generic private fallback |
| /get-apps | Language Player on every device | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /go-pro-error | Payment Issue | plain | Visible localized feature title; generic private fallback |
| /go-pro-success | Payment Successful | plain | Visible localized feature title; generic private fallback |
| /language-select | Choose Your Language | plain | Visible localized feature title; generic private fallback |
| /login | Login | plain | Visible localized feature title; generic private fallback |
| /logout | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| / | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /password-reset | Reset Password | plain | Visible localized feature title; generic private fallback |
| /register | Create Account | plain | Visible localized feature title; generic private fallback |
| /support | Language Player Support | compact | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/about | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/ai-chat/[conversationId] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/ai-chat/new | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/ai-chat | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/channel/[channelId] | Inherited root (or client title) | verified catalogue only | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/channels | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/dashboard | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/design | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/dictionary/entry/[dictionaryId]/[entryId] | Dictionary Entry | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/dictionary | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/dictionary/word/[word] | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/epub | EPUB Reader | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/explore | Explore | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/go-pro | Go Pro | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/grammar/[id] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/grammar | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/image-reader | Image Reader | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/learning-path | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/level-setup | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/level-test | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/liked-videos | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/live-tv | Live TV | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/local-media | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/my-channels | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/playlists/[playlistId] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/playlists | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/profile | Profile | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/reader | Reader | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/review | Review | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/saved-source | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/saved-words | Saved Words | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/search | Inherited root (or client title) | compact | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/dashboard | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/display | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings | Settings | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/playback | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/review | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/search | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/settings/speech | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/study-time | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tasks/[bookId]/[unitId]/[lessonId]/[taskId] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tasks/[bookId] | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tasks | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tokenizer | Tokenizer | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tv-shows/[id] | Inherited root (or client title) | verified catalogue only | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/tv-shows | TV Shows | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/watch/[videoId] | Inherited root (or client title) | verified catalogue only | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/watch-history | Watch History | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/web-reader | Web Reader | plain | Visible localized feature title; generic private fallback |
| /[l1]/[l2]/word-list | Inherited root (or client title) | illustrated (eligible only) | Visible localized feature title; generic private fallback |
| /index | Inherited root (or client title) | plain | Visible localized feature title; generic private fallback |

## Local verification (2026-12-31)

- Crawler HTML from existing localhost, no server restart: homepage brand, Spanish Explore and TV Shows galleries, Spanish word detail, Russian Learning Path (app and help guide), image-free Support, plain Privacy Policy, signed-out Review redirect to plain Login, private note query plain, known Spanish public video original thumbnail, unknown video plain. All returned HTTP 200 following existing redirects.
- Brand and seven sampled feature/gallery JPEGs returned 200, correct image content type, no Set-Cookie. Local Next dev uses max-age=0; Netlify immutable CDN headers are configured but not measured. Legacy /og arbitrary query redirected to the single static brand JPEG; curl followed it to HTTP 200.
- 40 local curated source images seeded; second cache-only pass: 40 hits, zero HTTP requests, 0 failures, about 1.1 MB source cache. Unchanged second static export: zero render or upstream requests. 1,197 manifest mappings point to 1,029 immutable files (~28 MB total). No L1 multiplication. All four Spanish gallery JPEGs are under 110 KiB.
- Native share action on iOS and Android uses the existing language-pair watch URL. No new endpoint, auth bypass or runtime gallery fetch.
- 36 focused tests passed, including Next's actual matcher against every shipped static file; workspace typecheck (7/7), changed-file lint, documentation safety check passed.
- Release gate outstanding: isolated web build needs owner permission; actual deployed Netlify cost, cache hit/miss and p75 comparison not tested or claimed. No deploy authorized.
