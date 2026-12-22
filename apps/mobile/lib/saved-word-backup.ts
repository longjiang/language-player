import * as SecureStore from 'expo-secure-store';
import { syncLogger } from '@/lib/logger';
import { createBackupSnapshotWriter } from './backup-snapshot-writer';

export const SAVED_WORDS_KEY = 'zthSavedWords';
export const SAVED_WORDS_OWNER_KEY = 'lpSavedWordsOwner';
export const savedWordBackup = createBackupSnapshotWriter<{ owner: string; words: object }>(
  async snapshot => {
    if (await SecureStore.getItemAsync(SAVED_WORDS_OWNER_KEY) !== snapshot.owner) {
      await SecureStore.deleteItemAsync(SAVED_WORDS_KEY);
      await SecureStore.setItemAsync(SAVED_WORDS_OWNER_KEY, snapshot.owner);
    }
    await SecureStore.setItemAsync(SAVED_WORDS_KEY, JSON.stringify(snapshot.words));
  },
  error => syncLogger.logwarn('[SavedWordsContext] snapshot write failed:', error), // non-info-level: storage failure needs stack trace
);
