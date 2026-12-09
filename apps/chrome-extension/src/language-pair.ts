/**
 * Language-pair validity helpers (SPEC-086 §2.4 first-run setup).
 *
 * The extension must never fall back to a default L1/L2 pair, so "has the
 * learner chosen a pair?" is decided in one place and shared by the side panel
 * (which shows the setup gate) and the content scripts (which must not run
 * detection/tokenization under a guessed language).
 */

import { CONTENT_L2S, SUPPORTED_L1S } from '@langplayer/shared';

/** True for a valid interface language (L1). */
export function isSupportedL1(code: unknown): code is string {
  return typeof code === 'string' && (SUPPORTED_L1S as readonly string[]).includes(code);
}

/** True for a language the extension can learn (L2). */
export function isSupportedL2(code: unknown): code is string {
  return typeof code === 'string' && (CONTENT_L2S as readonly string[]).includes(code);
}

/** A pair counts as chosen only when BOTH codes are valid for their role. */
export function hasChosenLanguagePair(l1Code: unknown, l2Code: unknown): boolean {
  return isSupportedL1(l1Code) && isSupportedL2(l2Code);
}

/** Best-effort L1 suggestion for the first-run picker: the browser UI language
 *  mapped onto the 18 supported interface locales. This only PRE-SELECTS the L1
 *  row — the learner still has to confirm, and no pair is persisted from it. */
export function browserSuggestedL1(): string {
  let raw = 'en';
  try {
    raw = (chrome.i18n.getUILanguage() || 'en').toLowerCase();
  } catch {}
  if (raw === 'zh') return 'zh-Hans';
  if (raw.startsWith('zh')) {
    // zh-CN / zh-SG / zh-Hans → Simplified; zh-TW / zh-HK / zh-Hant → Traditional.
    return /-(cn|sg|hans)$/.test(raw) ? 'zh-Hans' : 'zh-Hant';
  }
  const base = raw.split('-')[0];
  const exact = (SUPPORTED_L1S as readonly string[]).find((code) => code.toLowerCase() === raw);
  const byBase = (SUPPORTED_L1S as readonly string[]).find((code) => code.toLowerCase() === base);
  return exact || byBase || 'en';
}
