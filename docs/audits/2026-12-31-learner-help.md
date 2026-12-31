# Learner help review, 31 December 2026

The review covers the 38 English guides under `packages/docs/content` and the
extension’s five topics. The directory also lists the separately published
privacy policy. The policy and translations are outside this editing pass.

## Where to find help

This inventory covers the 67 Next page files and 66 Expo screen files at
`ffa7e8bb8`. The table omits the web language pair and native tab prefixes.
A name covers both platforms unless qualified. A slash in a route denotes
a nested screen. The article column gives the path after `/docs/`.

**Header** means a new question-mark action in the current screen. The
public web header and standalone app forms also offer this control.
**Dialog** means an in-place action inside the foreground panel. On web,
the article opens in a separate tab with the current interface language.
In the app, Close returns to the same task. Feature eligibility, sign-in,
subscription checks and language restrictions are unchanged.

| Screen or route | Entry or reason for keeping the existing behavior | Article |
| --- | --- | --- |
| Web landing `/`, `/index` alias | Existing localized footer links for the launch page. Header on the legacy landing page. The alias redirects. | Directory, Support or `getting-started` |
| Web pair root, native root `index`, web `logout` | Redirects or loading indicators. Use the destination’s entry. | — |
| `login`, `forgot-password`, `password-reset` | Header or form, including signed-out users | `account/login` |
| `register`, web `auth/confirm`, `auth/verified`, app `verify-email` | Header or form | `account/registration` |
| Web `language-select`, app `select-language`, language switcher | Header or picker dialog beside X. Fullscreen app picker uses its welcome row. | `general/language-switcher` |
| `level-setup`, `profile`, app Me index, `delete-account` | Header or form. Level and account removal are separate sections. | `account/profile` |
| `go-pro`, `go-pro-error`, `go-pro-success` | Header or payment result, retain contact and return actions | `account/subscription` |
| Web `get-apps` | Header for first steps after installing | `getting-started` |
| `dashboard` | Header, including empty panels | `general/dashboard` |
| Web `explore`, app Media index | Header | `media/explore` |
| `live-tv` | Header | `media/live-tv` |
| `tv-shows`, `tv-shows/[id]` | Header | `media/tv-shows` |
| `channels`, `channel/[channelId]`, `my-channels` | Header | `media/channels` |
| `search` | Header, including empty results | `media/search` |
| `local-media` | Header | `media/local-media` |
| `watch/[videoId]` | Header. Exit full screen to reach app navigation. | `media/video-player` |
| `watch-history` | Header | `media/watch-history` |
| `playlists`, `playlists/[playlistId]`, `liked-videos` | Header, including the favorites workflow | `media/playlists` |
| Web `reader`, app Reading index | Header | `reading/reader` |
| `web-reader`, `image-reader` | Header | `reading/web-reader`, `reading/image-reader` |
| `epub` shelf, ebook and PDF | Header, also available from the reader’s reveal control | `reading/epub` |
| Reader voice and speed | Dialog beside the voice title | `reading/read-aloud` |
| Web `dictionary`, `dictionary/entry/[dictionaryId]/[entryId]`, `dictionary/word/[word]`, app Study index, `word/[entryId]` | Header | `vocab/dictionary` |
| Popup dictionary on any task | Dialog in the word header | `vocab/popup-dictionary` |
| Example playback and advanced subtitle search | Dialog beside the video title or filters | `vocab/subs-search`, `media/subs-search` |
| `grammar`, `grammar/[id]` | Header when the language offers grammar | `vocab/grammar` |
| `word-list` | Header | `vocab/word-list` |
| `level-test` | Header, including past scores | `vocab/level-test` |
| `learning-path` | Header for both HSK scales and other languages | `vocab/learning-path` |
| `study-time` | Header | `vocab/study-time` |
| `review` | Header, including no cards due | `vocab/review` |
| `saved-words`, web `saved-source` | Header, including unresolved source links | `vocab/saved-words` |
| `ai-chat`, `ai-chat/new`, `ai-chat/[conversationId]` | Header, including the access prompt | `vocab/ai-chat` |
| `tasks`, `tasks/[bookId]`, `tasks/[bookId]/[unitId]/[lessonId]/[taskId]` | Header. Keep the exercise’s own hints and Help mode. | `vocab/tasks` |
| `settings`, `settings/display`, `settings/playback`, `settings/review`, `settings/speech`, app `settings/analytics` | Dialog follows the selected pane, including deep links | `general/settings` |
| `settings/dashboard`, `settings/search` | Dialog | `general/dashboard`, `media/subs-search` |
| App `offline-dictionaries`, `settings/network`, `settings/sync-status`, offline pane | Header or dialog | `account/settings` |
| Web `about`, app About, account menu | Keep existing About links and user-menu Support. No duplicate Docs row. | Directory and Support |
| `support`, `docs`, web `docs/[...slug]`, app Docs article parameter | Keep existing directory, search, article list, feedback and Ask AI where offered. No self-link. | Selected article |
| Web `design`, `tokenizer`, app `design-workbench`, `tokenizer-test`, `tokenizer-language-card`, `pdf-spike` | Development tools or supporting code outside learner navigation | — |
| Extension first language selection and unavailable page | First-run Docs button or local reader from the account menu while the page cannot host the dialog | Watching Videos includes language setup |
| Extension side panel, watching and reading | Existing account menu → Docs. Start with the active panel’s topic. | Watching Videos or Reading Web Pages |
| Extension settings, profile, sign-in and other platforms | Keep the searchable topic list in Docs and existing feedback and app links. | Adjusting Settings, Managing Your Account, Language Player elsewhere |

## Evidence and limits

- The existing Next.js server on port 3000 ran the main checkout at
  `ffa7e8bb8` with its local edits. Desktop and narrow browser checks included
  Study, Learning Path, the Chinese HSK buttons, the hamburger and account
  menus, and opening the original guide from the directory. Narrow checks
  included media lists, local media, readers, Dictionary, Grammar, Word List,
  Level Test, Study Time, Tasks and the AI Chat gate.
- The isolated branch did not replace the running server. A Chromium fixture
  combined the existing header and CSS with the branch’s rendered shortcut,
  directory and Learning Path markup. Clicking the shortcut and the directory
  entry opened the article at widths 320, 390, 768 and 1280. All 39 entries
  appeared and there was no horizontal overflow. This excludes live Next
  hydration, real fonts, unrelated images and authenticated web interactions.
- Physical iPad 10, installed development app 3.30.3 (66), English interface,
  Spanish study, dark theme. Appium used this branch’s Metro. Checked account
  → Support → Getting Started → Explore, Study → Learning Path → help,
  and Settings → Display → help → Close. The Spanish path had hour ranges
  and no Chinese scale. The native menu and guide used the map symbol.
- Physical iPhone 15 Pro Max, retained Debug artifact 69 at `e96b4348` with
  this branch’s Metro, Chinese interface and Spanish study. Dashboard opened
  the missing article in English. The hamburger → Explore → help opened the
  existing Chinese guide. Retested safe area placement and Close on the phone.
- The unpacked extension ran in a temporary offline Chromium profile. Opened
  the built side-panel page, selected Docs before setup, chose a language
  pair, and opened Docs from the signed-out menu. Checked the five topics
  at 365 and 1080 pixels, search by a visible control, Escape and Close.
  A local article fixture received the Reading and Watching topic messages
  through the extension’s page bridge. The matching guide opened each time.
  Verified that the frame exposes the dialog while visible and hides it
  after Close. No live provider, translation service or signed-in extension
  account was used.
- Component and source checks cover the other rows. Tests render all English
  guides on web and through native Markdown with iOS and Android host shims.
  Tests check article paths, existing translations, localized links, icons,
  titles, search, controls and compact layout behavior. No Android device was
  attached. Android menu rendering, light mode on hardware, device rotation,
  screen readers, cold airplane-mode startup and every language, subscription
  and sign-in combination remain unverified on devices. No purchases,
  deletion, form submissions or changes to account preferences were tested.

## Consistency checks

The English source has 631 UI references (342 distinct keys), 411 inline
icon references (135 identifiers) and 142 links to existing guides. All
141 original links remain. The extension’s 12 English body messages use
34 label references and six inline icons. Compared to the starting commit,
all 17 other catalogs on each platform, all embedded non-English sections,
the policy source, its English JSON entry and its 19 embedded copies match.

## Decisions and follow-up

[SPEC-162](../specs/162-user-facing-help-writing.md) and
[ARCH-008](../arch/008-docs-i18n-pipeline.md) now describe control markers,
contextual access and fallback. The user-menu Support rule in SPEC-073 and
SPEC-156 remains in force. SPEC-052, SPEC-069, SPEC-083, SPEC-129 and
ADR-0060 informed responsive menus, paths, Markdown, HSK and route eligibility.
SPEC-086, SPEC-135 and ARCH-019 cover the extension. No new service, stored
preference or architecture decision was needed.

The iOS signed-out menu requests `person.crop.circle.badge.check`, which
the installed symbol definitions do not include. The guide keeps the Log In
label. The physical checks were signed in, so the icon on that row still
needs confirmation. No substitute symbol was introduced. Android text-only
menu actions likewise retain the visible label.

The 17 existing non-English catalogs each have 23 entries at this baseline.
Keep their approved text and use English for missing paths until translation
review. The original key and URL checks do not establish the quality of
existing translations. The remaining editorial decision is approval of the
English guides before the separate localization pass.
