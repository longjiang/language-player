/**
 * Webpage dictionary bridge.
 *
 * The visible modal lives in an extension-origin iframe, so webpage CSS
 * cannot reach its DOM. This content script only owns the iframe lifecycle
 * and forwards lookup/follow-link events between page-content.js and the
 * isolated extension document.
 */

import { markLpvInjected, isLpvInjected } from './injection-marker';
import { log, t } from './i18n';

const MESSAGE_SOURCE = 'language-player-page-dictionary';
const FRAME_ID = 'lpv-page-dictionary-frame';
const frameUrl = chrome.runtime.getURL('src/page-dictionary-frame.html');
let frame: HTMLIFrameElement | null = null;
let pendingMessage: unknown = null;
/** True once the iframe has loaded its extension-origin document. Posting to it
 *  before that targets the initial about:blank (parent origin) and Chrome logs a
 *  "target origin does not match the recipient window's origin" error; the
 *  pending message is delivered on load instead. */
let frameReady = false;

function setFrameInteractive(interactive: boolean) {
  if (!frame) return;
  frame.setAttribute('aria-hidden', String(!interactive));
  frame.style.setProperty('pointer-events', interactive ? 'auto' : 'none', 'important');
  frame.style.setProperty('visibility', interactive ? 'visible' : 'hidden', 'important');
}

function sendToFrame(message: unknown) {
  if (!frame?.contentWindow || !frameReady) return;
  frame.contentWindow.postMessage(message, new URL(frameUrl).origin);
}

function ensureFrame() {
  if (frame) return frame;
  frame = document.createElement('iframe');
  frame.id = FRAME_ID;
  // This frame also hosts Docs, Settings and account dialogs. Each dialog
  // announces its own localized heading inside the app frame.
  frame.title = t('appName');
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
    frameReady = true;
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

/**
 * Register the bridge's page-event listeners.
 *
 * Extracted into a function so the bundle can bail out when it is executed a
 * second time in the same document (a manifest content-script injection racing
 * an on-demand background injection): a second copy would register duplicate
 * listeners and create a duplicate modal iframe.
 */
function startPageDictionaryBridge() {
  // Liveness probe for background.js's on-demand injection. Without this
  // responder the background considered page-dictionary dead on every check,
  // cleared its marker and re-injected it — starting a SECOND bridge with its
  // own modal iframe (two stacked dictionary popups).
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.action !== 'lpvInjectionPing') return;
    if (message.bundle === 'pageDictionary') sendResponse({ ok: true, bundle: 'pageDictionary' });
    return;
  });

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

}

// ── Start (first execution of this bundle in this document only) ─────────
if (isLpvInjected('pageDictionary')) {
  log('page dictionary bridge already active in this document — skipping duplicate start');
} else {
  markLpvInjected('pageDictionary');
  startPageDictionaryBridge();
}
