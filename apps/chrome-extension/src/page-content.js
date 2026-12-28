/**
 * Language Player — Page Tokenization Content Script
 *
 * Opt-in mode: turns visible text on any webpage into clickable L2 tokens.
 * Uses the same panel shell, DictionaryCard, SavedWordsProvider, and bottom
 * bar as video mode — rendered in the native side panel (src/sidepanel.jsx).
 */

import { API_BASE } from './api-config';
import { apiFetch, apiFetchBinary } from './api-fetch';
import { setLocale, log, logwarn, t } from './i18n';
import { loadSpeechSettings, applySpeechToUtterance } from './extension-settings';
import { buildRuby, baseCode, shouldShowPhonetics, isRTL, katakanaToHiragana, mergePhraseTokens, getCachedEntryById, rubyReading, resolveByeonggi, setCachedEntries, getCachedEntries, enqueueLookupWords } from '@langplayer/utils';
import { glyphLangTag, collectRareCodePoints, splitRareGlyphRuns, rareFontFamily, rareGlyphParam } from '@langplayer/shared';
import { toTraditional, toSimplified } from './chinese-script';
import { selectionStartOffset } from './selection-utils';
import { alignSourceOffsets, capturedSentence, normalizeCaptureText } from './source-capture-anchor';
import { fetchSavedWords } from './saved-words';
import { buildSavedWordMaps, savedWordIdForToken, getCachedQuickGloss, getCachedL1Gloss, fetchL1Gloss } from './quick-gloss';
import { markLpvInjected, isLpvInjected } from './injection-marker';
import { collectLookupCache } from './lookup-cache';
import { fetchProgressLevel } from './progress-level';


const VIDEO_HOST_RE = /(^|\.)(netflix\.com|primevideo\.com|amazon\.(com|co\.uk|de|co\.jp)|youtube\.com|disneyplus\.com|hulu\.com|max\.com|hbonow\.com|hbomax\.com)$/i;
/** Language Player's own web assets — never tokenize these (mirrors popup.js). */
const OWN_HOST_RE = /(^|\.)(languageplayer\.io|language-player\.netlify\.app)$/i;
// Leaf text containers. `div` is included because many sites put whole article
// bodies in a bare <div> with <br> separators (e.g. sengoku-his.com's .desc) —
// the leaf-only filter below keeps wrapper divs (those containing other blocks)
// out, so only text-bearing leaf divs are tokenized.
const BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, figcaption, dt, dd, div';
// Uppercase tag set mirroring BLOCK_SELECTOR — used to stop a text-run walk at
// a descendant block element so a wrapper's own paragraphs (aozora's bare
// <div class="main_text"> body) are tokenized instead of being dropped by the
// leaf-only filter (ARCH-019). A wrapper that ALSO has block descendants keeps
// its own text runs; the descendant blocks are tokenized separately.
const BLOCK_TAG_SET = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TD', 'FIGCAPTION', 'DT', 'DD', 'DIV']);
const SKIP_SELECTOR = 'script, style, noscript, template, svg, canvas, iframe, input, textarea, select, [contenteditable], #lpv-transcript-panel';
/** Tokenize blocks this far before they scroll into view (matches web TokenizedText). */
const NEAR_VIEWPORT_MARGIN = '200px';
/** Coalesce bursts of newly-visible blocks into one batch request. */
const FLUSH_DELAY = 80;

let initialized = false;
let enabled = false;
let panelOpen = false;
let pageTranslationTabOpen = false;
let lastStudyInteraction=0;
function reportStudyInteraction(event){
 if(!enabled||!panelOpen||!pageTranslationTabOpen||document.visibilityState!=='visible'||!event.isTrusted)return;
 const node=event.target instanceof Element?event.target:null;
 const isStudy=node?.closest('.lpv-page-token')||
   ((event.type==='wheel'||event.type==='keydown')&&document.querySelector('.lpv-page-token'));
 if(!isStudy||Date.now()-lastStudyInteraction<1000)return;
 lastStudyInteraction=Date.now();
 chrome.runtime.sendMessage({action:'studyInteraction'}).catch(()=>{});
}
for(const type of ['pointerdown','keydown','wheel'])document.addEventListener(type,reportStudyInteraction,{capture:true,passive:true});
let lifecycleGeneration = 0;
let l1Code = 'en';
let l2Code = 'en';
let showPhonetics = true;
/** SPEC-135 EXT-8: Settings → Display → Show phonetics tri-state.
 *  'above' renders ruby, 'replace' renders the reading in place of the word,
 *  'off' renders the plain word. `showPhonetics` stays the derived on/off flag
 *  (and the legacy stored key). */
let phoneticsMode = 'above';
/** SPEC-135 EXT-31: tokenized-text display controls (character set, interlinear
 *  definition, quiz mode, hanja/hán tự) — the same settings the transcript uses. */
let showDefinition = false;
let quizMode = false;
let byeonggi = true;
let useTraditional = false;
/** Display "Show scope": 'all' (All words) or 'hard' (Hard words only). */
let phoneticsScope = 'all';
/** Learner's proficiency level (1–7) for the current L2, from progressLevels.
 *  0 = not set → hard-words scope shows all words. */
let userLevel = 0;
/** Unique lemmas/surface forms seen this flush, batched into one lookup. */
const pageLookupWords = new Set();
let observer = null;
let mutationTimer = null;
let io = null; // IntersectionObserver — tokenizes blocks as they near the viewport
let pendingBlocks = new Set(); // blocks queued for tokenization (awaiting fetch/render)
let flushTimer = null;
/** SPEC-135 EXT-18: throttles token-hover → translation-sentence messages. */
let tokenSpanHoverTimer = null;
let tokenizing = false; // guard against overlapping flushes
const tokenCache = new Map();
const tokenizedBlocks = new Set();
let nextBlockId = 1;
let pageTranslationStatus = 'idle'; // idle | loading | ready | empty | error
let pageTranslationError = null;
/** Bounded auto-re-init counter — recovers the page reader from a transient
 *  init cancellation (Lifecycle flap on a freshly-loaded page) instead of
 *  stranding it disabled until the panel is closed/reopened. */
let reinitAttempts = 0;
/** True while init() is running; gates auto-re-init so it never double-runs a
 *  concurrent init (which would tokenize the page twice). */
let initInFlight = false;

/** Show an inline first definition after saved words (apps/web quick gloss). */
let showGlossSaved = true;
/** Surface form → the dictionary entry id the user saved (most-recent wins).
 *  Populated by loadSavedWords(); drives saved-word highlighting + gloss. */
let savedWordIdByForm = new Map();
/** Saved forms for multi-token phrase merging (SPEC-135 EXT-12). */
let savedFormSet = new Set();
/** Loaded rare-Han subsets (SPEC-135 EXT-35). */
const rareFamilies = [];
const rareInflight = new Map();
let rareRerenderTimer = null;
/** Generation counter — invalidates a stale saved-words fetch on L2/auth change. */
let savedWordsGen = 0;

// ── Text runs ──────────────────────────────────────────────────────────────
// A block element (e.g. a bare <div>) can hold several paragraphs separated by
// <br> (5ch / BBS posts). Treat each run as its own translation block so the
// reader shows separate paragraphs instead of one clumped string. Token spans
// are stamped with `data-lpv-run` (the run id) so click/hover resolve the
// correct paragraph's source text + sentence without re-walking the element.
const pageRunTexts = new Map(); // runId -> normalized source text of the run

/** Cached tab id (via background) — used to open the side panel. */
let _tabId = null;
function getTabId() {
  return new Promise((resolve) => {
    if (_tabId) { resolve(_tabId); return; }
    chrome.runtime.sendMessage({ action: 'getTabId' }, (id) => {
      _tabId = id || null;
      resolve(_tabId);
    });
  });
}

/** Most recent token lookup — included in pageModeState pulls so the side
 *  panel doesn't lose a lookup that raced its open. */
let lastLookup = null;

function isVideoHost() {
  try {
    return VIDEO_HOST_RE.test(location.hostname);
  } catch {
    return false;
  }
}

function isOwnHost() {
  try {
    return OWN_HOST_RE.test(location.hostname);
  } catch {
    return false;
  }
}

function isLocalhost() {
  try {
    const host = location.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

function isHidden(el) {
  try {
    if (!el || el.getClientRects().length === 0) return true;
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
  } catch {
    return true;
  }
}

/** True when `el` has a descendant matching BLOCK_SELECTOR that is NOT hidden.
 *  Used as the "is this a nested wrapper?" test. Hidden descendant blocks do
 *  NOT make `el` nested — otherwise a wrapper that only contains hidden
 *  sub-blocks (e.g. YouTube's always-hidden paid-comment-chip <div> inside a
 *  comment body) would be skipped as "nested", orphaning its *visible* text
 *  (the comment body <span>). */
function hasVisibleBlockDescendant(el) {
  try {
    const descendants = el.querySelectorAll(BLOCK_SELECTOR);
    for (const child of descendants) {
      if (!isHidden(child)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Detect the page's language before tokenizing (SPEC-…): `<html lang>`
 * first, then meta content-language / name=language. Returns the ISO 639-1
 * base code (e.g. "ja", "zh") or null when the page doesn't declare one.
 */
function detectPageLanguage() {
  try {
    const htmlLang = document.documentElement?.getAttribute?.('lang');
    const meta = document.querySelector('meta[http-equiv="content-language"], meta[name="language"]');
    const raw = (htmlLang || meta?.getAttribute?.('content') || '').trim();
    if (!raw) return null;
    const base = raw.toLowerCase().split(/[_-]/)[0];
    return /^[a-z]{2,3}$/.test(base) ? base : null;
  } catch {
    return null;
  }
}

/**
 * Page-language vs saved-L2 mismatch (null when the page declares no
 * language, or it matches the L2 base). Shown as a side-panel banner and
 * logged before tokenization starts.
 */
function pageLangMismatch() {
  try {
    const detected = detectPageLanguage();
    if (!detected) return null;
    const saved = (l2Code || 'en').split('-')[0].toLowerCase();
    if (detected === saved) return null;
    return { detected, saved };
  } catch {
    return null;
  }
}

function isInsideSkipped(el) {
  try {
    return !!el.closest(SKIP_SELECTOR);
  } catch {
    return false;
  }
}

function describeBlock(el) {
  const cls = typeof el.className === 'string' && el.className.trim()
    ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
    : '';
  return `${el.tagName.toLowerCase()}${cls}${el.id ? '#' + el.id : ''}`;
}

function isNearViewport(el) {
  try {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const margin = parseFloat(NEAR_VIEWPORT_MARGIN) || 200;
    return rect.bottom >= -margin && rect.top <= window.innerHeight + margin;
  } catch {
    return false;
  }
}

function getTextNodes(block) {
  const nodes = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const value = (node.nodeValue || '').trim();
      if (!value) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || isHidden(parent) || isInsideSkipped(parent)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

async function fetchTokensForTexts(texts, l2) {
  const results = [];
  for (let i = 0; i < texts.length; i += 50) {
    const chunk = texts.slice(i, i + 50);
    const res = await apiFetch(`${API_BASE}/lemmatize-normalized/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: chunk, l2: l2.split('-')[0] }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    results.push(...(data.results || []));
  }
  return results;
}

/** Collect a token's lemmas + surface form for the lazy batch dictionary lookup
 *  that powers the "hard words only" gate (and the shared dictionary cache).
 *  Only near-viewport (tokenized) blocks contribute, so the lookup is lazy. */
function collectLookupsForToken(token) {
  for (const lemma of token.lemmas || []) {
    if (lemma && typeof lemma.lemma === 'string' && lemma.lemma) pageLookupWords.add(lemma.lemma);
  }
  if (typeof token.text === 'string' && token.text) pageLookupWords.add(token.text);
}

/** Batch dictionary lookup for page words, routed through the background
 *  `bgFetch` relay (apiFetch) — bare `fetch` from a content script is subject
 *  to the page's CORS policy, so it is not used here. This populates the same
 *  cache that powers the "Hard words only" difficulty gate. On completion it
 *  re-renders phonetics once (hard words appear without retokenizing the page). */
/**
 * Adapter so the shared lookup queue can run inside a content script: the page
 * cannot fetch Flask directly (page CORS/CSP), so every request goes through
 * the background relay via apiFetch. The queue adds the dedupe, negative cache,
 * batching and per-word retry the page path used to reimplement (SPEC-135
 * EXT-21).
 */
const bgFetchAdapter = (url, init) => apiFetch(url, init).then((res) => ({
  ok: res.ok,
  status: res.status,
  json: () => res.json(),
}));

async function lookupPageWords(words) {
  const base = baseCode(l2Code);
  const queued = await enqueueLookupWords(
    words.map((word) => ({ text: word.text, l2Code: base })),
    API_BASE,
    bgFetchAdapter,
  );
  if (!queued) return;
  // The batch cache now holds the definitions quick glosses and the hard-words
  // gate resolve from — re-render the affected surface without retokenizing.
  if (showGlossSaved || phoneticsScope === 'hard') {
    reRenderTokenPhonetics();
    if (showGlossSaved) refreshSavedL1Glosses();
  }
}

/** Fetch the current L2's saved words and rebuild the saved-word maps that
 *  drive highlighting + quick glosses. Invalidated by a generation counter so a
 *  stale response from a previous L2/auth state is dropped. Always re-renders
 *  the visible tokens afterwards (so newly-saved words highlight, removed
 *  words lose their highlight/gloss). */
async function loadSavedWords() {
  const gen = ++savedWordsGen;
  try {
    const store = await fetchSavedWords(l2Code);
    if (gen !== savedWordsGen) return;
    const maps = buildSavedWordMaps(store, l2Code);
    savedWordIdByForm = maps.savedWordIdByForm;
    savedFormSet = maps.savedFormSet;
  } catch {
    if (gen !== savedWordsGen) return;
    savedWordIdByForm = new Map();
    savedFormSet = new Set();
  }
  if (gen !== savedWordsGen) return;
  reRenderTokenPhonetics();
  if (showGlossSaved && l1Code !== 'en' && l1Code !== baseCode(l2Code)) refreshSavedL1Glosses();
}

/** Debounced saved-words refresh — fired after a token/selection lookup so a
 *  word saved in the dictionary popup highlights shortly after without a full
 *  page re-tokenize. */
let savedWordsRefreshTimer = null;
function scheduleSavedWordsRefresh() {
  if (!enabled) return;
  clearTimeout(savedWordsRefreshTimer);
  savedWordsRefreshTimer = setTimeout(() => loadSavedWords().catch(() => {}), 800);
}

/** For saved word spans, fetch the L1-translated definition (apps/web parity
 *  when l1 ≠ en) and re-render the gloss when it arrives. Each span is resolved
 *  once; the module-level inflight/cache dedupes repeat fetches. */
async function refreshSavedL1Glosses() {
  if (!showGlossSaved || l1Code === 'en' || l1Code === baseCode(l2Code)) return;
  for (const span of document.querySelectorAll('span.lpv-page-token')) {
    if (span.__l1GlossResolved) continue;
    const raw = span.dataset.token;
    if (!raw) continue;
    let token;
    try { token = JSON.parse(raw); } catch { continue; }
    if (!token) continue;
    const savedWordId = savedWordIdForToken(token, savedWordIdByForm);
    if (!savedWordId) continue;
    const cached = getCachedL1Gloss(l2Code, l1Code, savedWordId);
    if (cached) {
      span.__l1Gloss = cached;
      span.__l1GlossResolved = true;
      renderTokenSpanContent(span);
      continue;
    }
    fetchL1Gloss(token, savedWordId, l1Code, l2Code)
      .then((def) => {
        if (def) span.__l1Gloss = def;
        span.__l1GlossResolved = true;
        renderTokenSpanContent(span);
      })
      .catch(() => {
        span.__l1GlossResolved = true;
      });
  }
}

/** Re-scan all tokenized spans and look up their lemmas — used when the scope
 *  switches to "Hard words only" so already-tokenized text has dictionary data. */
function enqueueTokenizedPageLookups() {
  const words = new Set();
  for (const span of document.querySelectorAll('span.lpv-page-token')) {
    const raw = span.dataset.token;
    if (!raw) continue;
    let token;
    try { token = JSON.parse(raw); } catch { continue; }
    if (!token) continue;
    for (const lemma of token.lemmas || []) {
      if (lemma && typeof lemma.lemma === 'string' && lemma.lemma) words.add(lemma.lemma);
    }
    if (typeof token.text === 'string' && token.text) words.add(token.text);
  }
  if (words.size === 0) return;
  lookupPageWords([...words].map((word) => ({ text: word, l2Code: baseCode(l2Code) }))).catch(() => {});
}

/**
 * SPEC-135 EXT-12: collapse contiguous token spans that reconstruct a saved
 * multi-token phrase into one atomic token, so a saved phrase highlights,
 * glosses and clicks as one unit (apps/web mergePhraseTokens). Boundary-split
 * occurrences are left untouched (they need fragment re-lemmatization, which
 * is not ported yet).
 */
function mergeSavedPhrases(text, tokens) {
  if (!tokens || tokens.length === 0 || savedFormSet.size === 0) return tokens;
  try {
    return mergePhraseTokens(text, tokens, [...savedFormSet]);
  } catch {
    return tokens;
  }
}

/**
 * SPEC-135 EXT-35: load the on-demand rare-Han subset covering `cps` through the
 * background relay (binary base64), register it as a FontFace, and re-render the
 * page tokens so chips become glyphs. Failure leaves the accessible chip.
 */
function findRareFamily(cps) {
  for (const family of rareFamilies) {
    if (cps.every((cp) => family.covered.has(cp))) return family;
  }
  return null;
}

function scheduleRareRerender() {
  if (rareRerenderTimer) return;
  rareRerenderTimer = setTimeout(() => {
    rareRerenderTimer = null;
    reRenderTokenPhonetics();
  }, 120);
}

async function ensureRareFamily(cps) {
  const key = rareGlyphParam(cps);
  const existing = rareInflight.get(key);
  if (existing) return existing;
  const promise = (async () => {
    try {
      const res = await apiFetch(`${API_BASE}/glyph-font/manifest?style=sans&cps=${encodeURIComponent(key)}`);
      if (!res.ok) return null;
      const manifest = await res.json();
      if (!manifest.hash || !manifest.fonts) return null;
      const format = manifest.fonts.woff2 ? 'woff2' : manifest.fonts.ttf ? 'ttf' : Object.keys(manifest.fonts)[0];
      const url = format ? manifest.fonts[format]?.url : undefined;
      if (!url) return null;
      const absolute = url.startsWith('http')
        ? url
        : `${API_BASE.replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
      const binary = await apiFetchBinary(absolute);
      if (!binary.ok || !binary.bytes) return null;
      const family = rareFontFamily(manifest.hash);
      const face = new FontFace(family, binary.bytes.buffer, { display: 'swap' });
      await face.load();
      document.fonts.add(face);
      const covered = new Set((manifest.covered || []).map((hex) => parseInt(hex, 16)));
      const loaded = { family, covered };
      rareFamilies.push(loaded);
      log('[PAGE] rare-glyph subset loaded', manifest.hash, 'cps=', covered.size);
      scheduleRareRerender();
      return loaded;
    } catch (err) {
      logwarn('[PAGE] rare-glyph subset failed; keeping the chip', err);
      return null;
    } finally {
      rareInflight.delete(key);
    }
  })();
  rareInflight.set(key, promise);
  return promise;
}

/** Append text to `parent`, rendering rare codepoints with the subset glyph or
 *  the accessible `?` chip. Ordinary text is appended as a single text node. */
function appendRareAwareText(parent, text) {
  const runs = splitRareGlyphRuns(text);
  if (!runs.some((run) => run.kind === 'rare')) {
    parent.appendChild(document.createTextNode(text));
    return;
  }
  const cps = collectRareCodePoints(text);
  const family = findRareFamily(cps);
  for (const run of runs) {
    if (run.kind === 'text') {
      parent.appendChild(document.createTextNode(run.text));
      continue;
    }
    if (family && family.covered.has(run.codePoint)) {
      const span = document.createElement('span');
      span.style.fontFamily = family.family;
      span.textContent = run.text;
      parent.appendChild(span);
    } else {
      const chip = document.createElement('span');
      chip.className = 'lpv-rare-glyph';
      chip.dataset.rareGlyph = run.label;
      chip.title = run.label;
      chip.setAttribute('aria-label', run.label);
      chip.textContent = '?';
      parent.appendChild(chip);
    }
  }
  if (!family) void ensureRareFamily(cps);
}

function renderTextNode(node, tokens, runId, runStart) {
  if (!tokens || tokens.length === 0) return false;
  const parent = node.parentElement;
  if (!parent) return false;
  const frag = document.createDocumentFragment();
  const offsets=alignSourceOffsets(normalizeCaptureText(node.nodeValue||''),tokens.map(t=>({text:normalizeCaptureText(t?.text||'')})));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token || typeof token.text !== 'string') continue;
    if (/^\s*$/.test(token.text)) {
      frag.appendChild(document.createTextNode(token.text));
      continue;
    }
    const clickable = Array.isArray(token.lemmas) && token.lemmas.length > 0;
    if (!clickable) {
      frag.appendChild(document.createTextNode(token.text));
      continue;
    }
    // Collect this token's lemmas for the lazy batch dictionary lookup (same
    // pipeline as the video transcript: tokenize → batch lookup → cache → gate).
    collectLookupsForToken(token);
    const span = document.createElement('span');
    span.className = 'lpv-page-token';
    span.dataset.tokenText = token.text;
    // Stamp the paragraph RUN id so a click/hover resolves the correct
    // translation block + sentence without re-walking the DOM.
    if (runId) span.dataset.lpvRun = runId;
    if(Number.isInteger(runStart)&&offsets[i]!==undefined)span.dataset.lpvSourceOffset=String(runStart+offsets[i]);
    // Keep the resolved token on the span so the phonetics/saved-word toggles
    // can re-render purely visually (no tokenCache lookup, no retokenize).
    try { span.dataset.token = JSON.stringify(token); } catch {}
    // Whether the next token is whitespace/punctuation (no definition) — the
    // quick gloss omits its trailing space so the existing inter-word gap shows
    // instead of a double space (apps/web nextTokenIsSeparator).
    const nextTicket = tokens[i + 1];
    const nextIsSeparator = !nextTicket || !Array.isArray(nextTicket.lemmas) || nextTicket.lemmas.length === 0;
    span.dataset.nextSep = nextIsSeparator ? '1' : '0';

    renderTokenSpanContent(span);
    span.addEventListener('click', (e) => onTokenClick(e, token, parent));
    // SPEC-135 EXT-18: hovering a token highlights the translation sentence in
    // the side panel (web reader parity). Throttled so a sweep across a line
    // does not flood the message channel.
    span.addEventListener('mouseenter', () => {
      if (!enabled) return;
      const run = resolveRunForSpan(span);
      const runText = run?.text || '';
      let sentenceIndex = 0;
      if (runText) {
        const offset = span.dataset.lpvSourceOffset === undefined ? undefined : Number(span.dataset.lpvSourceOffset);
        sentenceIndex = capturedSentence(runText,token.text,offset,baseCode(l2Code)).sentenceIndex;
      }
      const block = span.closest?.(BLOCK_SELECTOR);
      const blockId = run?.runId || block?.__lpvBlockId || null;
      if (!blockId) return;
      clearTimeout(tokenSpanHoverTimer);
      tokenSpanHoverTimer = setTimeout(() => {
        tokenSpanHoverTimer = null;
        try {
          chrome.runtime.sendMessage({ action: 'pageTokenHover', payload: { blockId, sentenceIndex } }).catch(() => {});
        } catch {}
      }, 60);
    });
    span.addEventListener('mouseleave', () => {
      clearTimeout(tokenSpanHoverTimer);
      tokenSpanHoverTimer = setTimeout(() => {
        tokenSpanHoverTimer = null;
        try {
          chrome.runtime.sendMessage({ action: 'pageTokenHoverEnd' }).catch(() => {});
        } catch {}
      }, 120);
    });
    frag.appendChild(span);
  }
  parent.replaceChild(frag, node);
  return true;
}

/**
 * Rebuild a page token span's inner content from its `data-token`, including
 * the saved-word highlight (apps/web wordBgClass), inline quick gloss
 * (`('def')`, apps/web QuickGloss), and inline ruby/furigana. Called on initial
 * render and from every re-render trigger (phonetics/saved-word toggle, batch
 * dict lookup, saved words load, L1 def fetch) so the surface stays consistent
 * without retokenizing the page.
 */
function renderTokenSpanContent(span) {
  const raw = span.dataset.token;
  if (!raw) return;
  let token;
  try { token = JSON.parse(raw); } catch { return; }
  if (!token || typeof token.text !== 'string') return;

  const savedWordId = savedWordIdForToken(token, savedWordIdByForm);
  const isSaved = savedWordId != null;

  // Rebuild the word content.
  span.textContent = '';
  const wordSpan = document.createElement('span');
  wordSpan.className = 'lpv-page-word' + (isSaved ? ' lpv-page-word-saved' : '');
  // SPEC-135 EXT-9: tag the run so the browser picks the L2 glyph domain
  // (CJK regional variants) instead of the host page's language, and set the
  // run direction for RTL L2s.
  const l2BaseCode = baseCode(l2Code);
  wordSpan.lang = glyphLangTag(l2BaseCode, false);
  if (isRTL(l2Code)) wordSpan.dir = 'rtl';

  // SPEC-135 EXT-31 quiz mode: a saved word renders as blanks until tapped.
  const isQuizBlank = quizMode && isSaved && !span.__quizRevealed;
  // SPEC-135 EXT-31 / EXT-11: zh script preference applied at render.
  const hasHanChar = /[\u3400-\u4DBF\u4E00-\u9FFF]/.test(token.text);
  const displayText = (l2BaseCode === 'zh' && hasHanChar)
    ? (useTraditional ? toTraditional(token.text) : toSimplified(token.text))
    : token.text;

  // SPEC-135 EXT-8: Above (ruby) / Replace (reading replaces the word) / Off.
  const showReading = shouldShowPhonetics({ phoneticsOn: showPhonetics, scope: phoneticsScope, userLevel, l2Code, lemmas: token.lemmas || [] });
  // SPEC-135 EXT-16: prefer the reading of the saved entry the learner pinned.
  // SPEC-136: the shared rule applies the language gate, so a saved Latin-script
  // word gets no ruby even when its entry carries IPA.
  const savedEntry = savedWordId ? getCachedEntryById(l2BaseCode, savedWordId) : undefined;
  const reading = rubyReading({
    tokenPronunciation: token.pronunciation,
    savedEntry,
    surface: token.text,
    l2Code,
  });
  const isJapanese = l2BaseCode === 'ja';
  const hasKanji = /[\u3400-\u4DBF\u4E00-\u9FFF\u3005\u3006]/.test(token.text);
  const replaceReading = phoneticsMode === 'replace'
    && showReading && reading && reading !== token.text
    && (!isJapanese || hasKanji);
  const canRuby = phoneticsMode === 'above'
    && showReading && reading && reading !== token.text;
  let rubyRendered = false;
  if (isQuizBlank) {
    wordSpan.textContent = '＿'.repeat(Math.max(1, [...token.text].length));
  } else if (replaceReading) {
    appendRareAwareText(wordSpan, isJapanese ? katakanaToHiragana(reading) : reading);
  } else if (canRuby) {
    const segments = buildRuby(displayText, reading, l2Code);
    if (segments.some((seg) => seg.reading)) {
      rubyRendered = true;
      for (const seg of segments) {
        if (seg.reading) {
          const ruby = document.createElement('ruby');
          appendRareAwareText(ruby, seg.text);
          const rt = document.createElement('rt');
          rt.textContent = seg.reading;
          rt.dir = 'ltr';
          ruby.appendChild(rt);
          wordSpan.appendChild(ruby);
        } else {
          appendRareAwareText(wordSpan, seg.text);
        }
      }
    }
  }
  if (!isQuizBlank && !replaceReading && !rubyRendered) appendRareAwareText(wordSpan, displayText);

  // SPEC-135 EXT-31: ko hanja / vi hán tự from the dictionary matches (shared
  // resolver: saved entry wins, ambiguous matches add nothing).
  let byeonggiText = null;
  if (byeonggi && !isQuizBlank && (l2BaseCode === 'ko' || l2BaseCode === 'vi')) {
    for (const lemma of token.lemmas || []) {
      const lookupTexts = lemma.lemma === lemma.lemma.toLowerCase()
        ? [lemma.lemma]
        : [lemma.lemma, lemma.lemma.toLowerCase()];
      for (const lookupText of lookupTexts) {
        const entries = getCachedEntries(l2BaseCode, lookupText);
        if (!entries || entries.length === 0) continue;
        byeonggiText = resolveByeonggi({ base: l2BaseCode, entries, savedEntry: savedEntry || null });
        break;
      }
      if (byeonggiText) break;
    }
  }
  const byeonggiNode = byeonggiText
    ? (() => {
        const node = document.createElement('span');
        node.className = 'lpv-page-byeonggi select-none';
        node.lang = glyphLangTag(l2BaseCode, false);
        node.textContent = byeonggiText;
        return node;
      })()
    : null;

  // SPEC-135 EXT-31: interlinear definition under every tokenized word.
  const interlinearDef = (showDefinition && !isQuizBlank)
    ? (getCachedQuickGloss(token, savedWordId, l2Code) ?? null)
    : null;

  if (interlinearDef) {
    span.dataset.hasDef = '1';
    const top = document.createElement('span');
    top.className = 'lpv-page-token-top';
    top.appendChild(wordSpan);
    if (byeonggiNode) top.appendChild(byeonggiNode);
    span.appendChild(top);
    const def = document.createElement('span');
    def.className = 'lpv-page-token-definition select-none';
    if (l1Code) def.lang = l1Code;
    def.textContent = interlinearDef;
    span.appendChild(def);
  } else {
    span.appendChild(wordSpan);
    if (byeonggiNode) span.appendChild(byeonggiNode);
  }

  // Inline quick gloss — only for saved words with the setting on. Prefer the
  // L1-translated def (fetched per saved word when l1 ≠ en) over the saved
  // entry's cached def over the first cached match (apps/web precedence).
  if (isSaved && showGlossSaved && !isQuizBlank) {
    const def = span.__l1Gloss
      ?? getCachedL1Gloss(l2Code, l1Code, savedWordId)
      ?? getCachedQuickGloss(token, savedWordId, l2Code);
    if (def) {
      const gloss = document.createElement('span');
      gloss.className = 'lpv-page-gloss select-none';
      if (l1Code) gloss.lang = l1Code;
      gloss.textContent = ` (‘${def}’)`;
      // Omit the trailing space when the next token is already a gap (space or
      // punctuation) so two spaces never stack.
      if (span.dataset.nextSep !== '1') gloss.textContent += ' ';
      span.appendChild(gloss);
    }
  }
}

function normalizeBlockText(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

/** Base text of a <ruby>: the concatenated <rb> characters, dropping the <rt>
 *  reading and the <rp> parens so a page's own ruby never double-renders over
 *  the tokenizer's ruby (buildRuby adds its own reading). Falls back to the
 *  ruby's text minus rt/rp when no explicit <rb> is present. */
function rubyBaseText(ruby) {
  const rb = [...ruby.querySelectorAll('rb')].map((n) => n.textContent).join('');
  if (rb.trim()) return rb;
  const parts = [];
  const walker = document.createTreeWalker(ruby, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.closest?.('rt, rp')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node;
  while ((node = walker.nextNode())) parts.push(node.nodeValue);
  return parts.join('');
}

/** Remove existing <ruby> markup from a block's OWN text runs — i.e. ruby
 *  that belongs to this block (a ruby inside a descendant block element is
 *  handled by that block's own pass). Each <ruby> is replaced by its base text
 *  so the tokenizer renders fresh ruby from the token pronunciation instead of
 *  the page's reading either doubling up or leaving stray <rp> parens. Must be
 *  called after `block.__lpvOriginalHtml` is captured (so restore keeps the
 *  original, ruby-bearing HTML). */
function stripRuby(el) {
  const rubies = el.querySelectorAll('ruby');
  for (const ruby of rubies) {
    const blockAncestor = ruby.closest(BLOCK_SELECTOR);
    if (blockAncestor !== el) continue; // belongs to a descendant block
    ruby.replaceWith(document.createTextNode(rubyBaseText(ruby)));
  }
}

/** Visible text of a block, from non-skipped text nodes only. `innerText` can
 *  be empty while `textContent` is a big non-rendered blob — e.g. a wrapper
 *  around YouTube's `<script type="application/ld+json">` VideoObject that
 *  would otherwise surface as a page-translation line. Walking text nodes
 *  through the same SKIP_SELECTOR / hidden filter as the tokenizer excludes
 *  scripts, styles, templates, and hidden subtrees; ruby `<rt>` readings are
 *  excluded too so the text matches what the learner sees (no glosses). */
function getVisibleBlockText(el) {
  try {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.parentElement?.closest?.('rt, rp, .select-none')) return NodeFilter.FILTER_REJECT;
        const value = (node.nodeValue || '').trim();
        if (!value) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || isHidden(parent) || isInsideSkipped(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const parts = [];
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
    return normalizeBlockText(parts.join(' '));
  } catch {
    return normalizeBlockText(el.textContent || '');
  }
}

/** Split a block element's visible text into paragraph "runs" at <br>
 *  boundaries (e.g. a bare <div> post body on 5ch/BBS). Each run is its own
 *  translation block. Returns [] for an element with no tokenizable text.
 *  Registers each run's normalized source text in `pageRunTexts` so tokenization
 *  can stamp `data-lpv-run` and click/hover can resolve the paragraph without a
 *  second DOM walk. */
function getTextRuns(el) {
  if (!el) return [];
  const runs = [];
  let runIndex = 0;
  let curNodes = [];
  const flush = () => {
    if (curNodes.length > 0) {
      const text = normalizeBlockText(curNodes.map((n) => n.nodeValue).join(' '));
      if (text) {
        if (!el.__lpvBlockId) el.__lpvBlockId = `block-${nextBlockId++}`;
        const runId = `${el.__lpvBlockId}#r${runIndex}`;
        pageRunTexts.set(runId, text);
        runs.push({ runId, index: runIndex, text, nodes: curNodes });
      }
    }
    runIndex++;
    curNodes = [];
  };
  try {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
          if (node.parentElement?.closest?.('rt, rp, .select-none')) return NodeFilter.FILTER_REJECT;
          if (isHidden(node) || isInsideSkipped(node)) return NodeFilter.FILTER_REJECT;
          // Stop at a descendant block element: its text is tokenized by that
          // block's own pass (ARCH-019 leaf-only filter), not by this wrapper.
          // The wrapper's OWN direct text (inline containers like span/a/ruby)
          // is still collected so a bare <div> body (aozora) gets its
          // paragraphs. The root `el` is a block element, so it is skipped
          // (descended) rather than rejected.
          if (node !== el && BLOCK_TAG_SET.has(node.tagName)) return NodeFilter.FILTER_REJECT;
          // Inline container (span/a): descend into its text children.
          return NodeFilter.FILTER_SKIP;
        }
        if (node.nodeType === Node.TEXT_NODE) {
          const v = (node.nodeValue || '').trim();
          if (!v) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (!parent || isHidden(parent) || isInsideSkipped(parent)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_REJECT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') flush();
      else if (node.nodeType === Node.TEXT_NODE) curNodes.push(node);
    }
    flush();
  } catch {
    // Fall back to a single run (whole element) if the walk fails.
    const text = normalizeBlockText(el.textContent || '');
    if (text) {
      if (!el.__lpvBlockId) el.__lpvBlockId = `block-${nextBlockId++}`;
      const runId = `${el.__lpvBlockId}#r0`;
      pageRunTexts.set(runId, text);
      runs.push({ runId, index: 0, text, nodes: [] });
    }
  }
  return runs;
}

/** Resolve the paragraph run id for a tokenized token span. Returns the run's
 *  normalized source text + runId, or null when the span isn't mapped. */
function resolveRunForSpan(span) {
  const runId = span?.dataset?.lpvRun;
  if (!runId) return null;
  const text = pageRunTexts.get(runId);
  return text ? { runId, text } : null;
}

/** Return source blocks for the side-panel translation view. This reads the
 * page DOM from the page content script, never from the side-panel document.
 * The cap keeps runtime message payloads bounded on very large pages.
 *
 * Granularity: ONE block per text run (paragraph), where a run is a maximal run
 * of visible text between <br> separators within a leaf block element — so a
 * bare <div> post body split by <br> yields separate paragraphs instead of one
 * clumped string. A run's block id is the element's `__lpvBlockId` + `#r<i>`,
 * which tokenization reuses so a token click/hover maps to the right paragraph. */
function getPageTranslationSnapshot() {
  const blocks = [];
  let totalChars = 0;
  for (const el of document.querySelectorAll(BLOCK_SELECTOR)) {
    if (blocks.length >= 300 || isHidden(el) || isInsideSkipped(el)) continue;
    const runs = getTextRuns(el);
    // getTextRuns returns the element's OWN paragraph runs, stopping at
    // descendant block elements. A pure wrapper (all text inside descendant
    // blocks) yields no runs and is skipped; a wrapper that owns its own
    // paragraphs (aozora bare <div> body) contributes them here too — keeping
    // the page-translation feed on the same granularity as the tokenizer.
    if (runs.length === 0) continue;
    const anchor = el.closest('a[href]');
    const href = anchor?.href || null;
    for (const run of runs) {
      // Each run renders as ONE translation block (a paragraph-level chunk) —
      // do not split a run further into sentence units. A hovered token
      // highlights the translation SENTENCE within the block via buildSentenceMap
      // (apps/web reader parity).
      const clipped = run.text.slice(0, 2000);
      if (totalChars + clipped.length > 180000) break;
      blocks.push({ id: run.runId, text: clipped, href });
      totalChars += clipped.length;
    }
  }
  return blocks;
}

function onTokenClick(e, token, textNodeParent) {
  e.preventDefault();
  e.stopPropagation();

  // SPEC-135 EXT-31 quiz mode: tapping a blank reveals the word instead of
  // opening the dictionary (web quiz-mode behavior).
  const clickedSpan = e.currentTarget;
  if (quizMode && clickedSpan && clickedSpan.classList.contains('lpv-page-token')) {
    const clickedSavedId = savedWordIdForToken(token, savedWordIdByForm);
    if (clickedSavedId != null && !clickedSpan.__quizRevealed) {
      clickedSpan.__quizRevealed = true;
      renderTokenSpanContent(clickedSpan);
      return;
    }
  }

  const anchor = textNodeParent?.closest?.('a[href]');
  const href = anchor ? anchor.href : null;
  const block = textNodeParent?.closest?.(BLOCK_SELECTOR) || textNodeParent;
  const tokenSpan = e.currentTarget;
  // Prefer the paragraph RUN the token belongs to (stamped at tokenization), so
  // the dictionary context + sentence index are scoped to one paragraph rather
  // than the whole (possibly multi-paragraph) element. Fall back to the element
  // block text for tokens not stamped (edge case).
  const run = resolveRunForSpan(tokenSpan);
  const blockText = run?.text || block?.__lpvSourceText || getVisibleBlockText(block);
  const blockId = run?.runId || block?.__lpvBlockId || null;
  const offset=tokenSpan?.dataset?.lpvSourceOffset===undefined?undefined:Number(tokenSpan.dataset.lpvSourceOffset);
  const {text:contextText,sentenceIndex}=capturedSentence(blockText||'',token.text,offset,baseCode(l2Code));

  // The modal renders in the extension-origin page-dictionary-frame iframe,
  // which has its own (empty) module cache. Hand it the entries the page
  // tokenizer already batch-fetched so the cards paint instantly (web parity)
  // instead of every click paying a cold /dictionary/lookup — seconds for
  // l1 ≠ en, where the backend LLM-translates the definitions (ARCH-007).
  const cache = collectLookupCache(token, l1Code, l2Code);
  log(`[PAGE] lookup payload cache: groups=${cache.cachedEntries.length} l1Entries=${cache.cachedL1Entries.length}`);
  const payload = {
    token: {
      text: token.text,
      lemmas: token.lemmas || [],
      pronunciation: token.pronunciation || null,
    },
    blockText,
    contextText,
    sentenceIndex,
    blockId,
    href,
    l1Code,
    l2Code,
    pageUrl: location.href,
    pageTitle: document.title,
    cachedEntries: cache.cachedEntries,
    cachedL1Entries: cache.cachedL1Entries,
  };
  lastLookup = payload;
  window.dispatchEvent(new CustomEvent('lpv-page-dictionary-open', { detail: payload }));
  try {
    chrome.runtime.sendMessage({ action: 'pageLookup', payload }).catch(() => {});
  } catch {}

  // The dictionary popup may let the user save this word — refresh the saved
  // words shortly after so a new save highlights the token without a re-tokenize.
  scheduleSavedWordsRefresh();

  // Open the native side panel — this click is a user gesture, which
  // chrome.sidePanel.open() requires (Chrome 116+).
  getTabId().then((tid) => {
    if (!tid) return;
    try {
      if (chrome.sidePanel?.open) chrome.sidePanel.open({ tabId: tid });
    } catch {}
  });
}

let pageSelectionHandler = null;
/** SPEC-135 EXT-25: page selection tooltip (Copy · Read aloud · Look up). */
let pageSelectionTooltipEl = null;
let pageSelectionTooltipCleanup = null;

function dismissPageSelectionTooltip() {
  if (pageSelectionTooltipCleanup) {
    pageSelectionTooltipCleanup();
    pageSelectionTooltipCleanup = null;
  }
  if (pageSelectionTooltipEl && pageSelectionTooltipEl.parentNode) {
    pageSelectionTooltipEl.parentNode.removeChild(pageSelectionTooltipEl);
  }
  pageSelectionTooltipEl = null;
}

/** Commit the "Look up" action: build the lookup payload and open the popup. */
function commitPageSelectionLookup(info) {
  const selectionToken = { text: info.text, lemmas: [], pronunciation: null };
  const cache = collectLookupCache(selectionToken, l1Code, l2Code);
  const payload = {
    token: selectionToken,
    blockText: info.blockText,
    contextText: info.contextText,
    sentenceIndex: info.sentenceIndex,
    blockId: info.blockId,
    href: info.href,
    l1Code,
    l2Code,
    pageUrl: info.pageUrl,
    pageTitle: info.pageTitle,
    cachedEntries: cache.cachedEntries,
    cachedL1Entries: cache.cachedL1Entries,
  };
  log(`[PAGE] selection lookup: selection chars=${info.text.length}, context chars=${info.contextText.length}`);
  lastLookup = payload;
  window.dispatchEvent(new CustomEvent('lpv-page-dictionary-open', { detail: payload }));
  try {
    chrome.runtime.sendMessage({ action: 'pageLookup', payload }).catch(() => {});
  } catch {}
  scheduleSavedWordsRefresh();
  getTabId().then((tid) => {
    if (!tid) return;
    try {
      if (chrome.sidePanel?.open) chrome.sidePanel.open({ tabId: tid });
    } catch {}
  });
  window.getSelection()?.removeAllRanges();
  dismissPageSelectionTooltip();
}

function showPageSelectionTooltip(info) {
  dismissPageSelectionTooltip();
  const el = document.createElement('div');
  el.className = 'lpv-page-selection-tooltip';
  el.setAttribute('role', 'toolbar');
  const makeButton = (label, handler, primary) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `lpv-page-selection-tooltip-btn${primary ? ' is-primary' : ''}`;
    button.textContent = label;
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      handler();
    });
    return button;
  };
  el.appendChild(makeButton(t('copy'), () => {
    navigator.clipboard.writeText(info.text).catch(() => {});
    window.getSelection()?.removeAllRanges();
    dismissPageSelectionTooltip();
  }));
  el.appendChild(makeButton(t('readAloud'), () => {
    try {
      const utterance = new SpeechSynthesisUtterance(info.text);
      speechSynthesis.cancel();
      void loadSpeechSettings().then((speech) => {
        applySpeechToUtterance(utterance, l2Code, speech);
        speechSynthesis.speak(utterance);
      });
    } catch (err) {
      logwarn('[PAGE] selection read-aloud failed', err);
    }
    dismissPageSelectionTooltip();
  }));
  el.appendChild(makeButton(t('lookUp'), () => commitPageSelectionLookup(info), true));

  const left = Math.min(Math.max(8, info.rect.left), Math.max(8, window.innerWidth - 280));
  const top = Math.min(info.rect.bottom + 8, Math.max(8, window.innerHeight - 52));
  el.style.cssText = `position:fixed;left:${left}px;top:${top}px;z-index:2147483646;`;
  document.body.appendChild(el);
  pageSelectionTooltipEl = el;

  const onDown = (event) => {
    if (pageSelectionTooltipEl && !pageSelectionTooltipEl.contains(event.target)) {
      dismissPageSelectionTooltip();
    }
  };
  const onScroll = () => dismissPageSelectionTooltip();
  const onKey = (event) => {
    if (event.key === 'Escape') dismissPageSelectionTooltip();
  };
  // Defer so the pointerup that created the selection does not dismiss it.
  setTimeout(() => {
    if (!pageSelectionTooltipEl) return;
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('keydown', onKey);
    pageSelectionTooltipCleanup = () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('keydown', onKey);
    };
  }, 0);
}


/** Drag-select → dictionary popup on tokenized page text (SPEC-033). Selecting
 *  any portion of tokenized page text opens the dictionary with the selection
 *  as the lookup term (no lemma), context = the sentence containing it. */
function attachPageSelectionListener() {
  if (pageSelectionHandler) return;
  pageSelectionHandler = (e) => {
    if (!enabled) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const anchorEl = range.startContainer.nodeType === Node.ELEMENT_NODE
      ? range.startContainer
      : range.startContainer.parentElement;
    // Only selections inside tokenized page text open the popup.
    if (!anchorEl?.closest?.('.lpv-page-token')) return;
    const text = sel.toString().trim();
    if (!text) return;
    const tokenEl = anchorEl.closest('.lpv-page-token');
    const block = anchorEl.closest?.(BLOCK_SELECTOR) || tokenEl;
    const run=resolveRunForSpan(tokenEl);
    const blockText=run?.text||block?.__lpvSourceText||getVisibleBlockText(block)||'';
    const localOffset=selectionStartOffset(tokenEl,range);
    const tokenOffset=tokenEl?.dataset?.lpvSourceOffset===undefined?undefined:Number(tokenEl.dataset.lpvSourceOffset);
    const offset=tokenOffset!==undefined&&localOffset!==null?tokenOffset+localOffset:undefined;
    const {text:contextText,sentenceIndex}=capturedSentence(blockText,text,offset,baseCode(l2Code));
    const blockId=run?.runId||block?.__lpvBlockId||null;
    const link = block?.closest?.('a[href]');
    const href = link?.href || null;
    // SPEC-135 EXT-25: show Copy · Read aloud · Look up above the selection
    // instead of opening the dictionary immediately (web parity).
    showPageSelectionTooltip({
      text,
      blockText,
      contextText,
      sentenceIndex,
      blockId,
      href,
      pageUrl: location.href,
      pageTitle: document.title,
      rect: range.getBoundingClientRect(),
    });
  };
  // pointerup handles both mouse and touch; defer so the selection is settled.
  document.addEventListener('pointerup', pageSelectionHandler, true);
}

function detachPageSelectionListener() {
  dismissPageSelectionTooltip();
  if (!pageSelectionHandler) return;
  document.removeEventListener('pointerup', pageSelectionHandler, true);
  pageSelectionHandler = null;
}

function onIntersect(entries) {
  if (!enabled || !panelOpen) return;
  let queued = false;
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const el = entry.target;
    if (tokenizedBlocks.has(el) || pendingBlocks.has(el)) continue;
    if (isHidden(el) || isInsideSkipped(el)) continue;
    pendingBlocks.add(el);
    queued = true;
  }
  if (queued) scheduleFlush();
}

function ensureIo() {
  if (!io) {
    io = new IntersectionObserver(onIntersect, { rootMargin: NEAR_VIEWPORT_MARGIN });
  }
  return io;
}

function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flushPending, FLUSH_DELAY);
}

async function flushPending() {
  flushTimer = null;
  if (!enabled || !panelOpen || tokenizing || pendingBlocks.size === 0) return;
  tokenizing = true;
  const blocks = [...pendingBlocks];
  pendingBlocks.clear();
  try {
    const blocksWithNodes = [];
    const emptyBlocks = [];
    for (const block of blocks) {
      if (tokenizedBlocks.has(block)) continue;
      if (block.__lpvOriginalHtml === undefined) block.__lpvOriginalHtml = block.innerHTML;
      // Strip any existing <ruby> markup from the block's own runs BEFORE
      // building them, so the tokenizer renders fresh ruby from the token
      // pronunciation instead of the page's reading double-rendering (or
      // leaving stray <rp> parens). __lpvOriginalHtml was captured above, so
      // restoreTokens/render keep the original ruby-bearing HTML on close.
      stripRuby(block);
      // SPEC-135 EXT-9: tag the block with the L2 language (regional CJK glyph
      // domain) and base direction (RTL L2s) so the token runs it contains are
      // laid out correctly. The previous attributes are restored on cleanup.
      applyBlockDirection(block);
      // Split the block into paragraph runs so each is tokenized + stamped with
      // its own run id (data-lpv-run) — a bare <div> post body yields one block
      // per <br>-separated paragraph instead of one clumped block. getTextRuns
      // stops at descendant block elements, so a wrapper that owns its own
      // paragraphs (aozora main_text) tokenizes only those; descendant blocks
      // are handled by their own pass.
      const runs = getTextRuns(block);
      const nodeRuns = [];
      for (const run of runs) {
        const offsets=alignSourceOffsets(run.text,run.nodes.map(node=>({text:normalizeCaptureText(node.nodeValue||'')})));
        for (const [index,node] of run.nodes.entries()) nodeRuns.push({ node, runId: run.runId,runStart:offsets[index] });
      }
      if (nodeRuns.length > 0) {
        // Capture the block's *source* text once, before the text nodes are
        // replaced by token spans. The lookup context is served from this
        // stored value instead of re-reading the (now tokenized, ruby-laden)
        // DOM on every token click / selection (SPEC-033 context parity).
        if (block.__lpvSourceText === undefined) block.__lpvSourceText = getVisibleBlockText(block);
        blocksWithNodes.push({ block, nodeRuns });
        block.classList.add('lpv-page-tokenizing');
      } else {
        emptyBlocks.push(block);
        // Inspected once — don't re-discover persistent empty wrappers on
        // later mutations (they'd show up as repeat "no tokenizable text" scans).
        tokenizedBlocks.add(block);
        io?.unobserve(block);
      }
    }
    if (blocksWithNodes.length === 0) return;

    const nodeRunsList = blocksWithNodes.flatMap(({ nodeRuns }) => nodeRuns);
    const textNodes = nodeRunsList.map(({ node }) => node);


    // Only fetch texts not already in the token cache — repeats (the same
    // paragraph seen again, or a re-render after toggling phonetics) are free.
    const uniqueTexts = [...new Set(textNodes.map((node) => node.nodeValue))];
    const missing = uniqueTexts.filter((text) => !tokenCache.has(`${l2Code}:${text}`));
    if (missing.length > 0) {
      const results = await fetchTokensForTexts(missing, l2Code);
      if (!enabled) {
        for (const { block } of blocksWithNodes) {
          block.classList.remove('lpv-page-tokenizing');
          // Restore the original HTML (with any ruby stripped earlier) so a
          // mid-flush close never leaves the page ruby-less but un-tokenized.
          if (block.__lpvOriginalHtml !== undefined) block.innerHTML = block.__lpvOriginalHtml;
        }
        return; // toggled off mid-fetch — discard everything
      }
      missing.forEach((text, i) => {
        tokenCache.set(`${l2Code}:${text}`, results[i] || []);
      });
    }

    for (const { block, nodeRuns } of blocksWithNodes) {
      for (const { node, runId,runStart } of nodeRuns) {
        renderTextNode(node, mergeSavedPhrases(node.nodeValue, tokenCache.get(`${l2Code}:${node.nodeValue}`)), runId,runStart);
      }
      block.classList.remove('lpv-page-tokenizing');
      tokenizedBlocks.add(block);
      io?.unobserve(block);
    }

    // Lazy batch dictionary lookup for the words just tokenized (near-viewport
    // only). This populates the shared cache that powers the "Hard words only"
    // difficulty gate — identical pipeline to the video transcript. Only words
    // actually rendered are looked up, so the request is proportional to what
    // the learner can see.
    if (pageLookupWords.size > 0) {
      const words = [...pageLookupWords].map((word) => ({ text: word, l2Code: baseCode(l2Code) }));
      lookupPageWords(words).catch(() => {});
      pageLookupWords.clear();
    }
  } catch (err) {
    logwarn('Page tokenization failed:', err);
    for (const block of blocks) {
      block.classList.remove('lpv-page-tokenizing');
      // Leave the block unwatched: the next mutation re-discovers it, and
      // scrolling away and back retries it if the failure was transient.
      io?.unobserve(block);
    }
  } finally {
    tokenizing = false;
    if (enabled && pendingBlocks.size > 0) scheduleFlush();
  }
}

async function tokenizePage() {
  if (!enabled || !panelOpen) return;
  const ioInstance = ensureIo();
  const allCandidates = [...document.querySelectorAll(BLOCK_SELECTOR)];
  let hiddenCount = 0;
  let insideSkippedCount = 0;
  let nestedCount = 0;
  const skippedSamples = [];
  const leafVisible = [];
  for (const el of allCandidates) {
    if (tokenizedBlocks.has(el) || pendingBlocks.has(el)) continue;
    if (isHidden(el)) {
      hiddenCount++;
      if (skippedSamples.length < 5) skippedSamples.push(`${describeBlock(el)}:hidden`);
    } else if (isInsideSkipped(el)) {
      insideSkippedCount++;
      if (skippedSamples.length < 5) skippedSamples.push(`${describeBlock(el)}:insideSkipped`);
    } else if (hasVisibleBlockDescendant(el)) {
      // A wrapper with its own paragraph text (e.g. aozora's bare <div
      // class="main_text"> whose body paragraphs are direct children alongside
      // heading sub-blocks) is tokenized for its own runs; getTextRuns stops at
      // descendant blocks so only the wrapper's direct paragraphs are used.
      // A pure wrapper (all text inside descendant blocks) is skipped so its
      // leaf children are tokenized instead (ARCH-019 leaf-only filter).
      if (getTextRuns(el).length > 0) leafVisible.push(el);
      else {
        nestedCount++;
        if (skippedSamples.length < 5) skippedSamples.push(`${describeBlock(el)}:nested`);
      }
    } else {
      leafVisible.push(el);
    }
  }

  // Watch every leaf block for scroll-into-view; queue the ones already near
  // the viewport so the first render doesn't depend on the observer's async
  // initial callback. Off-screen blocks stay plain text until scrolled to —
  // lazy tokenization keeps the page fetch/render cost proportional to what
  // the user can actually see.
  let queued = 0;
  for (const el of leafVisible) {
    if (tokenizedBlocks.has(el) || pendingBlocks.has(el)) continue;
    ioInstance.observe(el);
    if (isNearViewport(el)) {
      pendingBlocks.add(el);
      queued++;
    }
  }
  if (queued > 0 || pendingBlocks.size > 0) scheduleFlush();
  log('[PAGE] tokenizePage scan', {
    candidates: allCandidates.length,
    hidden: hiddenCount,
    insideSkipped: insideSkippedCount,
    nestedPureSkipped: nestedCount,
    tokenizable: leafVisible.length,
  });
}

/** Push page-mode state to the side panel (via the background relay) so it
 *  can render the PagePanel when opened on this tab. Includes the page-lang
 *  vs L2 mismatch so the panel can warn before the user taps a token. */
function pushPageModeState() {
  // On a video host the side panel already owns the video mode (subtitles).
  // Pushing a page-mode state would flip the panel out of video mode and hide
  // the subtitles tab, so the page content script must not claim the mode. The
  // side panel still gets page data through the dedicated pageLookup message
  // and getPageTranslationSnapshot response.
  if (isVideoHost()) return;
  try {
    chrome.runtime.sendMessage({
      action: 'pageModeState',
      state: {
        mode: 'page',
        l1Code,
        l2Code,
        pageUrl: location.href,
        lookup: lastLookup,
        mismatch: pageLangMismatch(),
        pageTranslationStatus,
        pageTranslationError,
      },
    }).catch(() => {});
  } catch {}
}

function cleanup() {
  lifecycleGeneration++;
  initialized = false;
  enabled = false;
  pageLookupWords.clear();
  pageRunTexts.clear();
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (mutationTimer) {
    clearTimeout(mutationTimer);
    mutationTimer = null;
  }
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (io) {
    io.disconnect();
    io = null;
  }
  for (const block of pendingBlocks) block.classList.remove('lpv-page-tokenizing');
  pendingBlocks.clear();
  tokenizing = false;
  detachPageSelectionListener();
  restoreTokens();
  tokenCache.clear();
  savedWordIdByForm = new Map();
  savedWordsGen++;
  if (savedWordsRefreshTimer) {
    clearTimeout(savedWordsRefreshTimer);
    savedWordsRefreshTimer = null;
  }
  lastLookup = null;
  pageTranslationStatus = 'idle';
  pageTranslationError = null;
  window.dispatchEvent(new CustomEvent('lpv-page-dictionary-close'));
}

function restoreTokens() {
  for (const block of tokenizedBlocks) {
    clearBlockDirection(block);
    if (block.__lpvOriginalHtml !== undefined) {
      block.innerHTML = block.__lpvOriginalHtml;
    }
  }
  tokenizedBlocks.clear();
}

/**
 * SPEC-135 EXT-9: set the L2 `lang` (and `dir` for RTL L2s) on a block while it
 * is tokenized, remembering the host page's own values so cleanup restores them.
 */
function applyBlockDirection(block) {
  if (block.__lpvDirApplied) return;
  block.__lpvDirApplied = true;
  block.__lpvPrevDir = block.getAttribute('dir');
  block.__lpvPrevLang = block.getAttribute('lang');
  block.setAttribute('lang', glyphLangTag(baseCode(l2Code), false));
  if (isRTL(l2Code)) block.setAttribute('dir', 'rtl');
}

function clearBlockDirection(block) {
  if (!block.__lpvDirApplied) return;
  block.__lpvDirApplied = false;
  if (block.__lpvPrevDir === null || block.__lpvPrevDir === undefined) block.removeAttribute('dir');
  else block.setAttribute('dir', block.__lpvPrevDir);
  if (block.__lpvPrevLang === null || block.__lpvPrevLang === undefined) block.removeAttribute('lang');
  else block.setAttribute('lang', block.__lpvPrevLang);
  delete block.__lpvPrevDir;
  delete block.__lpvPrevLang;
}

function startObserver() {
  if (observer) return;
  observer = new MutationObserver(() => {
    if (!enabled || !panelOpen) return;
    clearTimeout(mutationTimer);
    mutationTimer = setTimeout(() => tokenizePage(), 400);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/** If init was cancelled by a transient lifecycle flap (generation bump /
 *  re-assert) but the panel is still open with the Page Translation tab active,
 *  re-run it shortly after so the page reader recovers on its own instead of
 *  staying disabled until the panel is closed/reopened. Guarded by initInFlight
 *  (never double-runs a concurrent init) and a bounded retry cap.
 *
 *  This is the "new page never visited before" recovery: on a cold page load the
 *  panel-open / page-translation-visibility / mode-pull messages race the async
 *  init, so a stale-generation check can abort init just after locale load.
 *  Aborting is CORRECT when the panel actually closed (panelOpen/tabOpen false)
 *  — that path is guarded below — but wrong when the panel is still open and a
 *  later re-assert simply superseded the running init. */
function maybeReinitAfterCancel() {
  if (!panelOpen || !pageTranslationTabOpen || enabled) return;
  if (reinitAttempts >= 3) {
    logwarn('[PAGE] init cancelled repeatedly; giving up on auto-reinit, awaiting a lifecycle re-assert', { reinitAttempts });
    return;
  }
  reinitAttempts++;
  // Delayed re-init. The `!initInFlight` check inside the callback (not here)
  // is what prevents a double-run: by the time it fires the current init's
  // finally has cleared initInFlight, so if a newer init is actively running it
  // is skipped, and if it completed, `enabled` guards it off.
  setTimeout(() => {
    if (panelOpen && pageTranslationTabOpen && !enabled && !initInFlight) {
      initialized = false;
      log('[PAGE] auto-reinit after init cancellation', { reinitAttempts });
      init();
    }
  }, 120);
}

async function init() {
  markLpvInjected('pageContent');
  if (initialized) return;
  initialized = true;
  initInFlight = true;
  const generation = lifecycleGeneration;
  try {
    // Page translation is a feature of the page, not of the video player, so it
    // must run on video hosts too (SPEC-086 §2.2: available on every ordinary
    // http/https page). Only Language Player's own assets and localhost are
    // skipped. On a video host the page content script tokenizes the page
    // (title/description/comments) for the popup dictionary and provides the
    // page-translation snapshot, while content-entry.js keeps owning the video
    // subtitles mode.
    if (isOwnHost() || isLocalhost()) {
      log(`[PAGE] init skipped: host=${location.hostname} (${isOwnHost() ? 'own asset' : 'localhost'})`);
      return;
    }
    if (isVideoHost()) {
      log(`[PAGE] init on video host ${location.hostname}: page translation + tokenization enabled`);
    }
    if (!panelOpen || !pageTranslationTabOpen) {
      log('[PAGE] init wait: panel open / page-translation tab not ready (skipping until lifecycle asserted)', { panelOpen, pageTranslationTabOpen });
      return;
    }

    const local = await chrome.storage.local.get(['l1Language', 'l2Language', 'showPhonetics', 'phoneticsMode', 'showTranslation', 'showGlossSaved', 'phoneticsScope', 'progressLevels', 'showDefinition', 'quizMode', 'byeonggi', 'useTraditional', 'extensionDisplaySettings']);
    if (generation !== lifecycleGeneration || !panelOpen || !pageTranslationTabOpen) {
      log('[PAGE] init cancelled before preferences completed', { generation, lifecycleGeneration, panelOpen, pageTranslationTabOpen });
      maybeReinitAfterCancel();
      return;
    }
    l1Code = local.l1Language || 'en';
    l2Code = local.l2Language || 'en';
    // SPEC-135 EXT-8: the tri-state setting wins; older installs that only have
    // the legacy boolean keep working.
    if (local.phoneticsMode === 'above' || local.phoneticsMode === 'replace' || local.phoneticsMode === 'off') {
      phoneticsMode = local.phoneticsMode;
      showPhonetics = phoneticsMode !== 'off';
    } else {
      phoneticsMode = local.showPhonetics === false ? 'off' : 'above';
      showPhonetics = local.showPhonetics !== false;
    }
    showGlossSaved = local.showGlossSaved !== false; // default on (apps/web parity)
    // SPEC-135 EXT-31: interlinear definition / quiz / hanja / script.
    const display = local.extensionDisplaySettings || {};
    showDefinition = local.showDefinition === true || display.showDefinition === true;
    quizMode = local.quizMode === true || display.quizMode === true;
    byeonggi = local.byeonggi !== false && display.byeonggi !== false;
    useTraditional = local.useTraditional === true || display.useTraditional === true;
    phoneticsScope = local.phoneticsScope === 'hard' ? 'hard' : 'all';
    const lv = (local.progressLevels || {})[l2Code];
    userLevel = (typeof lv === 'number' && lv >= 1 && lv <= 7) ? lv : 0;
    // SPEC-135 EXT-20: fall back to the learner's account level when this
    // device has none, so the hard-words gate matches web.
    if (userLevel === 0) {
      void fetchProgressLevel(l2Code).then((level) => {
        if (!level || !enabled) return;
        userLevel = level;
        try {
          chrome.storage.local.get('progressLevels').then(({ progressLevels }) => {
            chrome.storage.local.set({ progressLevels: { ...(progressLevels || {}), [l2Code]: level } });
          });
        } catch {}
        reRenderTokenPhonetics();
      });
    }
    await setLocale(l1Code);
    if (generation !== lifecycleGeneration || !panelOpen || !pageTranslationTabOpen) {
      log('[PAGE] init cancelled after locale load', { generation, lifecycleGeneration, panelOpen, pageTranslationTabOpen });
      maybeReinitAfterCancel();
      return;
    }

    enabled = true;
    pageTranslationStatus = 'ready';
    pageTranslationError = null;
    reinitAttempts = 0;
    // Warn BEFORE tokenizing when the page declares a language different from
    // the saved L2 — the side panel shows a banner with a one-tap switch.
    const mismatch = pageLangMismatch();
    if (mismatch) {
      logwarn(`[PAGE] ⚠️ page language ${mismatch.detected} ≠ saved L2 ${mismatch.saved} — tokenizing as ${l2Code} anyway; panel shows the mismatch banner`);
    }
    // Resolve saved words so the tokenizer can highlight + gloss them. Run in
    // parallel with tokenization rather than blocking the first render — if the
    // fetch lands after tokenizing, loadSavedWords re-renders the spans.
    loadSavedWords().catch(() => {});
    await tokenizePage();
    attachPageSelectionListener();
    pushPageModeState();
    startObserver();
  } finally {
    initInFlight = false;
  }
}

/**
 * Register the page reader's lifecycle listeners and start it.
 *
 * Extracted into a function so the bundle can bail out when it is executed a
 * second time in the same document (a manifest content-script injection racing
 * an on-demand background injection). Two copies would double every listener,
 * observer, timer and tokenization pass. See src/injection-marker.ts /
 * ARCH-019.
 */
function startPageContentScript() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'lpvInjectionPing') {
      // Per-bundle liveness probe for background.js's on-demand injection: only
      // answer for THIS bundle, so a live page-content cannot mask a dead
      // content-entry on a video host (or vice versa). Return without `true` on
      // a mismatch so the sender's promise resolves immediately (undefined)
      // instead of the port staying open.
      if (message.bundle === 'pageContent') sendResponse({ ok: true, bundle: 'pageContent' });
      return;
    }
    if (message.action === 'pageTokenizationOn') {
      log('[PAGE] legacy tokenization-on request received; lifecycle gate still required');
      initialized = false;
      init().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message.action === 'openPageModal') {
      log(`[PAGE] opening page modal: ${message.modal?.kind || 'unknown'}`);
      window.dispatchEvent(new CustomEvent('lpv-page-modal-open', { detail: message.modal }));
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'pageTokenizationOff') {
      log('[PAGE] toggle disabled from popup');
      cleanup();
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'panelOpenState') {
      panelOpen = message.open === true;
      if (!panelOpen) {
        // Side panel closed — stop all page tokenization/translation immediately.
        // The IntersectionObserver, MutationObserver, pending flush timers, and
        // token cache are all torn down and every token span is restored, so
        // scrolling no longer tokenizes any further page text.
        pageTranslationTabOpen = false;
        cleanup();
      } else if (pageTranslationTabOpen) {
        initialized = false;
        init();
      }
      sendResponse({ ok: true, enabled });
      return true;
    }
    if (message.action === 'pageTranslationVisibility') {
      pageTranslationTabOpen = message.open === true;
      // A `pageTranslationVisibility {open:true}` is sent by the side panel itself,
      // which is authoritative proof the side panel is open. If a stale
      // `panelOpenState {open:false}` (e.g. a port flap during panel boot on a
      // cold, never-visited page) arrived just before this, `panelOpen` is
      // wrongly false — trusting the side-panel request here recovers the page
      // reader instead of routing this into the `cleanup()` branch (which would
      // leave it disabled). A REAL close is still handled by the authoritative
      // `panelOpenState {open:false}` from the background.
      if (message.open === true) panelOpen = true;
      if (panelOpen && pageTranslationTabOpen) {
        initialized = false;
        init();
      } else {
        cleanup();
      }
      sendResponse({ ok: true, enabled });
      return true;
    }
    if (message.action === 'getPanelState') {
      // Video hosts co-inject content-entry.js, which owns the mode: 'video'
      // answer for getPanelState. chrome.tabs.sendMessage resolves with the FIRST
      // responder, so answering here (even with state: null) can mask
      // content-entry's real video result and leave the side panel stuck
      // resolving mode. Stay silent on video hosts — mirrors content-entry's own
      // PAGE_SCRIPT_ACTIONS silence for page-owned actions (commit 391272c1).
      if (isVideoHost()) {
        log('[PAGE] getPanelState: video host → staying silent (content-entry owns video mode)');
        return;
      }
      // Ordinary page: answer page mode when the panel is open.
      sendResponse({
        state: panelOpen && !isOwnHost() && !isLocalhost()
          ? { mode: 'page', l1Code, l2Code, pageUrl: location.href, lookup: lastLookup, mismatch: pageLangMismatch(), pageTranslationStatus, pageTranslationError }
          : null,
      });
      return true;
    }
    if (message.action === 'pageTranslationStart') {
      if (!enabled) {
        sendResponse({ ok: false, error: 'page interactivity is disabled' });
        return true;
      }
      pageTranslationStatus = 'ready';
      pageTranslationError = null;
      pushPageModeState();
      sendResponse({ ok: true });
      return true;
    }
    if (message.action === 'getPageTranslationSnapshot') {
      if (!enabled || !panelOpen || !pageTranslationTabOpen) {
        sendResponse({ ok: false, error: 'page translation is not active' });
        return true;
      }
      const blocks = getPageTranslationSnapshot();
      sendResponse({ ok: true, pageUrl: location.href, blocks });
      return true;
    }
    if (message.action === 'changeLanguage') {
      // One-tap switch from the side-panel mismatch banner (page mode). Persist
      // the preference; the storage.onChanged handler below re-inits with the
      // new L2.
      log(`[PAGE] language change via mismatch banner: ${message.l1 ?? l1Code} → ${message.l2}`);
      if (message.l1 && message.l1 !== l1Code) {
        l1Code = message.l1;
        try { chrome.storage.local.set({ l1Language: message.l1 }); } catch {}
      }
      if (message.l2 && message.l2 !== l2Code) {
        try { chrome.storage.local.set({ l2Language: message.l2 }); } catch {}
      }
      sendResponse({ success: true });
      return true;
    }
    if (message.action === 'pageFollowLink') {
      // "Follow link" from the side panel's dictionary card.
      if (message.href) location.href = message.href;
      sendResponse({ ok: true });
      return true;
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.pageTokenizationEnabled) {
      if (changes.pageTokenizationEnabled.newValue) {
        log('[PAGE] storage: legacy pageTokenizationEnabled → true; waiting for panel lifecycle gate');
        initialized = false;
        init();
      } else {
        log('[PAGE] storage: legacy pageTokenizationEnabled → false; restoring page');
        cleanup();
      }
    }
    if (area === 'local' && changes.l2Language && panelOpen && pageTranslationTabOpen) {
      l2Code = changes.l2Language.newValue || l2Code;
      cleanup();
      initialized = false;
      init();
    }
    if (area === 'local' && changes.showPhonetics && enabled) {
      showPhonetics = changes.showPhonetics.newValue !== false;
      // Purely visual toggle: re-render the ruby inside the existing token
      // spans. No restoreTokens() + tokenizePage() round-trip — the spans keep
      // their click listeners, off-screen blocks stay untouched, and nothing
      // is re-fetched or re-tokenized.
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.showDefinition && enabled) {
      showDefinition = changes.showDefinition.newValue === true;
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.quizMode && enabled) {
      quizMode = changes.quizMode.newValue === true;
      // A fresh quiz state: clear revealed blanks so the test restarts.
      for (const span of document.querySelectorAll('span.lpv-page-token')) delete span.__quizRevealed;
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.byeonggi && enabled) {
      byeonggi = changes.byeonggi.newValue !== false;
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.useTraditional && enabled) {
      useTraditional = changes.useTraditional.newValue === true;
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.phoneticsMode && enabled) {
      const raw = changes.phoneticsMode.newValue;
      phoneticsMode = raw === 'replace' ? 'replace' : raw === 'off' ? 'off' : 'above';
      showPhonetics = phoneticsMode !== 'off';
      // Pure visual change: rebuild the spans from their data-token (SPEC-135
      // EXT-8). No retokenize.
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.showGlossSaved && enabled) {
      showGlossSaved = changes.showGlossSaved.newValue !== false;
      // Purely visual toggle: add/remove the saved-word highlight + inline gloss
      // from the existing token spans (apps/web quick gloss setting).
      reRenderTokenPhonetics();
      if (showGlossSaved) refreshSavedL1Glosses();
    }
    if (area === 'local' && changes.phoneticsScope && enabled) {
      phoneticsScope = changes.phoneticsScope.newValue === 'hard' ? 'hard' : 'all';
      // On switching to "Hard words only", make sure already-tokenized text has
      // dictionary data (the gate needs it); on 'all' it's a pure visual change.
      if (phoneticsScope === 'hard') enqueueTokenizedPageLookups();
      reRenderTokenPhonetics();
    }
    if (area === 'local' && changes.progressLevels && enabled) {
      const lv = (changes.progressLevels.newValue || {})[l2Code];
      userLevel = (typeof lv === 'number' && lv >= 1 && lv <= 7) ? lv : 0;
      reRenderTokenPhonetics();
    }
    // SPEC-135 EXT-7: a save/unsave in the dictionary popup (or any other
    // extension context) bumps `savedWordsRevision`; refetch the maps and
    // re-render the tokens so a word highlights (or stops highlighting)
    // without a page reload.
    if (area === 'local' && changes.savedWordsRevision) {
      log('[PAGE] storage: savedWordsRevision changed — refreshing saved words');
      scheduleSavedWordsRefresh();
    }
    // SPEC-135 EXT-7: login/logout changes whose words are highlighted here.
    if (area === 'local' && changes.lpv_auth) {
      log('[PAGE] storage: auth changed — refreshing saved words');
      scheduleSavedWordsRefresh();
    }
  });
  init();
}

/**
 * Re-render ruby/furigana (and saved-word highlight + quick gloss) in the
 * existing token spans after a phonetics/saved-words/dictionary-cache change.
 * Each span carries its resolved token in `data-token`, so the re-render is a
 * pure DOM update — no tokenization, no network, no layout re-scan.
 */
function reRenderTokenPhonetics() {
  const spans = document.querySelectorAll('span.lpv-page-token');
  for (const span of spans) renderTokenSpanContent(span);
}

// ── Start (first execution of this bundle in this document only) ─────────
// The duplicate guard covers an on-demand injection that races the manifest
// content-script injection: the loser must not register a second copy of every
// listener/observer/timer.
if (isLpvInjected('pageContent')) {
  log('[PAGE] bundle already active in this document — skipping duplicate start');
} else {
  markLpvInjected('pageContent');
  startPageContentScript();
}
