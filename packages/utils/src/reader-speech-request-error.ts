/** Personal cloud-speech reservation snapshot (never contains account identifiers). */
export interface ReaderSpeechUsage {
  used: number;
  limit: number;
  remaining: number;
  next_release_at: string | null;
  next_release_credits: number;
}

const reasons = ['account_24h', 'service_daily', 'service_monthly', 'account_rate', 'service_rate', 'provider_limit', 'service_busy'] as const;
export type ReaderSpeechLimitReason = typeof reasons[number];
export function parseReaderSpeechUsage(value: unknown): ReaderSpeechUsage | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<ReaderSpeechUsage>;
  if (![v.used, v.limit, v.remaining, v.next_release_credits].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) ||
      !v.limit || v.remaining !== Math.max(0, v.limit - v.used!) ||
      (v.next_release_at !== null && (typeof v.next_release_at !== 'string' || !Number.isFinite(Date.parse(v.next_release_at))))) return null;
  return {used:v.used!,limit:v.limit,remaining:v.remaining!,next_release_at:v.next_release_at,next_release_credits:v.next_release_credits!};
}
export function readerSpeechLimitMessage(reason?: ReaderSpeechLimitReason): string {
  return reason && reason !== 'service_busy' ? 'reader_voice.quota_' + reason : 'reader_voice.usage_limit';
}

/** Distinguish transient generation slot rejection from genuine limits. */
export class ReaderSpeechRequestError extends Error {
  constructor(readonly status: number, readonly queueBusy = false, readonly limitReason?: ReaderSpeechLimitReason, readonly usage?: ReaderSpeechUsage | null) { super('Reader speech request failed'); }
  get usageLimited() { return (this.status === 402 || this.status === 429) && !this.queueBusy; }
  /** Generation budget only: authenticated cache hits still work. */
  get generationLimited() { return this.usageLimited && (this.limitReason === "account_24h" || this.limitReason === "service_daily" || this.limitReason === "service_monthly"); }
  get throttle() { return this.usageLimited || [401,403,404].includes(this.status); }
}
export async function readerSpeechRequestError(response: Response): Promise<ReaderSpeechRequestError> {
  let queueBusy = false;
  let limitReason: ReaderSpeechLimitReason | undefined;
  let usage: ReaderSpeechUsage | null = null;
  if (response.status === 429 || response.status === 402) {
    try {
      const body = await response.json();
      queueBusy = body?.code === 'reader_queue_busy' || body?.error === 'Reader speech busy';
      if (reasons.includes(body?.limit_reason)) limitReason = body.limit_reason;
      else if (body?.code === 'reader_provider_limit' || response.status === 402) limitReason = 'provider_limit';
      usage = parseReaderSpeechUsage(body?.usage);
    } catch { /* generic or legacy response */ }
  }
  return new ReaderSpeechRequestError(response.status, queueBusy, limitReason, usage);
}
