/** SPEC-156: portable, minimal product feedback contract. No account or URL data. */
export type SupportFeedbackKind = 'bug' | 'feature';
export type SupportFeedbackPlatform = 'web' | 'ios' | 'android' | 'extension';
export interface SupportFeedbackContext {
  platform: SupportFeedbackPlatform;
  version?: string;
  build?: string;
  browser?: string;
  osVersion?: string;
  l1?: string;
  l2?: string;
}
export interface SupportFeedbackDraft {
  kind: SupportFeedbackKind;
  summary: string;
  description: string;
}
export const SUPPORT_SUMMARY_LIMIT = 160;
export const SUPPORT_DESCRIPTION_LIMIT = 4000;
export const SUPPORT_SCREENSHOT_MAX_COUNT = 3;
export const SUPPORT_SCREENSHOT_MAX_BYTES = 512 * 1024;
export const SUPPORT_SCREENSHOT_INPUT_MAX_BYTES = 20 * 1024 * 1024;
export interface SupportScreenshotPart { part: Blob; byteSize: number; preview: string; }

export function supportScreenshotAttempts(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 40_000_000) {
    throw new Error('invalid_screenshot_dimensions');
  }
  return [1600, 1200, 900, 600].flatMap(max => {
    const scale = Math.min(1, max / Math.max(width, height));
    return [.86, .72, .58].map(quality => ({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)), quality,
    }));
  });
}

/** Idempotency key, not a secret or authorization token. Hermes and insecure
 * local HTTP do not always expose crypto.randomUUID; the fallback is only a
 * pseudo-random v4 identifier, with database conflict checking on reuse. */
export function makeSupportRequestId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  } catch { /* non-secure/dev context */ }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const r = Math.floor(Math.random() * 16);
    return (char === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

function validText(value: string, max: number): boolean {
  const text = value.trim();
  return !!text && !text.includes('\0') && [...text].length <= max;
}

export function canSubmitSupportFeedback(draft: SupportFeedbackDraft): boolean {
  return (draft.kind === 'bug' || draft.kind === 'feature') &&
    validText(draft.summary, SUPPORT_SUMMARY_LIMIT) && validText(draft.description, SUPPORT_DESCRIPTION_LIMIT);
}

/** Manifest extension versions are exactly four bounded numeric components. */
export function supportExtensionVersion(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{1,5}(\.\d{1,5}){3}$/.test(value) ? value : undefined;
}
export function supportVersion(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 40 && /^[0-9][A-Za-z0-9.+-]*$/.test(value) ? value : undefined;
}
export function supportBuild(value: unknown): string | undefined {
  const str = String(value ?? '');
  return /^\d{1,12}$/.test(str) ? str : undefined;
}
export function supportLanguage(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z]{2,3}(?:-[A-Za-z]{2,8}){0,2}$/.test(value) ? value : undefined;
}
export function supportOsMajor(value: unknown): string | undefined {
  const match = /^(\d{1,3})(?:\.|$)/.exec(String(value ?? ''));
  return match?.[1];
}
/** Raw UA never leaves the browser: return one coarse, allowlisted family. */
export function supportBrowser(userAgent: string): string {
  if (/Edg[\s/]|EdgiOS|EdgA/.test(userAgent)) return 'Edge';
  if (/SamsungBrowser/.test(userAgent)) return 'Samsung Internet';
  if (/OPR\/|Opera/.test(userAgent)) return 'Opera';
  if (/Firefox|FxiOS/.test(userAgent)) return 'Firefox';
  if (/Chrome|CriOS/.test(userAgent)) return 'Chrome';
  if (/Safari/.test(userAgent)) return 'Safari';
  return 'Other';
}

type SupportFetch = (input: string, init: RequestInit) => Promise<Response>;
export type SupportSubmitResult =
  | { ok: true; receiptId: string }
  | { ok: false; reason: 'conflict' | 'limit' | 'failure' };

export async function submitSupportFeedback(
  fetcher: SupportFetch, apiUrl: string, requestId: string,
  draft: SupportFeedbackDraft, context: SupportFeedbackContext, signal?: AbortSignal,
  screenshots: readonly SupportScreenshotPart[] = [],
): Promise<SupportSubmitResult> {
  if (!canSubmitSupportFeedback(draft)) return { ok: false, reason: 'failure' };
  if (screenshots.length > SUPPORT_SCREENSHOT_MAX_COUNT || screenshots.some(x =>
    x.part.type !== 'image/jpeg' || !Number.isSafeInteger(x.byteSize) || x.byteSize < 1 || x.byteSize > SUPPORT_SCREENSHOT_MAX_BYTES
  )) return { ok: false, reason: 'failure' };
  try {
    const report = JSON.stringify({ requestId, kind: draft.kind, summary: draft.summary.trim(), description: draft.description.trim(), context });
    let body: string | FormData = report;
    if (screenshots.length) {
      const multipart = new FormData();
      multipart.append('report', report);
      for (const shot of screenshots) multipart.append('file', shot.part);
      body = multipart;
    }
    const res = await fetcher(`${apiUrl}/support-feedback`, {
      method: 'POST',
      headers: screenshots.length ? {} : { 'Content-Type': 'application/json' },
      body,
      signal,
    });
    if (res.status === 409) return { ok: false, reason: 'conflict' };
    if (res.status === 429) return { ok: false, reason: 'limit' };
    if (!res.ok) return { ok: false, reason: 'failure' };
    const reply = await res.json();
    return typeof reply?.receiptId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(reply.receiptId)
      ? { ok: true, receiptId: reply.receiptId }
      : { ok: false, reason: 'failure' };
  } catch {
    return { ok: false, reason: 'failure' };
  }
}
