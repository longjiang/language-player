# SPEC-145 — Search the web in the Web Reader

## Metadata
- **Spec ID**: SPEC-145
- **Feature**: Web Reader search on web and mobile
- **Status**: complete
- **Created**: 2026-12-17
- **ROADMAP Phase**: Phase 4 (Reading)
- **Decision**: [ADR-0065](../adr/0065-web-reader-search.md)

## Overview

A learner can search for Spanish articles about a topic without knowing a URL.
Replace the curated suggestions in the empty reader with a single search or URL
field. Keep visited sites, direct links and the extension notice. Explain that the
Chrome extension provides a popup dictionary on websites and syncs saved words.

## Flow and acceptance criteria

1. Enter or the adjacent button submits. Whitespace alone does nothing. Open
   HTTP(S) URLs and bare domains directly, including links from history and
   deep links. Reject other URI schemes. Typing alone never runs a search.
2. For a topic, request ranked results in the current learning language. On web, request up to fifty and reveal ten at a time as the learner approaches the end of the list; an accessible Load more button is a fallback. Native clients using the legacy request receive up to ten.
   Require sign-in for search on every plan. Keep URL loading unchanged.
3. Display a loading indicator, then a scrollable list of cards with source,
   title, snippet, favicon and optional thumbnail. Missing images must leave
   readable cards. Treat returned text as plain text. Show distinct empty,
   sign-in and retryable error states. Ignore replies to superseded searches.
4. Web and mobile keep result order and check the first three in parallel through
   the existing reader pipeline (ADR-0052). Wait at most 1.2 seconds before
   showing the list; a still-pending card is labeled Preparing… and cannot open
   in the reader until its check settles. Keep the card content and label
   steady; only the small Preparing status indicator pulses, and it stays
   static when reduced motion is enabled. Check later cards only after 250 ms
   in view, with at most three in-flight checks per search screen. Do not queue
   cards the learner has scrolled past or check additional offscreen results.
   Reuse recent outcomes by URL across repeat searches in the same app session:
   confirmed outcomes for 15 minutes and inconclusive outcomes for 30 seconds
   (without marking them blocked). Bound the cache and keep up to four small
   prefetched readable pages in memory for immediate opening. Don't persist
   prefetched articles to disk or store them as visited sites.
   Confirmed blocked, missing or unreadable pages stay in place with the
   reader action disabled and muted but readable content. One localized inline
   message explains that Web Reader cannot open the article. It links to the
   original in the browser and to the Chrome extension, which helps readers look
   up words as they read in desktop Chrome. The message replaces the separate
   unavailable badge and browser button. Available cards display a Read cue within the card button;
   previously visited results retain full contrast and show a Visited chip by
   the source. Network errors and timeouts are inconclusive, not blocked.
   Only opened pages enter visited sites. Superseding the search discards old
   checks; a failed page load still leaves the results available.
5. Web and mobile use authenticated POST /reader/search with JSON fields
   `query` (1–300 characters) and `l2`. Return `results` containing
   `url`, `title`, `snippet`, `site`, optional `icon` and `thumbnail`.
   Accept an optional integer `limit` (1–50, default 10). DeepSeek supports
   one ranked request of up to fifty, rather than a paging cursor; fetch up to
   fifty once and share the versioned 24-hour cache by language and normalized
   query, including empty results. Return only the requested prefix. The
   provider charges per successful search request, not result count. Never cache failures. Test expiry, auth before
   cache lookup, language isolation and direct URL detection.

## Visited sites

Web and mobile keep the latest 50 distinct URLs per learning language on
each device. Use the active L2 when opening the page, regardless of the
interface language or the site's domain. The same URL can have independent
titles and visit dates in different languages. Switching languages immediately
hides the previous list. Rename and delete affect only the current language.

The legacy list has no language tags. Leave it untouched and hidden. Start
each language with an empty list until a page is opened in that language.

Visited sites live in a **History** dialog opened from the **…** action menu at
the end of the reader's bottom bar (alongside **Copy URL** and **Open in
Browser**), not in a persistent sidebar.
The dialog lists the active language's sites and supports rename/delete and
opening a site in the reader. Its header **Clear** action asks whether to clear
this language only or every language with history, showing that language count.
Clearing this language removes only its list; clearing all removes every
language-scoped v2 list and leaves the legacy v1 pool untouched.

## Web reader home and reading view

The web home page centers the **Web Reader** title, then the search/URL field
(with a floating clear `[x]` inside the field), the Chrome-extension notice,
and—when there is no active search—the recent searches (latest 10, stored per
language under `lp:web-reader:recent-searches:v1:<l2>`, each with a search icon,
with a clear button beside the section title) and visited sites (clear button
beside the section title). They sit in two columns from the `md`
breakpoint (portrait iPad and up) and one column below it. If either list is
empty, the remaining list takes a single full-width column. After a search the
columns are replaced by the ranked results; clearing the field returns to the
columns. Search results whose URL is already in the active language's visited
sites show a Visited label without losing contrast or clickability.

When the active L2 has translation display enabled, search-result titles and
visited-site titles request a muted L1 translation in a lazy batch; on web
search, only viewport-visible revealed result titles request translation
(with the revealed batch as a fallback when IntersectionObserver is absent).
The translation appears underneath the title when it arrives. The translation uses a dimmed primary
hue while keeping WCAG AA contrast for small text (SPEC-142: 4.5:1): light
theme `text-primary/80` over white, dark theme `text-highlight-foreground` at
80% opacity over background/card. The visited-sites list shown in the home column and the History
dialog is always the active L2's list; visited labels and clearing use that same
language-scoped list.

Opening a page switches to the immersive reading view used by the ebook/image
readers: the app header and bottom bar are hidden by default, with a dimmed
page title centered in the top strip and **Show toolbars** / **Close** buttons
at the top right. The address bar, Load button and back-to-home button are not
shown while reading. **Close** returns to the reader home.

Starting a page load (from a search result, visited site, URL submit or a
link inside the reader) enters that reading view immediately, before the
article fetch resolves, and shows a centered spinner while it loads. The
**Close** control stays available during the load; closing aborts the
in-flight fetch (its late response is ignored) and returns to the prior home
search state.

The search field, results, and revealed batch count stay mounted while reading and survive returning
home. Clearing, a new search, or an L2 change resets to the first ten. Page navigation uses browser history states (`pushState`/`popstate`) for
home, search-result pages and pages opened from site links, so browser Back and
Forward move between them without a full page refresh; visited pages are
restored from an in-memory cache when available. Closing a page opened from
home uses history Back; a directly opened page gets a new home history entry.

## Mobile parity

The mobile Web Reader implements the same home, search-state and immersive
reading behavior with native components: centered **Web Reader** title,
in-field clear X, Chrome-extension notice, recent searches (latest 10 per L2,
search glyph and clear beside the section title), visited sites (clear beside
the section title), two columns at the `md`/portrait-iPad breakpoint when both
lists exist, single column otherwise, results replacing the columns, labeled
visited results, lazy L1 title translations in the accessible dimmed-primary
style, and active-L2 scoping throughout. Search text and results stay mounted
while reading and return with the query after Close.

Opening a page enters the native immersive reader immediately with a centered
spinner, hidden app chrome, dimmed page title, **Show toolbars**, and **Close**;
Close during loading invalidates the request and returns home. Show toolbars
reveals the app header and bottom bar. The visited-sites History dialog shows
the same title translations and clear flow. Native navigation has no browser
history-state equivalent; the mobile screen owns home/article state and uses
the native back stack.

Tapping a standalone mobile reader image opens the same image-action dialog
(preview, **Follow link** when the source carried a link, **Open in Image
Reader**). Open in Image Reader passes the image URL to the mobile image
reader, which downloads it through Flask `/proxy` after restoring the gallery
and feeds it through the normal admission and OCR pipeline. The mobile TOC
modal is height-bounded so its heading list actually renders.
