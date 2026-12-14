/** Publish the first token immediately, then coalesce bursts until completion. */
export function streamText(publish: (text: string) => void, intervalMs: number) {
  let text = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (pending) publish(text);
    pending = false;
  }

  function append(chunk: string) {
    if (!chunk) return;
    const first = !text;
    text += chunk;
    pending = true;
    if (first || !intervalMs) flush();
    else if (timer === undefined) timer = setTimeout(flush, intervalMs);
  }

  return { append, flush };
}
