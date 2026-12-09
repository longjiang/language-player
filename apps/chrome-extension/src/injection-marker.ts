/**
 * On-demand injection marker (ARCH-019 / SPEC-086 §11.1).
 *
 * Manifest `content_scripts` only run on documents loaded AFTER the extension
 * is installed/updated, so a tab that was already open has no content script.
 * background.js injects the missing bundles on demand and probes for these
 * markers first, so a bundle can never run twice in one document.
 *
 * Each bundle must write BOTH forms:
 *   - a DOM attribute on <html> (`data-lpv-injected`), which the
 *     chrome.scripting probe can always read because the DOM is shared across
 *     JS worlds; and
 *   - a `window.__lpvInjected.<bundle>` global, which is only visible inside the
 *     content script's own isolated world (useful for debugging).
 *
 * Call it EARLY (at the top of the entry file) and again once the DOM is
 * available: a `document_start` script can run before `document.documentElement`
 * exists, in which case only the window marker is set at first.
 */

export type InjectedBundle = 'contentEntry' | 'pageContent' | 'pageDictionary';

export function markLpvInjected(bundle: InjectedBundle): void {
  try {
    const globals = ((window as any).__lpvInjected = (window as any).__lpvInjected || {});
    globals[bundle] = true;
  } catch {}
  try {
    const root = document?.documentElement;
    if (!root) return;
    const bundles = new Set(
      (root.getAttribute('data-lpv-injected') || '').split(',').filter(Boolean),
    );
    bundles.add(bundle);
    root.setAttribute('data-lpv-injected', [...bundles].join(','));
  } catch {}
}
