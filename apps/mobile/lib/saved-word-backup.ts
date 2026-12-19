import * as SecureStore from 'expo-secure-store';
import { syncLogger } from '@/lib/logger';
import { createSavedWordSnapshotWriter } from './saved-word-snapshot';

export const SAVED_WORDS_KEY = 'zthSavedWords';
export const savedWordBackup = createSavedWordSnapshotWriter<object>(
  snapshot => SecureStore.setItemAsync(SAVED_WORDS_KEY, JSON.stringify(snapshot)),
  error => syncLogger.logwarn('[SavedWordsContext] snapshot write failed:', error), // non-info-level: storage failure needs stack trace
);
