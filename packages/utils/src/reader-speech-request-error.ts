/** Distinguish a short-lived generation slot rejection (no provider charge)
 * from access, provider credit/capacity or a true usage/rate limit. */
export class ReaderSpeechRequestError extends Error {
  constructor(readonly status: number, readonly queueBusy = false) { super('Reader speech request failed'); }
  get usageLimited() { return (this.status === 402 || this.status === 429) && !this.queueBusy; }
  get throttle() { return this.usageLimited || [401,403,404].includes(this.status); }
}
export async function readerSpeechRequestError(response: Response): Promise<ReaderSpeechRequestError> {
  let queueBusy = false;
  if (response.status === 429) {
    try {
      const body = await response.json();
      queueBusy = body?.code === 'reader_queue_busy' || body?.error === 'Reader speech busy';
    } catch { /* generic rate-limit response */ }
  }
  return new ReaderSpeechRequestError(response.status, queueBusy);
}
