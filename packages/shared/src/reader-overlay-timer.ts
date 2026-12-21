export const READER_OVERLAY_IDLE_MS = 3000;

/** Shared timeout behavior; platform views own the opacity transition. */
export function createReaderOverlayTimer(setVisible: (visible: boolean) => void) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    if (timeout !== undefined) clearTimeout(timeout);
    timeout = undefined;
  }
  return {
    reveal() {
      cancel();
      setVisible(true);
      timeout = setTimeout(() => {
        timeout = undefined;
        setVisible(false);
      }, READER_OVERLAY_IDLE_MS);
    },
    cancel,
  };
}
