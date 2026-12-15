/**
 * Gate for the Design Workbench (SPEC-142 Decision 1).
 *
 * React Native's `__DEV__` is true only in development builds. The screen
 * returns null and the About entry is hidden when this is false.
 */
export function isDesignWorkbenchEnabled(isDev: boolean = __DEV__): boolean {
  return isDev;
}
