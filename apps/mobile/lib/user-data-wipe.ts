/**
 * Logout user-data wipe.
 *
 * Removes every account-scoped local store (notes, saved words, progress,
 * SRS, settings, recent searches, sync.db, Ask-AI transcripts) and the content
 * directories those stores describe (imported books, local media) so switching
 * users never leaks the previous user's data. Also turns OFF the device-local
 * Offline Mode toggle so the next login isn't blocked by the network gate.
 *
 * Deliberately KEEPS: language preference, offline dictionaries, tokenizer
 * packs, tokenizer caches, and the study-mode preference.
 *
 * Textbook exercise state (`lp:textbook:*`) is NOT kept since SPEC-111: the
 * answers have a server copy, so keeping them would show the previous user's
 * drafts to the next account on a shared device. The device copy that matters
 * to a signed-out student is never wiped by a logout it did not have.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import { savedWordBackup } from './saved-word-backup';
import { SRS_PROGRESS_KEY, srsBackup } from './srs-backup';
import { log } from '@/lib/logger';
import { LIBRARY_DIR } from '@/lib/epub-store';
import { clearDashboardPreviews } from '@/lib/dashboard-preview-cache';
import { clearBookCovers } from '@/lib/book-cover-cache';
import { clearGalleryPreviews } from '@/lib/image-gallery-preview-cache';

/** Local media sandbox — mirrors `MEDIA_DIR` in hooks/use-local-media.ts. */
const LOCAL_MEDIA_DIR = `${FileSystem.documentDirectory}local-media/`;
import { openSyncDB } from '@/lib/sync-db';
import { resetSyncEngineForLogout } from '@/lib/sync-engine';
import { clearRecentSearchesStorage } from '@/lib/recent-searches-storage';
import { setOfflineModeEnabled } from '@/lib/offline-mode';
import { SUBSCRIPTION_CACHE_KEY } from '@/lib/subscription-cache';
import {
  GRAMMAR_PROGRESS_STORAGE_KEY,
  resetGrammarProgressCache,
} from '@/hooks/use-grammar-progress';

const SECURE_KEYS = [
  'lp_settings',               // SettingsV2
  SUBSCRIPTION_CACHE_KEY,      // last-confirmed subscription record (SPEC-053)
  'zthProgress',               // learning progress
  SRS_PROGRESS_KEY,            // SRS cards + daily limit
  'zthSavedWords',             // saved words
  'lpSavedWordsOwner',         // saved words backup owner
  'zthSavedWordsPendingOps',   // legacy saved-word queue
  'zthSpeechSettings',         // speech settings
];

const ASYNC_EXACT_KEYS = [
  'notes_active_note',         // last-open note
  'notes_sync_queue',          // legacy notes queue (pre-sync.db)
  'lp_epub_library_v1',        // bookshelf metadata
  'lp:srs-test-cache',         // per-card test results (derived from SRS cards)
  GRAMMAR_PROGRESS_STORAGE_KEY, // grammar study progress, device copy (SPEC-120/121)
];

const ASYNC_PREFIXES = [
  'notes_list_',               // note list cache per L2
  'note_',                     // note body cache per id
  'reader_anchor_note_',       // notes reader page anchors
  'reader_anchor_url_',        // web reader page anchors
  'lp:textbook:',              // task responses, attempts and timestamps (SPEC-111)
  'lp-ask-ai:',                // Ask-AI transcripts (keyed by video/book/image/note)
  'lp:ai-chat:',               // AI Chat conversation mirrors (SPEC-115)
];

/** Remove all account-scoped local user data. */
export async function wipeUserData(): Promise<void> {
  await import('./study-time').then(m=>m.purgeStudyTime()).catch(()=>undefined);
  await import('./saved-word-metadata-index').then(m => m.clearSavedWordMetadataIndex()).catch(() => undefined);
  const started = Date.now();
  await Promise.all([savedWordBackup.discard(), srsBackup.discard(), clearBookCovers().catch(() => {}), clearGalleryPreviews().catch(() => {}), clearDashboardPreviews().catch((error) => {
    log('[LP Mobile] logout wipe — dashboard preview cleanup failed:', String(error));
  })]);

  // Turn Offline Mode off FIRST so a crash mid-wipe can't leave the login
  // screen blocked by the network gate.
  try {
    await setOfflineModeEnabled(false);
  } catch {
    // best effort — the in-memory gate still flips via setOfflineModeEnabled
  }

  try {
    const keys = await AsyncStorage.getAllKeys();
    const toRemove = keys.filter(
      (k) =>
        ASYNC_EXACT_KEYS.includes(k) ||
        ASYNC_PREFIXES.some((p) => k.startsWith(p)),
    );
    if (toRemove.length > 0) await AsyncStorage.multiRemove(toRemove);
    log(`[LP Mobile] logout wipe — removed ${toRemove.length} AsyncStorage keys`);
  } catch (e) {
    log('[LP Mobile] logout wipe — AsyncStorage cleanup failed:', (e as Error)?.message ?? e);
  }

  for (const key of SECURE_KEYS) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // best effort
    }
  }
  await clearRecentSearchesStorage();
  // The device copy is gone above; drop the process-level copy too, so the next
  // account's chip does not briefly show this one's marks.
  resetGrammarProgressCache();

  try {
    const db = await openSyncDB();
    await db.execAsync(
      'DELETE FROM entity_cache; DELETE FROM outbox; DELETE FROM sync_meta;',
    );
  } catch (e) {
    log('[LP Mobile] logout wipe — sync.db cleanup failed:', (e as Error)?.message ?? e);
  }

  // Content directories. The metadata wiped above is what made these files
  // reachable, so leaving them behind leaks the previous user's content as
  // orphaned bytes — and for local media it is worse: `state.json` (a file, not
  // a key) would restore the previous user's video into the next user's player.
  // This is not a loss for the returning user: the metadata needed to use them
  // is already gone.
  for (const dir of [LIBRARY_DIR, LOCAL_MEDIA_DIR]) {
    try {
      await FileSystem.deleteAsync(dir, { idempotent: true });
      log(`[LP Mobile] logout wipe — removed ${dir}`);
    } catch (e) {
      log(`[LP Mobile] logout wipe — could not remove ${dir}: ${(e as Error)?.message ?? e}`);
    }
  }

  await resetSyncEngineForLogout();
  log(`[LP Mobile] logout wipe — done in ${Date.now() - started}ms`);
}
