import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { FileText, NotebookPen } from 'lucide-react-native';
import { apiClient } from '@langplayer/api-client';
import type { Note, NoteListItem } from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useT } from '@/hooks/use-t';
import {
  NOTE_PREVIEW_LIMIT,
  sortNotesNewestFirst,
  toNotePreview,
  type NotePreview,
} from '@/lib/dashboard-format';
import { log, logwarn, logerr } from '@/lib/logger';
import { readDashboardLocalNotes, verifyDashboardNoteIds } from '@/lib/dashboard-local-notes';
import { ICON_MUTED } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { useScopedResource } from './use-scoped-resource';
import { OfflinePreviewMessage, PreviewCue } from './preview-state';
import type { DashboardWidgetProps } from './widget-types';

/**
 * Notes — recent note previews for the current L2, newest first, with title
 * and a one-line excerpt (SPEC-146). A row opens that note in the Notes reader;
 * the empty state starts a new note through the reader's own create flow
 * (POST /user-notes then `/(tabs)/(reading)?noteId=<id>`).
 */
export function NotesWidget({ refreshToken = 0, size }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const offline = useEffectiveOffline();
  const { user, loading: authLoading } = useAuth();
  const signedIn = !authLoading && !!user;
  const userId = user?.id ?? null;
  // Including the user id in the scope means a different account cannot reuse
  // the previous account's cached notes.
  const scopeKey = signedIn && userId ? `${userId}:${l2Lang.code}` : null;
  const notesPerPage = size?.rows === 2 ? 4 : 2;

  const loadNotes = useCallback(
    async (isStale: () => boolean): Promise<NotePreview[]> => {
      if (!userId) return [];
      if (offline) return readDashboardLocalNotes(userId, l2Lang.code, isStale);
      let list: NoteListItem[];
      try {
        list = await apiClient.get<NoteListItem[]>('/user-notes', {
          params: { l2: l2Lang.code },
        });
      } catch (error) {
        const saved = await readDashboardLocalNotes(userId, l2Lang.code, isStale);
        if (saved.length > 0 || isStale()) return saved;
        throw error;
      }
      // A superseded request (L2 switch or newer refresh) stops before making
      // follow-up detail calls for the old pair.
      if (isStale()) return [];
      void verifyDashboardNoteIds(userId, l2Lang.code, (list ?? []).map(({ id }) => id), isStale);
      const recent = sortNotesNewestFirst(list ?? []).slice(0, NOTE_PREVIEW_LIMIT);
      if (recent.length === 0) return [];

      // The list route returns id/title/created_on only. Fetch the bodies of
      // the first few notes for excerpts; a failed detail keeps the title
      // without an excerpt instead of failing the whole widget.
      const details = await Promise.all(
        recent.map(async (note) => {
          if (isStale()) return null;
          try {
            return await apiClient.get<Note>(`/user-notes/${note.id}`);
          } catch (err) {
            logwarn('[LP Mobile] notes widget: note detail failed; keeping title only', {
              noteId: note.id,
              error: err instanceof Error ? err.message : String(err),
            }); // non-info-level: caught detail-fetch error — stack trace needed
            return null;
          }
        }),
      );
      if (isStale()) return [];
      log('[LP Mobile] notes widget: previews ready', {
        l2: l2Lang.code,
        count: recent.length,
        withExcerpt: details.filter((note) => Boolean(note?.text)).length,
      });
      return recent.map((note, index) => toNotePreview(note, details[index]?.text));
    },
    [l2Lang.code, offline, userId],
  );

  const { items, loading, error, retry } = useScopedResource<NotePreview>({
    name: 'notes widget',
    scopeKey,
    load: loadNotes,
    refreshToken,
  });

  // "Start a note" uses the same create request as the Notes reader's New
  // button, then opens the created note through the reader's `noteId` deep
  // link (the reader shows an empty note in Edit mode).
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const creatingRef = useRef(false);

  useEffect(() => {
    creatingRef.current = false;
    setCreating(false);
    setCreateFailed(false);
  }, [scopeKey]);

  const startNote = useCallback(async () => {
    if (offline || creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setCreateFailed(false);
    log('[LP Mobile] notes widget: creating a new note', { l2: l2Lang.code });
    try {
      const created = await apiClient.post<Note>('/user-notes', {
        title: t('msg.untitled_note'),
        text: '',
        translation: '',
        l2: l2Lang.code,
      });
      log('[LP Mobile] notes widget: new note created', { noteId: created.id });
      router.push(`/(tabs)/(reading)?noteId=${created.id}` as any);
    } catch (err) {
      logerr('[LP Mobile] notes widget: create note failed', {
        error: err instanceof Error ? err.message : String(err),
      }); // non-info-level: request failure — stack trace needed
      creatingRef.current = false;
      setCreating(false);
      setCreateFailed(true);
    }
  }, [l2Lang.code, offline, t]);

  return (
    <DashboardWidgetShell
      id="notes"
      title={t('title.notes')}
      onTitlePress={() => router.push('/(tabs)/(reading)' as any)}
      icon={NotebookPen}
      bodyClassName="px-0.5"
    >
      <PreviewCue saved={offline && items.length > 0} />
      {authLoading ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : (loading && items.length === 0) || creating ? (
        <WidgetSkeleton variant="lines" />
      ) : error && items.length === 0 ? (
        <WidgetErrorState compact message={t('msg.failed_to_load_notes')} onRetry={retry} />
      ) : items.length > 0 ? (
        <WidgetCarousel
          items={items}
          stateKey={`notes:${userId}:${l2Lang.code}`}
          ariaLabel={t('title.notes')}
          itemsPerPage={notesPerPage}
          renderPage={(pageItems) => (
            <View className="h-full flex-col gap-1 px-0.5 py-1">
              {pageItems.map((note, index) => (
                <NoteRow key={`${note.id}-${index}`} note={note} />
              ))}
            </View>
          )}
        />
      ) : offline ? (
        <OfflinePreviewMessage />
      ) : createFailed ? (
        <WidgetErrorState
          compact
          message={t('error.something_went_wrong')}
          onRetry={() => void startNote()}
        />
      ) : (
        <WidgetMessage
          compact
          message={t('msg.no_notes_yet')}
          action={{ label: t('action.start_note'), onPress: () => void startNote() }}
        />
      )}
    </DashboardWidgetShell>
  );
}

function NoteRow({ note }: { note: NotePreview }) {
  const t = useT();
  const title = note.title.trim() || t('msg.untitled_note');
  // The accessible name carries the full title and excerpt (the visual row
  // truncates only); skip the repetition when the excerpt is the title.
  const label = note.excerpt && note.excerpt !== title ? `${title} — ${note.excerpt}` : title;
  return (
    <Pressable
      onPress={() => router.push(`/(tabs)/(reading)?noteId=${note.id}` as any)}
      accessibilityRole="link"
      accessibilityLabel={label}
      className="min-h-0 flex-1 flex-row items-center gap-2 border-b border-border/60 px-2 py-0.5"
    >
      <FileText size={14} color={ICON_MUTED} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-semibold leading-snug text-foreground" numberOfLines={1}>
          {title}
        </Text>
        {note.excerpt ? (
          <Text className="text-xs leading-snug text-muted-foreground" numberOfLines={1}>
            {note.excerpt}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
