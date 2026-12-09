/**
 * On-demand injection marker (ARCH-019 / SPEC-086 §11.1).
 *
 * Manifest `content_scripts` only run on documents loaded AFTER the extension
 * is installed/updated, so a tab that was already open has no content script.
 * background.js injects the missing bundles on demand and probes for these
 * markers first, so a bundle can never run twice in one document.
 *
 * Each bundle writes BOTH forms:
 *   - a DOM attribute on <html> (`data-lpv-injected`), which the
 *     chrome.scripting probe can always read because the DOM is shared across
 *     JS worlds; and
 *   - a `window.__lpvInjected.<bundle>` global, only visible inside the content
 *     script's own isolated world (used by the in-bundle duplicate guard).
 *
 * Both are stamped with the extension version, so a marker left behind by a
 * previous extension version can never make the new version's bundle bail out.
 *
 * Call it EARLY (at the top of the entry file) and again once the DOM is
 * available: a `document_start` script can run before `document.documentElement`
 * exists, in which case only the window marker is set at first.
 */

export type InjectedBundle = 'contentEntry' | 'pageContent' | 'pageDictionary';

function extensionVersion(): string {
  try {
    return chrome.runtime.getManifest().version || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** True when THIS extension version's bundle is already running in this
 *  document. Used by the in-bundle duplicate guard.
 *
 *  Both marker forms are checked: the window global (this isolated world) and
 *  the `data-lpv-injected` DOM token (shared across worlds). The DOM check is
 *  what stops a duplicate when a bundle is executed twice from different
 *  chrome.scripting/content-script worlds — the global would be invisible
 *  there, but the DOM token is not. */
export function isLpvInjected(bundle: InjectedBundle): boolean {
  const version = extensionVersion();
  try {
    if (((window as any).__lpvInjected || {})[bundle] === version) return true;
  } catch {}
  try {
    const root = document?.documentElement;
    if (!root) return false;
    return (root.getAttribute('data-lpv-injected') || '')
      .split(',')
      .map((token) => token.trim())
      .some((token) => token === `${bundle}@${version}`);
  } catch {
    return false;
  }
}

export function markLpvInjected(bundle: InjectedBundle): void {
  const version = extensionVersion();
  try {
    const globals = ((window as any).__lpvInjected = (window as any).__lpvInjected || {});
    globals[bundle] = version;
  } catch {}
  try {
    const root = document?.documentElement;
    if (!root) return;
    const tokens = new Set(
      (root.getAttribute('data-lpv-injected') || '').split(',').filter(Boolean),
    );
    // Replace any marker this bundle wrote for an older extension version.
    for (const token of [...tokens]) {
      if (token.split('@')[0] === bundle) tokens.delete(token);
    }
    tokens.add(`${bundle}@${version}`);
    root.setAttribute('data-lpv-injected', [...tokens].join(','));
  } catch {}
}
