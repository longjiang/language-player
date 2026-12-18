/**
 * Tiny module-level events for the mobile dashboard (SPEC-146).
 *
 * The Header logo is outside the dashboard screen, so it cannot hold that
 * screen's ScrollView ref. It emits `scrollToTop` when the learner activates
 * the logo again while the dashboard is showing; the dashboard subscribes and
 * scrolls to the top (web's logo goes to /index instead — a documented
 * platform difference).
 */
type Listener = () => void;

const scrollToTopListeners = new Set<Listener>();

export function subscribeDashboardScrollToTop(listener: Listener): () => void {
  scrollToTopListeners.add(listener);
  return () => {
    scrollToTopListeners.delete(listener);
  };
}

/** Ask a mounted dashboard to scroll to the top. False when none is listening. */
export function requestDashboardScrollToTop(): boolean {
  if (scrollToTopListeners.size === 0) return false;
  for (const listener of scrollToTopListeners) listener();
  return true;
}
