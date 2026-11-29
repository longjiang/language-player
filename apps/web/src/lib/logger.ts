/**
 * Web app logger — thin wrapper around the shared logger in
 * @langplayer/utils (packages/utils/src/logger.ts). Binds the `[LP Web]`
 * prefix; the single app-wide switch (LOG_LEVEL) lives in the shared module.
 *
 * Control it with NEXT_PUBLIC_LOG_LEVEL=0|1|2|3, or at runtime from the
 * devtools console via setLogLevel(0|1|2|3).
 */

import { createLogger, getLogLevel, setLogLevel } from '@langplayer/utils';

/**
 * TEMPORARY (2026-08-14): quiet the verbose [LP Web] logs in development.
 *
 * Defaults the web app to level 2 (warnings + errors) instead of the shared
 * default 3 (verbose) so the session / savedWords / dictionary debug spam
 * stops. An explicit NEXT_PUBLIC_LOG_LEVEL (or EXPO_PUBLIC_LOG_LEVEL) still
 * wins, and setLogLevel(3) from the devtools console re-enables verbose
 * output at runtime. Remove this block to restore the shared default.
 */
const TEMP_WEB_DEV_LOG_LEVEL = 2;

try {
  const envLevel =
    process.env.NEXT_PUBLIC_LOG_LEVEL ?? process.env.EXPO_PUBLIC_LOG_LEVEL;
  if (process.env.NODE_ENV !== 'production' && envLevel === undefined) {
    setLogLevel(TEMP_WEB_DEV_LOG_LEVEL);
  }
} catch {
  // Runtime without a process polyfill — leave the shared default.
}

export const { log, logwarn, logerr } = createLogger('[LP Web]');
export { getLogLevel, setLogLevel };

/**
 * Expose the switch to the devtools console in development.
 *
 * `AGENTS.md` documents `setLogLevel(3)` as the way to see verbose logs at runtime, but nothing
 * put it on `window`, so the only way to reach it was an env var plus a dev-server restart. That
 * matters most when diagnosing a report from a running session — a missing recording, for
 * instance, is invisible unless these lines can be turned on without restarting anything.
 *
 * Development only, and it only ever changes how much this browser logs.
 */
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  (window as unknown as { setLogLevel?: typeof setLogLevel }).setLogLevel = setLogLevel;
}

/**
 * Per-aspect logger for the notes reader's text-file import pipeline
 * (ARCH-027 — per-aspect logging). Default-off; enable with
 * NEXT_PUBLIC_LOG_LEVEL_NOTES_IMPORT=3 or setLogLevel(3, 'notes-import').
 */
export const notesImportLogger = createLogger('[LP Web]', 'notes-import');

/**
 * Per-aspect logger for TTS voice selection (ARCH-027 / ARCH-031). Shows
 * which voice the quality-ranked auto-picker chose and why. Enable with
 * NEXT_PUBLIC_LOG_LEVEL_SPEECH=3 or setLogLevel(3, 'speech').
 */
export const speechLogger = createLogger('[LP Web]', 'speech');

/**
 * Per-aspect logger for the "Ask AI" chat session persistence (ARCH-027).
 * Traces every step of the web `localStorage` restore / save / clear flow in
 * `ai-explanation.tsx` — the storage key, the raw value read, the parsed and
 * filtered message counts, and the exact ordering of the restore-vs-save
 * effects. Enable with NEXT_PUBLIC_LOG_LEVEL_ASK_AI=3 or setLogLevel(3,
 * 'ask-ai').
 */
export const askAiLogger = createLogger('[LP Web]', 'ask-ai');

/**
 * Per-aspect logger for the settings modal (ARCH-027 / ADR-0042): open/close,
 * the resolved small/large shape, and category switches. Enable with
 * NEXT_PUBLIC_LOG_LEVEL_SETTINGS=3 or setLogLevel(3, 'settings') — the web app
 * defaults to level 2 in development, so plain `log()` is otherwise hidden.
 */
export const settingsLogger = createLogger('[LP Web]', 'settings');
