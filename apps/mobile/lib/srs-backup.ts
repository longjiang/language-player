import * as SecureStore from 'expo-secure-store';
import type { SrsProgressStore } from '@langplayer/shared';
import { syncLogger } from '@/lib/logger';
import { createBackupSnapshotWriter } from './backup-snapshot-writer';

export const SRS_PROGRESS_KEY = 'zthSrsProgress';
export const srsBackup = createBackupSnapshotWriter<SrsProgressStore>(
  snapshot => SecureStore.setItemAsync(SRS_PROGRESS_KEY, JSON.stringify(snapshot)),
  error => syncLogger.logwarn('[srs] snapshot write failed:', error), // non-info-level: storage failure needs stack trace
);
