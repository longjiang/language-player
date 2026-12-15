/**
 * Guards native menu dismissal against activating the UI beneath it.
 *
 * On iOS 26/27 the tap that dismisses a native UIMenu is also delivered to the
 * React Native Pressable under the finger (react-native#58983), so one tap
 * both closes the menu and runs the control below it. While a native menu is
 * open — and for a short window after it closes — the app swallows touches at
 * the root (MenuTapShield) and the shared Pressable ignores presses.
 *
 * The wrapper in components/ui/menu-view.tsx reports every menu's open/close.
 * Tracking ids (not a counter) means a menu unmounted while open cannot leave
 * the app permanently deaf.
 */

const openMenus = new Set<object>();
let suppressUntil = 0;

const CLOSE_SUPPRESSION_MS = 400;

/** Report that the native menu owned by `id` has opened. */
export function beginNativeMenu(id: object): void {
  openMenus.add(id);
}

/** Report that the native menu owned by `id` has closed. Keeps swallowing
 *  touches briefly so a dismissal tap already in flight cannot activate a
 *  control underneath. */
export function endNativeMenu(id: object, ms = CLOSE_SUPPRESSION_MS): void {
  openMenus.delete(id);
  suppressUntil = Math.max(suppressUntil, Date.now() + ms);
}

/** True while a native menu is open or its dismissal tap is still settling. */
export function isNativeMenuTapSuppressed(): boolean {
  return openMenus.size > 0 || Date.now() < suppressUntil;
}
