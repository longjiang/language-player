/**
 * i18n helper — thin wrapper around chrome.i18n.getMessage().
 * Handles placeholder substitution by spreading array args.
 *
 * Supports runtime locale switching: when L1 changes, messages for the new
 * locale are loaded from _locales/{locale}/messages.json into a cache so
 * all subsequent t() calls use the selected language.
 *
 * Logging: exports log() / logwarn() / logerr() helpers gated by LOG_LEVEL.
 * Set LOG_LEVEL = 0 to disable all extension logs, 1 for errors only,
 * 2 for warnings+errors, 3 for everything (default).
 */

// ── Logging ────────────────────────────────────────────────────────────────

/**
 * Log level: 0=off, 1=errors, 2=warnings, 3=verbose.
 *
 * The level is decided by the build (`node apps/chrome-extension/build.mjs`
 * injects `__LPV_LOG_LEVEL__`): an unpacked/dev build is verbose (3) so the
 * extension can be debugged in place, a store build (`--store`) is errors-only
 * (1) so end users do not get the [SYNC]/[PUSH]/[CUE] trail in their console.
 *
 * Support escape hatch: a user can opt back into verbose logs on the shipped
 * build without a new release by running, in the extension's own console,
 *   chrome.storage.local.set({ logLevel: 3 })
 * and reloading the page (see the storage read at the bottom of this block).
 */
const DEFAULT_LOG_LEVEL = typeof __LPV_LOG_LEVEL__ === 'number' ? __LPV_LOG_LEVEL__ : 3;
let currentLogLevel = DEFAULT_LOG_LEVEL;

/** Set the active level (0–3). Invalid values are ignored. */
export function setLogLevel(level) {
  if (Number.isInteger(level) && level >= 0 && level <= 3) currentLogLevel = level;
}

/** The level currently in effect. */
export function getLogLevel() {
  return currentLogLevel;
}

const PREFIX = '[LP Extension]';

/** Verbose trace log — only shown at level 3 */
export function log(...args) {
  if (currentLogLevel >= 3) console.log(PREFIX, ...args);
}

/** Warning — shown at level 2 and above */
export function logwarn(...args) {
  if (currentLogLevel >= 2) console.warn(PREFIX, ...args);
}

/** Error — shown at level 1 and above */
export function logerr(...args) {
  if (currentLogLevel >= 1) console.error(PREFIX, ...args);
}

// Opt-in override from chrome.storage.local (support step, see above). Read once
// per context; a failure here must never break the extension.
try {
  chrome.storage.local.get('logLevel')
    .then(({ logLevel }) => { if (typeof logLevel === 'number') setLogLevel(logLevel); })
    .catch(() => {});
} catch {}

// ── i18n ───────────────────────────────────────────────────────────────────

/** Cache of messages loaded from _locales/{locale}/messages.json */
let runtimeMessages = null;

/** Monotonic counter bumped on every setLocale() call.
 *  React components use this to force re-render when the UI language changes. */
let _localeVersion = 0;

export function getLocaleVersion() {
  return _localeVersion;
}

/** Mapping from CSV-style locale codes to Chrome _locales/ directory names */
const CSV_TO_CHROME = {
  'en': 'en', 'zh-Hans': 'zh_CN', 'zh-Hant': 'zh_TW', 'ar': 'ar', 'de': 'de',
  'es': 'es', 'fr': 'fr', 'id': 'id', 'it': 'it', 'ja': 'ja', 'ko': 'ko',
  'nl': 'nl', 'pl': 'pl', 'pt': 'pt', 'ru': 'ru', 'th': 'th', 'tr': 'tr',
  'vi': 'vi',
};

/**
 * Load messages for a given CSV-style locale code into the runtime cache.
 * @param {string} localeCode - CSV-style code (e.g. 'zh-Hans', 'fr')
 */
export async function setLocale(localeCode) {
  const chromeLocale = CSV_TO_CHROME[localeCode] || localeCode;
  try {
    const url = chrome.runtime.getURL(`_locales/${chromeLocale}/messages.json`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const messages = await res.json();
    runtimeMessages = messages;
  } catch (err) {
    logwarn(`Failed to load locale "${chromeLocale}":`, err?.message);
    runtimeMessages = null;
  }
  _localeVersion++;
}

/**
 * Get a translated message by key.
 *
 * Priority:
 *   1. runtimeMessages cache — loaded by setLocale() for the user-selected
 *      extension language. This is the CORRECT language to show.
 *   2. chrome.i18n.getMessage() — fallback using the browser's UI language.
 *      Only used when runtimeMessages hasn't been loaded yet (e.g., before
 *      setLocale() completes) or when a key is missing from the loaded locale.
 *
 * Placeholder substitution:
 *   - Named placeholders ($word$, $lang$, etc.) are resolved using the
 *     placeholders config from the message entry (generated from en template).
 *   - Positional $1$, $2$ are used as fallback when no placeholders config exists.
 */
export function t(key, substitutions) {
  // 1. Runtime cache first — has the user-selected locale, NOT the browser's UI language.
  //    chrome.i18n.getMessage() only knows about the browser UI language and
  //    default_locale ("en"), so it must NOT take priority over runtimeMessages.
  if (runtimeMessages && runtimeMessages[key]) {
    const entry = runtimeMessages[key];
    let msg = entry.message;
    if (substitutions && substitutions.length > 0) {
      const placeholders = entry.placeholders;
      if (placeholders) {
        // Named placeholders: { word: { content: "$1" } } — map names to substitution indices
        for (const [name, config] of Object.entries(placeholders)) {
          const match = config.content?.match(/^\$(\d+)$/);
          if (match) {
            const idx = parseInt(match[1], 10) - 1; // "$1" → index 0
            if (idx >= 0 && idx < substitutions.length) {
              msg = msg.replace(`$${name}$`, substitutions[idx]);
            }
          }
        }
      } else {
        // Positional fallback: $1$, $2$, etc. (for messages without placeholders config)
        substitutions.forEach((val, i) => {
          msg = msg.replace(`$${i + 1}$`, val);
        });
      }
    }
    if (msg) return msg;
  }

  // 2. Fallback to Chrome's built-in i18n — uses browser UI language, not user-selected.
  //    Only reached when runtimeMessages hasn't been loaded or key is missing.
  //    Chrome's signature is getMessage(name, substitutions?, options?) where
  //    `substitutions` is a SINGLE string OR array — it must be passed whole, never
  //    spread. Spreading an array (getMessage(key, a, b)) makes the 3rd arg land in
  //    `options` and throws "No matching signature", which previously cascaded into
  //    a whole-panel crash/blank. Guard with try/catch too so a bad call can never
  //    take down the render tree.
  if (typeof chrome !== 'undefined' && chrome.i18n) {
    let msg = '';
    try {
      msg = substitutions && substitutions.length
        ? chrome.i18n.getMessage(key, substitutions)
        : chrome.i18n.getMessage(key);
      if (typeof msg !== 'string') msg = '';
    } catch (err) {
      logwarn(`i18n.getMessage failed for "${key}":`, err?.message);
      msg = '';
    }
    if (msg) return msg;
  }

  // 3. Final fallback
  return key;
}
