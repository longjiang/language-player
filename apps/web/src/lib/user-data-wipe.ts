'use client';

import { pushSettingsDiag } from '@langplayer/utils';
import type { KeyValueStorage } from '@langplayer/utils';
import { clearDashboardPreviews } from './dashboard-preview-cache';

/** Nuke all user-specific localStorage keys on logout / account deletion. */
const USER_LOCAL_KEYS = [
  'lp_settings',               // SettingsV2
  'zthSrsProgress',            // SRS cards + daily limit
  'zthSpeechSettings',         // speech settings
  'zthSavedWords',             // saved words
  'zthGrammarComplete',        // grammar study progress (device copy)
  'zthSavedWordsPendingOps',   // legacy saved-word queue
  'lpSavedWordsOwner',
  'lpSavedWordsPendingOwner',
  'lpSavedWordsAnonMerged',    // anonymous → account merge flag
  // Legacy Classic settings keys (migrated into lp_settings):
  'lp_show_translation',
  'lp_show_phonetics',
  'lp_use_traditional',
];

// `lp_settings_diag` (settings diagnostics ring buffer) is deliberately NOT in
// the wipe list — when settings reset to default, the ring buffer survives the
// wipe so the cause (logout wipe, dead-refresh-token auto sign-out, etc.) is
// still visible in the next boot's "[settings] recent diagnostics" log.
const diagStorage: KeyValueStorage = {
  // A throwing `localStorage` (a hardened browser, a full quota) must not escape
  // as a rejected promise from a synchronous adapter: diagnostics are a
  // convenience, and they used to break `pushSettingsDiag` / the boot path.
  getItem: (key) => {
    try {
      return Promise.resolve(localStorage.getItem(key));
    } catch {
      return Promise.resolve(null);
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* best effort */
    }
    return Promise.resolve();
  },
};

export function clearUserData(): void {
  void import('./saved-word-metadata-index').then(m=>m.webSavedWordMetadataStore.clear()).catch(()=>undefined);
  void import('./study-time').then(m=>m.purgeStudyTime()).catch(()=>undefined);
  const wipedAt = new Date().toISOString();
  clearDashboardPreviews();
  for (const key of USER_LOCAL_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // storage unavailable (privacy mode, etc.) — best effort
    }
  }
  // Per-user task state and its undrained ops (SPEC-111). Prefix sweep: the
  // textbook keys are `lp:textbook:<taskId>` and the queue is
  // `lp:task-sync:<userId>`, so neither can be listed exactly.
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith('lp:textbook:') ||
          key.startsWith('lp:task-sync:') ||
          key.startsWith('lp:ai-chat:'))
      ) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // best effort
  }
  // Per-user anonymous-merge flags (SPEC-062): lpSavedWordsAnonMerged:<userId>
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('lpSavedWordsAnonMerged')) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // best effort
  }
  // Record the wipe in the settings diagnostics ring buffer so a settings
  // reset caused by this wipe is explainable after the fact.
  void pushSettingsDiag(diagStorage, 'clearUserData — user data wiped (logout / account deletion / dead session)', {
    wipedAt,
    keys: USER_LOCAL_KEYS,
  });
}
