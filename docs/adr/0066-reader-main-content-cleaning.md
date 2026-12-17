# ADR-0066: Clean fetched pages server-side with Trafilatura and a DeepSeek Fetch fallback

- **Status**: Accepted
- **Created**: 2026-12-17
- **Scope**: Flask `/proxy`, shared reader fetch client, web and mobile web readers
- **See also**: [ADR-0052](0052-reader-fetch-hardening-and-fallback.md) · [SPEC-087](../specs/087-paginated-reader.md) §2

## Context

`/proxy` returned raw HTML for most pages and the clients converted the whole
page through the shared string-based `htmlToMarkdown`. That converter can strip
semantic `<nav>`/`<header>`/`<aside>` tags and a short class list, but it cannot
reliably tell article prose from div-based site chrome. Chinese news and
government pages leaked menus, share bars, font-size controls and related-news
feeds into the reading pane and into translation.

In a 45-article A/B (5 sites per language group: zh-Hans, zh-Hant, en, ja, ko,
fr, es, ru, ar):

- **Trafilatura 2.4.0** extracted complete article bodies from 34/45 direct
  fetches (direct fetching itself was blocked on 9 sites, all 5 French sites
  among them), kept 108 links and 133 images, and took a median 0.08 s per
  page. Its residual issue was footer/logo/related-link residue on some news
  templates.
- **DeepSeek Fetch** (`POST https://api.deepseek.com/v1/tools/fetch`) returned
  text for 40/45, including sites blocked to direct fetch, but returned
  **zero Markdown links and zero images**, often shorter/paywalled content
  (NYT title only, NHK stopped after 146 chars, France 24/RFI returned
  "not found" text, Le Monde returned 33.9k chars of paywall/consent chrome),
  and took a median 6.3 s. It cost ¥5 per 1,000 successful requests.

Neither extractor is a complete page-cleaning win on its own. The reader TOC
is derived from heading blocks in the content, so removing site chrome also
removes navigation headings that used to appear there.

## Decision

1. **Direct fetch stays hardened and server-side.** URL/redirect validation,
   browser headers, challenge detection and `/proxy` remain as in ADR-0052.
2. **Clean direct HTML with Trafilatura on the server.** Extract Markdown with
   links, images, tables and formatting, without comments, deduplicated. Prepend
   the metadata title as an H1 when the content has none. Apply a small
   conservative trimmer for known trailing share/editor/copyright/logo blocks.
   Require at least `READER_MIN_CLEAN_CHARS` (default 120) visible characters;
   otherwise treat extraction as failed. Trafilatura 2.4.0 is pinned in
   `zerotohero-python-server/requirements.txt` with its compatible dependency
   pins.
3. **Fallback order for blocked or unextractable pages:** DeepSeek Fetch first,
   then the existing Jina Reader. DeepSeek reads `DEEPSEEK_API_KEY` from the
   environment, posts `{url}` to `DEEPSEEK_FETCH_URL` with the bearer token and
   `FALLBACK_TIMEOUT`, and accepts only HTTP 200 with non-empty, sufficiently
   long Markdown. `READER_DEEPSEEK_FETCH=0` disables it; `READER_FALLBACK=0`
   disables both hosted fallbacks. If the direct fetch produced HTML but
   cleaning and both hosted providers fail, the raw HTML is still returned as
   a last resort for the shared converter, so a cleaner regression cannot
   produce a blank reader.
4. **Keep site navigation separate from article content.** For directly fetched
   and cleaned HTML, extract the raw heading outline removed from the cleaned
   content with lxml (`level`, `text`, optional absolute `href`), excluding
   hidden headings and headings still present in the cleaned markdown. A
   same-page fragment link is kept only when the raw target's text is present
   in the cleaned page and carries `anchorText` so the client can resolve the
   matching block; unresolvable in-page anchors, plain headings with no link,
   and non-http(s) link schemes are dropped so every Site navigation row has a
   tap target. This is returned
   as `navigation` on the JSON metadata response
   (`GET /proxy?url=…&meta=1`). The plain `/proxy` response remains unchanged
   for compatibility.
5. **Both clients use the same contract.** `fetchReaderPage()` requests the
   metadata envelope and returns `{text, format, navigation?}`. Web and mobile
   web readers show removed site headings in a separate **Site navigation**
   section of the TOC dialog. External entries open inside the reader (not a
   new browser tab); same-page anchor entries scroll to the resolved cleaned
   block. Article headings remain the article TOC; the leading H1 document
   title is omitted from it (selecting it would only jump to the current top).
   When no article headings or site-navigation entries remain, the TOC button
   stays visible but disabled. Hosted fallbacks have no raw HTML, so their
   navigation list is empty.

## Consequences

- Cleaned pages no longer flood the reading flow with div-based menus, share
  bars and recommendation feeds, and translation only sees the article text.
- Trafilatura preserves links, images and tables that DeepSeek Fetch drops.
  DeepSeek Fetch improves coverage on sites that block direct requests.
- Public article URLs are now disclosed to DeepSeek Fetch as well as Jina when
  fallbacks run; no private URLs pass validation and no API key reaches a
  client. `READER_FALLBACK=0` remains the privacy opt-out.
- Residual footer/related content can still survive both extractors; the
  conservative trim is best-effort, not a guarantee. Homepages/directory
  pages remain noisy because they are mostly navigation rather than an
  article.
- Hosted fallbacks return no navigation outline; only direct, cleaned pages can
  populate the **Site navigation** TOC section.
- Dependency pins move to Trafilatura 2.4.0's requirements (lxml 6.2.1,
  urllib3 2.8.1, charset-normalizer 3.5.3, python-dateutil 3.0.0 and the
  dateparser/htmldate/courlan pins). The legacy `requests_html`/`pyppeteer`
  path has a declared `urllib3<2` constraint; verify that legacy YouTube
  scraper path separately if it is still used.

## Alternatives considered

- **DeepSeek Fetch as primary** — lower cleanup quality, no links/images,
  inconsistent truncation/paywall output, 6 s median latency and per-request
  cost; rejected as primary.
- **Hand-rolled DOM rules in the shared converter** — still string-based for
  React Native, fragile on div-soup sites and needs constant per-site
  maintenance; kept only as the conservative trailing-block trim and raw-HTML
  fallback.
- **Client-side Readability** — needs a DOM (not available in the shared
  React Native package) and would duplicate the fetch pipeline; rejected.
