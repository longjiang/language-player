// Subtitle file extensions
const subtitleExtensions = [
    '.ass',
    '.cap',
    '.dfxp',
    '.dks',
    '.idx',
    '.itt',
    '.jss',
    '.lrc',
    '.mks',
    '.mpl',
    '.pjs',
    '.psb',
    '.qt.txt',
    '.qttext',
    '.rt',
    '.sbv',
    '.scc',
    '.smi',
    '.srt',
    '.ssa',
    '.stl',
    '.sub',
    '.sup',
    '.ttml',
    '.ttml2',
    '.usf',
    '.vtt',
    '.xml'
];

const BADGE_CHECK = "\u2713";  // ✓

// Keep track of detected subtitle URLs in memory
let detectedSubtitles = [];

// Listen for web requests that might be subtitle files
chrome.webRequest.onCompleted.addListener(
    (details) => {
        // Check if the URL contains a subtitle extension
        if (details.url && details.statusCode === 200 && details.tabId) {
            const url = details.url.toLowerCase();

            for (const ext of subtitleExtensions) {
                if (url.endsWith(ext)) {
                    // Store unique subtitle URLs
                    if (!detectedSubtitles.some(sub => sub.url === details.url)) {
                        const fileName = getFileNameFromUrl(details.url);
                        const extension = getExtensionFromUrl(details.url);

                        const subtitleEntry = {
                            tabId: details.tabId,
                            url: details.url,
                            fileName: fileName,
                            extension: extension,
                            timestamp: Date.now()
                        };

                        detectedSubtitles.push(subtitleEntry);

                        // Update the badge to show number of available subtitles
                        updateBadge();

                        // Forward subtitle to content script for transcript panel
                        chrome.tabs.sendMessage(details.tabId, {
                            action: 'subtitleDetected',
                            url: details.url,
                            fileName: fileName,
                            extension: extension
                        }).catch(() => {
                            // Content script may not be ready yet; that's ok
                        });

                        break;
                    }
                }
            }
        }
    },
    {urls: ["http://*/*", "https://*/*"]}
);

// Track tabs where content script is ready
const readyTabs = new Set();
const tabIdMap = {};

// ── On-demand content-script injection (SPEC-086 §11 / ARCH-019) ─────────────
// Manifest `content_scripts` only run on documents loaded AFTER the extension is
// installed/updated. A tab that was already open at install has no content
// script, so every chrome.tabs.sendMessage to it rejects with "Could not
// establish connection. Receiving end does not exist." — the side panel could
// then neither read the page nor tokenize it until the learner reloaded the tab.
// We inject the same bundles the manifest declares, but only the ones the tab is
// missing, and never twice: the injected bundles set a marker in their isolated
// world and we probe it before injecting.
const PAGE_SCRIPT_FILES = ['dist/page-content.js', 'dist/page-dictionary.js'];
const VIDEO_SCRIPT_FILES = ['dist/content.js'];
const CONTENT_CSS_FILES = ['dist/content.css'];
const VIDEO_HOST_RE = /(^|\.)(netflix\.com|primevideo\.com|amazon\.(com|co\.uk|de|co\.jp)|youtube\.com|disneyplus\.com|hulu\.com|max\.com|hbonow\.com|hbomax\.com)$/i;

/** Tabs whose content scripts we injected on demand after the fact. Used to tell
 *  the side panel that this tab predates the install, so it can offer a reload
 *  when detection still fails (e.g. Netflix needs its MAIN-world hook at
 *  document_start). Cleared on navigation/close. */
const injectedTabs = new Map(); // tabId -> { url, injectedAt }

/** Only ordinary http(s) pages can be scripted; chrome://, the Web Store and
 *  other privileged documents reject chrome.scripting calls. */
function isInjectableUrl(url) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
    // Chrome forbids scripting the Web Store (probe would reject). Treat it as
    // unsupported up front so the panel's retry loop is not burned on it.
    try {
        const host = new URL(url).hostname;
        if (host === 'chromewebstore.google.com' || host === 'chrome.google.com') return false;
    } catch {
        return false;
    }
    return true;
}

/** True when a SPECIFIC injected bundle is live in the tab.
 *
 *  The DOM marker alone is not enough: after the extension is reloaded or
 *  updated, the old content scripts are orphaned but their `data-lpv-injected`
 *  attribute survives on <html>, so a marker-only probe would skip injection
 *  and leave the panel dead on a tab that can never answer. Each ping names the
 *  bundle it is for and only that bundle's content script answers, so a live
 *  pageContent can never mask a dead contentEntry (or vice versa). */
async function isBundleLive(tabId, bundle) {
    try {
        // Bounded wait: a listener that keeps the message channel open without
        // answering (or an orphaned context) must not stall the panel's open.
        const res = await Promise.race([
            chrome.tabs.sendMessage(tabId, { action: 'lpvInjectionPing', bundle }),
            new Promise((resolve) => setTimeout(() => resolve(null), 500)),
        ]);
        return res?.bundle === bundle;
    } catch {
        // No receiver (or a different bundle answered nothing) → not live.
        return false;
    }
}

function isVideoHostUrl(url) {
    try {
        return VIDEO_HOST_RE.test(new URL(url).hostname);
    } catch {
        return false;
    }
}

/** Read the injected-bundle markers from the tab. The bundles write them both
 *  to a `window` global and as `data-lpv-injected` tokens `bundle@version` on
 *  <html>; the probe reads both because the DOM is shared across worlds, so the
 *  result is correct regardless of which world chrome.scripting lands in.
 *  Returns each bundle's marker version (null when absent), so callers can tell a
 *  live marker from one left behind by a previous extension version. */
async function probeContentScripts(tabId) {
    const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
            const versions = {};
            const html = document.documentElement;
            const tokens = ((html && html.getAttribute('data-lpv-injected')) || '')
                .split(',')
                .map((token) => token.trim())
                .filter(Boolean);
            for (const token of tokens) {
                const [bundle, version] = token.split('@');
                if (bundle && version) versions[bundle] = version;
            }
            const globals = window.__lpvInjected || {};
            for (const bundle of ['contentEntry', 'pageContent', 'pageDictionary']) {
                if (typeof globals[bundle] === 'string') versions[bundle] = globals[bundle];
            }
            return versions;
        },
    });
    return result?.result || {};
}

/** In-flight de-duplication: panel open + panel retry + onOpened can all ask at
 *  once, and a double injection would double every listener/timer. */
const ensureInFlight = new Map(); // tabId -> Promise<result>

function ensureContentScripts(tabId) {
    if (tabId == null) return Promise.resolve({ injected: false, reason: 'no-tab' });
    const running = ensureInFlight.get(tabId);
    if (running) return running;
    const task = doEnsureContentScripts(tabId).finally(() => ensureInFlight.delete(tabId));
    ensureInFlight.set(tabId, task);
    return task;
}

async function doEnsureContentScripts(tabId) {
    let tabUrl = '';
    let tabStatus = '';
    try {
        const tab = await chrome.tabs.get(tabId);
        tabUrl = tab?.url || tab?.pendingUrl || '';
        tabStatus = tab?.status || '';
    } catch {
        return { injected: false, reason: 'tab-gone' };
    }
    if (tabStatus === 'loading') {
        // The document has not finished loading, so its manifest content_scripts
        // are still going to be injected by Chrome. Injecting now would create a
        // second copy of every listener (the manifest injection cannot know
        // about ours), so wait for the normal injection instead.
        return { injected: false, reason: 'tab-loading', url: tabUrl };
    }
    if (!isInjectableUrl(tabUrl)) {
        console.log('[LP Extension] [BG] on-demand injection skipped (restricted url)', { tabId, tabUrl });
        return { injected: false, reason: 'restricted-url', url: tabUrl };
    }
    const alreadyInjected = injectedTabs.get(tabId);
    if (alreadyInjected && alreadyInjected.url === tabUrl) {
        // Same document, same service-worker lifetime: we injected it already.
        // Cheap and probe-independent, so a failing probe can never cause a
        // second injection (which would double every listener/timer).
        return { injected: false, reason: 'already-injected', url: tabUrl };
    }

    let state;
    try {
        state = await probeContentScripts(tabId);
    } catch (err) {
        console.log('[LP Extension] [BG] on-demand injection probe failed', { tabId, tabUrl, err: err?.message });
        return { injected: false, reason: 'probe-failed', url: tabUrl };
    }

    const videoHost = isVideoHostUrl(tabUrl);
    const currentVersion = chrome.runtime.getManifest().version;
    const requiredBundles = [
        'pageContent',
        'pageDictionary',
        ...(videoHost ? ['contentEntry'] : []),
    ];
    const present = requiredBundles.filter((bundle) => !!state[bundle]);
    const absent = requiredBundles.filter((bundle) => !state[bundle]);

    // Inject ONLY into a document that has never run our scripts. Injecting into
    // a document that already has them would coexist with the previous copy's DOM
    // listeners: an extension reload/update orphans the scripts but leaves their
    // listeners alive, so a second copy doubles every listener — for
    // page-dictionary that meant a second bridge, a second modal iframe and two
    // stacked dictionary popups. Such a tab needs a page reload instead; the
    // panel shows the reload hint.
    if (present.length > 0) {
        const staleVersions = present.filter((bundle) => state[bundle] !== currentVersion);
        if (staleVersions.length > 0) {
            console.log('[LP Extension] [BG] content scripts are from a previous extension version → reload needed', {
                tabId, tabUrl, currentVersion, markers: state, staleVersions,
            });
            return { injected: false, reason: 'needs-reload', staleVersions, url: tabUrl };
        }
        if (absent.length > 0) {
            console.log('[LP Extension] [BG] partial content-script state → reload needed', {
                tabId, tabUrl, currentVersion, markers: state, absent,
            });
            return { injected: false, reason: 'needs-reload', missing: absent, url: tabUrl };
        }
        const dead = [];
        for (const bundle of requiredBundles) {
            if (!(await isBundleLive(tabId, bundle))) dead.push(bundle);
        }
        if (dead.length > 0) {
            console.log('[LP Extension] [BG] content scripts present but not answering → reload needed', {
                tabId, tabUrl, currentVersion, dead,
            });
            return { injected: false, reason: 'needs-reload', dead, url: tabUrl };
        }
        return { injected: false, reason: 'already-injected', videoHost, url: tabUrl };
    }

    // No trace of our scripts in this document: the tab was open before the
    // extension was installed. Injecting the full set once is safe (nothing can
    // be duplicated), and later manifest injections for the same version bail
    // out through the bundles' isLpvInjected guard.
    const needPageScripts = requiredBundles.includes('pageContent');
    const needVideoScript = requiredBundles.includes('contentEntry');
    console.log('[LP Extension] [BG] tab has no content scripts → injecting on demand', {
        tabId, tabUrl, videoHost, bundles: requiredBundles,
    });

    // CSS first, so page tokens / the dictionary modal are styled the moment the
    // scripts render. insertCSS is idempotent enough for the once-per-tab case.
    try {
        await chrome.scripting.insertCSS({ target: { tabId }, files: CONTENT_CSS_FILES });
    } catch (err) {
        console.log('[LP Extension] [BG] on-demand insertCSS failed', { tabId, err: err?.message });
    }
    try {
        if (needPageScripts) {
            await chrome.scripting.executeScript({ target: { tabId }, files: PAGE_SCRIPT_FILES });
        }
        if (needVideoScript) {
            await chrome.scripting.executeScript({ target: { tabId }, files: VIDEO_SCRIPT_FILES });
        }
    } catch (err) {
        console.log('[LP Extension] [BG] on-demand injection failed', { tabId, tabUrl, err: err?.message });
        return { injected: false, reason: 'injection-failed', error: err?.message, url: tabUrl };
    }

    injectedTabs.set(tabId, { url: tabUrl, injectedAt: Date.now() });
    console.log('[LP Extension] [BG] on-demand content-script injection', {
        tabId,
        tabUrl,
        videoHost,
        injected: {
            pageContent: needPageScripts ? PAGE_SCRIPT_FILES : [],
            contentEntry: needVideoScript ? VIDEO_SCRIPT_FILES : [],
        },
    });
    return { injected: true, videoHost, url: tabUrl };
}

// ── Side panel (chrome.sidePanel) ─────────────────────────────────────────
// The side panel page (src/sidepanel.html) connects a long-lived runtime port
// on load and disconnects on close. Content scripts push panel state through
// runtime.sendMessage; we tag it with the sender's tabId and relay it over
// the port. We also tell the active tab's content script whether the side
// panel is open (gates ArrowUp/Down cue seeking and — critically — page
// tokenization: a tab must not tokenize unless the panel is genuinely open on
// it, per page-content's panelOpen + pageTranslationTabOpen lifecycle).
let sidePanelPort = null;
let sidePanelConnected = false;
/** True only while the side panel is actually open (shown) in a window. This
 *  mirrors the browser's real state via chrome.sidePanel.onOpened/onClosed and
 *  is reset synchronously on a tab switch, so a concurrent getSidePanelState
 *  from the side panel can NEVER claim the newly-activated tab (the bug where
 *  switching away from a page-translation tab tokenized the next page). */
let sidePanelOpen = false;
let sidePanelTabId = null;
let sidePanelWindowId = null;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'lpv-sidepanel') return;
  sidePanelPort = port;
  sidePanelConnected = true;
  // Tell the just-connected side panel whether the panel is open and on which
  // tab, so it can decide whether to pull/claim the active tab's state.
  try {
    port.postMessage({ action: 'sidePanelOpenState', open: sidePanelOpen, tabId: sidePanelTabId });
  } catch {}
  port.onDisconnect.addListener(() => {
    const previousTabId = sidePanelTabId;
    sidePanelPort = null;
    sidePanelConnected = false;
    // The side-panel document unloading (port end) also closes the panel. Leave
    // the tracked open state to chrome.sidePanel.onClosed, which fires reliably;
    // notify the panel's tab to restore in case onClosed didn't cover it.
    if (sidePanelOpen) {
      sidePanelOpen = false;
      sidePanelTabId = null;
      sidePanelWindowId = null;
      notifyTabPanelOpenState(previousTabId, false);
    }
  });
});

function notifyTabPanelOpenState(tabId, open) {
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, { action: 'panelOpenState', open }).catch(() => {
    // Content script may not be ready yet; that's ok.
  });
}

/** chrome.sidePanel.onOpened/onClosed are the real open/close signal and are
 *  re-registered on MV3 service-worker wake. onOpened may omit tabId for a
 *  global panel, so fall back to the window's active tab. */
if (chrome.sidePanel?.onOpened) {
  chrome.sidePanel.onOpened.addListener(async ({ tabId, windowId }) => {
    let resolvedTabId = tabId;
    if (resolvedTabId == null) {
      try {
        const [tab] = await chrome.tabs.query({ active: true, windowId });
        resolvedTabId = tab?.id ?? null;
      } catch {}
    }
    sidePanelOpen = true;
    sidePanelTabId = resolvedTabId;
    sidePanelWindowId = windowId;
    if (resolvedTabId != null) {
      // A tab that was already open when the extension was installed has no
      // content script; inject it before asserting the panel-open state so the
      // first pull resolves instead of failing until a page reload.
      await ensureContentScripts(resolvedTabId);
      notifyTabPanelOpenState(resolvedTabId, true);
    }
    try { sidePanelPort?.postMessage({ action: 'sidePanelOpenState', open: true, tabId: resolvedTabId }); } catch {}
  });
}
if (chrome.sidePanel?.onClosed) {
  chrome.sidePanel.onClosed.addListener(() => {
    const previousTabId = sidePanelTabId;
    sidePanelOpen = false;
    sidePanelTabId = null;
    sidePanelWindowId = null;
    if (previousTabId != null) notifyTabPanelOpenState(previousTabId, false);
    try { sidePanelPort?.postMessage({ action: 'sidePanelOpenState', open: false }); } catch {}
  });
}

/** Close the open side panel if any. onClosed performs the final state reset. */
function closeSidePanelIfOpen() {
  if (!sidePanelOpen || sidePanelWindowId == null) return;
  try {
    chrome.sidePanel.close({ windowId: sidePanelWindowId }).catch(() => {});
  } catch {}
}

// The extension action toggles the side panel natively (open when closed, close
// when open) via Chrome's openPanelOnActionClick behavior. This is reliable
// where our own sidePanelConnected flag is not — the MV3 service worker can be
// suspended/restarted and the side-panel port does not always disconnect, both
// of which previously left a stale "open" state that made a second click fail
// to open. The action click therefore needs no manual open/close handler.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function toggleSidePanel(tab) {
  if (!tab?.id) return;
  try {
    if (sidePanelOpen && chrome.sidePanel?.close) {
      // The manifest uses one global side panel. Closing by windowId works
      // across Chrome versions where close({ tabId }) rejects for a global
      // panel. This path is used by the keyboard commands (Alt+T etc.).
      console.log('[LP Extension] Toggle → closing side panel');
      const prevTabId = sidePanelTabId;
      const prevWindowId = sidePanelWindowId ?? tab.windowId;
      // Mark closed synchronously so a concurrent toggle/query sees it closed.
      sidePanelOpen = false;
      sidePanelTabId = null;
      sidePanelWindowId = null;
      notifyTabPanelOpenState(prevTabId, false);
      try { sidePanelPort?.postMessage({ action: 'sidePanelOpenState', open: false }); } catch {}
      await chrome.sidePanel.close({ windowId: prevWindowId });
    } else {
      console.log('[LP Extension] Toggle → opening side panel');
      sidePanelOpen = true;
      sidePanelTabId = tab.id;
      sidePanelWindowId = tab.windowId;
      await chrome.sidePanel.open({ tabId: tab.id });
      // onOpened also fires and notifies; a direct notify here covers the case
      // where the service worker is woken fresh (onOpened listener already
      // registered on wake) so the tab restores promptly.
      notifyTabPanelOpenState(tab.id, true);
    }
  } catch {}
}

// The extension icon toggles the side panel natively via
// chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }) above —
// clicking it opens a closed panel and closes an open one, with no manual
// open/close handler needed.

// The native side panel is global to a window. Close it when the user changes
// tabs so opening the panel on one reading page never affects other tabs.
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (!sidePanelOpen) return;
  if (tabId === sidePanelTabId) return;
  const previousTabId = sidePanelTabId;
  const panelWindowId = sidePanelWindowId ?? windowId;
  // Reset synchronously BEFORE closing so a concurrent getSidePanelState (from
  // the side panel's active-tab effect) never claims the new tab. The actual
  // close fires chrome.sidePanel.onClosed for the final teardown.
  sidePanelOpen = false;
  sidePanelTabId = null;
  sidePanelWindowId = null;
  notifyTabPanelOpenState(previousTabId, false);
  try { sidePanelPort?.postMessage({ action: 'sidePanelOpenState', open: false }); } catch {}
  chrome.sidePanel.close({ windowId: panelWindowId }).catch(() => {});
});

// Alt+T / Ctrl+Shift+Y — registered in manifest "commands".
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-panel' && command !== 'toggle-panel-alt') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await toggleSidePanel(tab);
});

// SPEC-153: normal new-tab open with an optional bounded best-effort seek.
 // Keep this separate from current-tab panelSeek. The content script itself
 // validates canonical media identity and current actual seekability; no
 // credentials, text, playback forcing, or unverified destination receives it.
async function openSavedSourceVideo(request, sender) {
    const extensionOrigin = chrome.runtime.getURL('');
    if (!sender.url?.startsWith(extensionOrigin)) return { opened: false };
    const { url, provider, mediaId, cueMs } = request;
    if (typeof url !== 'string' || !['prime-video', 'disney-plus', 'hulu', 'max'].includes(provider) ||
        !/^[A-Za-z0-9_-]{1,160}$/.test(mediaId || '') ||
        !Number.isSafeInteger(cueMs) || cueMs < 0 || cueMs > 604800000) return { opened: false };
    let parsed;
    try { parsed = new URL(url); } catch { return { opened: false }; }
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return { opened: false };
    const allowed = {
        'prime-video': ['primevideo.com','amazon.com','amazon.ca','amazon.co.uk','amazon.de','amazon.co.jp','amazon.fr','amazon.it','amazon.es','amazon.com.au','amazon.in','amazon.com.mx'],
        'disney-plus': ['disneyplus.com'], hulu: ['hulu.com'], max: ['max.com','hbomax.com','hbonow.com'],
    };
    if (!allowed[provider].some(host => parsed.hostname === host || parsed.hostname.endsWith('.' + host))) return { opened: false };
    const tab = await chrome.tabs.create({ url: parsed.href });
    const id = tab.id;
    if (id !== undefined) {
        // An opened provider is useful even if the content script/player isn't
        // ready, the media redirects, or the service worker goes idle.
        let attempts = 0;
        const attempt = async () => {
            if (++attempts > 10) return;
            try {
                const current = await chrome.tabs.get(id);
                if (current.url && new URL(current.url).hostname !== parsed.hostname) return;
                const result = await chrome.tabs.sendMessage(id, { action: 'seekSavedSourceVideo', url: parsed.href, provider, mediaId, cueMs });
                if (result?.done) return;
            } catch { /* still loading or already closed */ }
            setTimeout(attempt, 1200);
        };
        setTimeout(attempt, 1200);
    }
    return { opened: true };
}

// Listen for messages from popup and content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "openSavedSourceVideo") {
        openSavedSourceVideo(request, sender).then(sendResponse).catch(() => sendResponse({ opened: false }));
        return true;
    } else if (request.action === "panelState" || request.action === "pageModeState" || request.action === "pageLookup" || request.action === "pageModalEvent" || request.action === "playbackTime" || request.action === "studyInteraction") {
        // Content script → side panel relay (tagged with the sender tab).
        if (sidePanelPort && sender.tab?.id) {
            try {
                sidePanelPort.postMessage({ ...request, tabId: sender.tab.id });
            } catch {}
        } else {
            console.log('[LP Extension] [BG] relay SKIPPED', request.action, { hasPort: !!sidePanelPort, senderTabId: sender.tab?.id });
        }
        sendResponse({ ok: true });
        return true;
    } else if (request.action === "closePanel") {
        // Video change (e.g. YouTube SPA navigation to another video): close
        // the side panel so a left-running autoplay doesn't keep the panel
        // consuming tokenization / translation / subscription calls.
        closeSidePanelIfOpen();
        sendResponse({ ok: true });
        return true;
    } else if (request.action === "clearSubtitles") {
        detectedSubtitles = [];
        updateBadge();
        sendResponse({success: true});
    } else if (request.action === "removeSubtitle") {
        detectedSubtitles = detectedSubtitles.filter(sub => sub.url !== request.url);
        updateBadge();
        sendResponse({success: true});
    } else if (request.action === "getSubtitles") {
        sendResponse({subtitles: detectedSubtitles});
    } else if (request.action === "contentScriptReady") {
        if (sender.tab) {
            readyTabs.add(sender.tab.id);
            // Store the tab ID so the content script can retrieve it
            tabIdMap[sender.tab.id] = sender.tab.id;
        }
        sendResponse({ tabId: sender.tab?.id });
    } else if (request.action === "getTabId") {
        sendResponse(sender.tab?.id || null);
    } else if (request.action === "ensureContentScript") {
        // The side panel asks for on-demand injection when a message to the
        // active tab finds no receiver (pre-existing tab / extension reload).
        const tabId = request.tabId ?? sender.tab?.id;
        ensureContentScripts(tabId)
            .then((result) => sendResponse(result || {}))
            .catch((err) => sendResponse({ injected: false, reason: 'error', error: err?.message }));
        return true; // async
    } else if (request.action === "getSidePanelState") {
        // The side panel asks whether the panel is currently open and on which
        // tab, before it claims page-translation/subtitles mode on the active
        // tab. On a tab switch the background resets this synchronously, so a
        // stale side panel can never tokenize a tab the panel isn't on.
        // `injectedOnDemand` tells the side panel this tab predates the install
        // (or the extension was reloaded on it), so a still-empty detection
        // state can offer a page reload instead of looking broken.
        const queriedTabId = request.tabId ?? sidePanelTabId;
        sendResponse({
            open: sidePanelOpen,
            tabId: sidePanelTabId,
            injectedOnDemand: queriedTabId != null && injectedTabs.has(queriedTabId),
        });
    } else if (request.action === "loadSubtitlesInTab") {
        // Popup wants to load a specific subtitle in the active tab
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, {
                    action: 'loadSubtitles',
                    url: request.url,
                    fileName: request.fileName
                }).catch(() => {});
            }
        });
        sendResponse({success: true});
    } else if (request.action === "setBadge") {
        updateBadgeForTab(sender.tab?.id, request.found);
        sendResponse({success: true});
    } else if (request.action === "bgFetch") {
        const { url, method = 'GET', headers = {}, body, responseType } = request;
        fetch(url, { method, headers, body })
            .then(async (r) => {
                // SPEC-135 EXT-35: font subsets are binary; return base64 so the
                // sender can rebuild an ArrayBuffer for FontFace.
                if (responseType === 'base64') {
                    const buffer = await r.arrayBuffer();
                    const bytes = new Uint8Array(buffer);
                    let binary = '';
                    const CHUNK = 0x8000;
                    for (let i = 0; i < bytes.length; i += CHUNK) {
                        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
                    }
                    sendResponse({ ok: r.ok, status: r.status, base64: btoa(binary) });
                    return;
                }
                // SPEC-153: only a capability-confirmed lean shelf response
                // may be read. Never relay OCR from an old full-list server.
                const parsed = new URL(url);
                const leanShelf = parsed.origin === 'https://pythonvps.zerotohero.ca' && parsed.pathname === '/books' && parsed.searchParams.get('metadataOnly') === 'true';
                const metadataOnly = leanShelf && r.headers.get('X-LP-Metadata-Only') === '1';
                if (leanShelf && !metadataOnly) {
                    await r.body?.cancel().catch(() => {});
                    sendResponse({ ok: false, status: r.status, text: '' });
                    return;
                }
                const text = await r.text();
                sendResponse({ ok: r.ok, status: r.status, text, ...(metadataOnly ? { metadataOnly: true } : {}) });
            })
            .catch(err => sendResponse({ ok: false, status: 0, text: '', error: err.message }));
        return true; // async
    } else if (request.action === "mainWorldFetch") {
        const tabId = sender.tab?.id;
        if (!tabId) { sendResponse({ text: '' }); return; }
        chrome.scripting.executeScript({
            target: { tabId },
            func: (url) => {
                return new Promise((res) => {
                    const x = new XMLHttpRequest();
                    x.open('GET', url, true);
                    x.timeout = 10000;
                    x.onload = () => res(x.responseText || '');
                    x.onerror = () => res('');
                    x.ontimeout = () => res('');
                    x.send();
                });
            },
            args: [request.url],
            world: 'MAIN',
        }).then(results => {
            sendResponse({ text: results?.[0]?.result || '' });
        }).catch(err => {
            sendResponse({ text: '', error: err?.message });
        });
        return true; // async
    } else if (request.action === "setupNetflixInterceptor") {
        // Inject JSON.parse monkeypatch into Netflix's MAIN world.
        // Content scripts can't do this because they run in an isolated world,
        // and DOM <script> injection is blocked by Netflix's CSP.
        const tabId = sender.tab?.id;
        if (!tabId) { sendResponse({ success: false, error: 'No tab' }); return; }
        chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
                if (window.__lpvNetflixActive) return;
                window.__lpvNetflixActive = true;

                const originalParse = JSON.parse;
                let netflixSubsLoaded = false;

                JSON.parse = function(text) {
                    const data = originalParse(text);

                    if (!netflixSubsLoaded && data && data.result) {
                        const tracks = data.result.timedtexttracks
                            || data.result.textTracks
                            || data.result.timedTextTracks
                            || data.result.subtitleTracks
                            || data.result.ttTracks;

                        if (tracks && tracks.length > 0) {
                            netflixSubsLoaded = true;

                            const trackList = [];
                            for (let i = 0; i < tracks.length; i++) {
                                const t = tracks[i];
                                if (t.isNoneTrack) continue;

                                const dl = t.ttDownloadables || t.downloadables || {};
                                let url = '';
                                let fmt = '';
                                const formats = ['webvtt-lssdh-ios8', 'dfxp-ls-sdh', 'imsc1.1', 'simplesdh'];
                                for (let j = 0; j < formats.length; j++) {
                                    const d = dl[formats[j]];
                                    if (d) {
                                        const urls = d.downloadUrls || (d.urls ? d.urls.map(function(u) { return u.url; }) : []);
                                        if (urls.length > 0) {
                                            url = typeof urls[0] === 'string' ? urls[0] : Object.values(urls)[0];
                                            fmt = formats[j];
                                            break;
                                        }
                                    }
                                }

                                if (url) {
                                    trackList.push({
                                        language: t.language || t.languageCode || '',
                                        languageCode: t.language || t.languageCode || '',
                                        trackType: t.trackType || '',
                                        isNoneTrack: !!t.isNoneTrack,
                                        url: url,
                                        format: fmt,
                                    });
                                }
                            }

                            // Restore original JSON.parse IMMEDIATELY to avoid
                            // the wrapper overhead on every subsequent call.
                            // Netflix makes hundreds of JSON.parse calls during
                            // playback — the wrapper adds up and causes tab slowdown.
                            JSON.parse = originalParse;

                            window.postMessage({
                                source: 'lpv-netflix',
                                type: 'netflixTracks',
                                tracks: trackList,
                            }, '*');

                            console.log('[LP Extension] MAIN: intercepted ' + trackList.length + ' Netflix tracks, JSON.parse restored');
                        }
                    }

                    return data;
                };

                console.log('[LP Extension] MAIN: JSON.parse monkeypatch active');
            },
            world: 'MAIN',
        }).then(() => {
            sendResponse({ success: true });
        }).catch(err => {
            sendResponse({ success: false, error: err?.message });
        });
        return true; // async
    } else if (request.action === "netflixSeek") {
        // Seek the Netflix player using the exact approach from Language Reactor v5.1.8.
        // We access api.videoPlayer first, then call session/player methods on it.
        const tabId = sender.tab?.id;
        if (!tabId) { sendResponse({ success: false, error: 'No tab' }); return; }
        chrome.scripting.executeScript({
            target: { tabId },
            func: (timeSec) => {
                try {
                    // Language Reactor pattern: access .videoPlayer on the API object
                    const api = window.netflix?.appContext?.state?.playerApp?.getAPI?.();
                    if (!api?.videoPlayer) return 'no-api';

                    const vp = api.videoPlayer;
                    const sessions = vp.getAllPlayerSessionIds?.();
                    if (!sessions) return 'no-sessions';

                    // Filter for "watch" sessions (Netflix uses "watch-<id>" format)
                    const watch = sessions.filter(s => s.startsWith('watch'));
                    if (!watch[0]) return 'no-watch-session';

                    const player = vp.getVideoPlayerBySessionId?.(watch[0]);
                    if (!player?.seek) return 'no-seek-method';

                    // Netflix player seek expects milliseconds
                    player.seek(timeSec * 1000);
                    return 'netflix-videoplayer-seek';
                } catch (e) {
                    return 'error: ' + e.message;
                }
            },
            args: [request.timeSec],
            world: 'MAIN',
        }).then(results => {
            sendResponse({ success: true, method: results?.[0]?.result });
        }).catch(err => {
            sendResponse({ success: false, error: err?.message });
        });
        return true; // async
    } else if (request.action === "netflixProbeActiveTrack") {
        // Probe <video>.textTracks in MAIN world to find the active subtitle language.
        const tabId = sender.tab?.id;
        if (!tabId) { sendResponse({ language: null }); return; }
        chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
                try {
                    const video = document.querySelector('video');
                    if (!video || !video.textTracks) return null;
                    for (let i = 0; i < video.textTracks.length; i++) {
                        const track = video.textTracks[i];
                        // Netflix sets mode='showing' on the active subtitle track
                        if (track.mode === 'showing' && track.language) {
                            return track.language;
                        }
                    }
                    // Fallback: check for 'hidden' tracks (some Netflix versions)
                    for (let i = 0; i < video.textTracks.length; i++) {
                        const track = video.textTracks[i];
                        if (track.kind === 'subtitles' && track.language) {
                            return track.language;
                        }
                    }
                } catch (e) {}
                return null;
            },
            world: 'MAIN',
        }).then(results => {
            sendResponse({ language: results?.[0]?.result || null });
        }).catch(() => {
            sendResponse({ language: null });
        });
        return true; // async
    } else if (request.action === "netflixGetPlayerTime") {
        // Netflix's player API reports the media/content timeline, which can
        // differ from <video>.currentTime when ad breaks shift the element.
        const tabId = sender.tab?.id;
        if (!tabId) { sendResponse({ playerTime: null }); return; }
        chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
                try {
                    const api = window.netflix?.appContext?.state?.playerApp?.getAPI?.();
                    const vp = api?.videoPlayer;
                    const sessions = vp?.getAllPlayerSessionIds?.();
                    if (!sessions) return null;
                    const watch = sessions.filter(s => s.startsWith('watch'));
                    const player = vp?.getVideoPlayerBySessionId?.(watch[0]);
                    const ms = player?.getCurrentTime?.();
                    return typeof ms === 'number' && isFinite(ms) ? ms / 1000 : null;
                } catch (_) {
                    return null;
                }
            },
            world: 'MAIN',
        }).then(results => {
            sendResponse({ playerTime: results?.[0]?.result ?? null });
        }).catch(() => {
            sendResponse({ playerTime: null });
        });
        return true; // async
    }
    return true; // Keep message channel open for async response
});

// Clear detected subtitles when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
    clearDetectedSubtitlesByTab(tabId);
    injectedTabs.delete(tabId);
    ensureInFlight.delete(tabId);
    updateBadge();
});

// Clear detected subtitles when a tab is refreshed
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') {
        clearDetectedSubtitlesByTab(tabId);
        // A navigation gets fresh manifest content scripts, and the reload hint
        // no longer applies to the new document.
        injectedTabs.delete(tabId);
        updateBadge();
        // Close the side panel on page navigation. The panel's port stays
        // connected across a reload, so leaving it open would keep firing
        // tokenization / translation / subscription calls on a page the
        // learner has navigated away from (e.g. autoplay). Reopening is a
        // deliberate user action (icon / shortcut / token click).
        if (sidePanelOpen && tabId === sidePanelTabId) {
            closeSidePanelIfOpen();
        }
    } else if (changeInfo.status === 'complete') {
        // The panel can be opened while its tab is still loading: ensure() then
        // reports `tab-loading` and injects nothing. Retry injection once the
        // document is complete, then assert the panel-open state so the content
        // script can answer getPanelState (page-content.js requires panelOpen
        // before it reports page mode). Only while the panel is open on this tab.
        if (sidePanelOpen && tabId === sidePanelTabId) {
            ensureContentScripts(tabId)
                .then(() => notifyTabPanelOpenState(tabId, true))
                .catch(() => notifyTabPanelOpenState(tabId, true));
        }
    }
});

// Extract filename from URL
function getFileNameFromUrl(url) {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        const segments = pathname.split('/');
        const lastSegment = segments[segments.length - 1];

        // Return the filename or a default if empty
        return decodeURIComponent(lastSegment) || "subtitle";
    } catch (e) {
        return "subtitle";
    }
}

// Extract extension from URL
function getExtensionFromUrl(url) {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname.toLowerCase();

        for (const ext of subtitleExtensions) {
            if (pathname.endsWith(ext)) {
                return ext;
            }
        }
        return "";
    } catch (e) {
        return "";
    }
}

// Update badge with checkmark when subtitles are available
function updateBadge() {
  const found = detectedSubtitles.length > 0;
  chrome.action.setBadgeText({ text: found ? BADGE_CHECK : '' });
}

/** Per-tab badge (for YouTube where subs aren't detected via webRequest) */
function updateBadgeForTab(tabId, found) {
  if (!tabId) return;
  chrome.action.setBadgeText({ text: found ? BADGE_CHECK : '', tabId });
}

function clearDetectedSubtitlesByTab(tabId) {
    detectedSubtitles = detectedSubtitles.filter(sub => sub.tabId !== tabId);
    updateBadge();
}
