/**
 * Webpage dictionary bridge.
 *
 * The visible modal lives in an extension-origin iframe, so webpage CSS
 * cannot reach its DOM. This content script only owns the iframe lifecycle
 * and forwards lookup/follow-link events between page-content.js and the
 * isolated extension document.
 */

// ── On-demand injection marker ────────────────────────────────────────────
// Static manifest content_scripts only run on documents loaded AFTER install /
// update, so a tab that was already open when the extension was installed has
// no content script. background.js probes this marker before re-injecting the
// bundle on demand, so a tab is never injected twice. It is written both as a
// window global (debugging) and as a DOM attribute on <html>, because the probe
// runs through chrome.scripting and must not depend on which JS world it lands
// in — the DOM is shared. ARCH-019 / SPEC-086 §11.
window.__lpvInjected = window.__lpvInjected || {};
window.__lpvInjected.pageDictionary = true;
try {
  const injectedRoot = document.documentElement;
  if (injectedRoot) {
    const injectedBundles = new Set(
      (injectedRoot.getAttribute('data-lpv-injected') || '').split(',').filter(Boolean),
    );
    injectedBundles.add('pageDictionary');
    injectedRoot.setAttribute('data-lpv-injected', [...injectedBundles].join(','));
  }
} catch {}

const MESSAGE_SOURCE = 'language-player-page-dictionary';
const FRAME_ID = 'lpv-page-dictionary-frame';
const frameUrl = chrome.runtime.getURL('src/page-dictionary-frame.html');
let frame: HTMLIFrameElement | null = null;
let pendingMessage: unknown = null;

function setFrameInteractive(interactive: boolean) {
  if (!frame) return;
  frame.style.setProperty('pointer-events', interactive ? 'auto' : 'none', 'important');
  frame.style.setProperty('visibility', interactive ? 'visible' : 'hidden', 'important');
}

function sendToFrame(message: unknown) {
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage(message, new URL(frameUrl).origin);
}

function ensureFrame() {
  if (frame) return frame;
  frame = document.createElement('iframe');
  frame.id = FRAME_ID;
  frame.title = 'Language Player dictionary';
  frame.src = frameUrl;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = [
    'position:fixed',
    'inset:0',
    'width:100vw',
    'height:100vh',
    'border:0',
    'margin:0',
    'padding:0',
    'z-index:2147483647',
    'background:transparent',
    'pointer-events:none',
    'visibility:hidden',
  ].join(';');
  frame.addEventListener('load', () => {
    if (pendingMessage) {
      sendToFrame(pendingMessage);
    }
  });
  (document.documentElement || document.body).appendChild(frame);
  return frame;
}

function openLookup(lookup: unknown) {
  pendingMessage = { source: MESSAGE_SOURCE, action: 'open', lookup };
  ensureFrame();
  setFrameInteractive(true);
  sendToFrame(pendingMessage);
}

function closeLookup() {
  pendingMessage = null;
  setFrameInteractive(false);
  sendToFrame({ source: MESSAGE_SOURCE, action: 'close' });
}

function openPageModal(modal: unknown) {
  pendingMessage = { source: MESSAGE_SOURCE, action: 'open-modal', modal };
  ensureFrame();
  setFrameInteractive(true);
  sendToFrame(pendingMessage);
}

window.addEventListener('lpv-page-dictionary-open', (event) => {
  openLookup((event as CustomEvent).detail);
});

window.addEventListener('lpv-page-dictionary-close', closeLookup);

window.addEventListener('lpv-page-modal-open', (event) => {
  openPageModal((event as CustomEvent).detail);
});

window.addEventListener('message', (event) => {
  if (!frame || event.source !== frame.contentWindow) return;
  if (event.origin !== new URL(frameUrl).origin) return;
  if (!event.data || event.data.source !== MESSAGE_SOURCE) return;

  if (event.data.action === 'close') {
    closeLookup();
    return;
  }
  if (event.data.action === 'page-modal-event') {
    chrome.runtime.sendMessage({ action: 'pageModalEvent', event: event.data.event }).catch(() => {});
    closeLookup();
    return;
  }
  if (event.data.action === 'follow-link' && typeof event.data.href === 'string') {
    closeLookup();
    location.href = event.data.href;
  }
});
