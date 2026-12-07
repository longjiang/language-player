/**
 * Whether an image copied in another app can reach this page by pasting.
 *
 * On iPhone/iPad it cannot, and this is a WebKit policy, not a bug we can
 * work around:
 *
 * - WebKit offers the edit menu's **Paste** item only when the pasteboard holds
 *   text, a URL, or WebKit's own data. A photo copied in the Photos app (or a
 *   screenshot) is an image-only pasteboard, so the menu shows no Paste item at
 *   all — reproduced on an iPad, where long-pressing an editable box offered
 *   Copy / Define / Translate / Search / Web Search and no Paste.
 * - With no Paste item there is no paste gesture, so no `paste` event with the
 *   image ever reaches the page. A `contentEditable` target does not help, and
 *   `navigator.clipboard.read()` cannot read the image either (iOS Safari does
 *   not expose image types).
 *
 * `navigator.clipboard.read()` stays the working path on desktop Chromium,
 * Android Chrome and desktop Safari, so only the iOS family is reported here.
 *
 * iPadOS 13+ reports a desktop `Macintosh` user agent, so the two are told
 * apart by touch points: a Mac reports 0, an iPad reports several.
 */
export function isImagePasteUnavailable(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPod|iPad/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}
