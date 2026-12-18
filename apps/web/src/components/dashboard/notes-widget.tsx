'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { FileText, NotebookPen } from 'lucide-react';
import type { Note, NoteListItem } from '@langplayer/shared';
import { apiClient } from '@langplayer/api-client';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { log, logwarn, logerr } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import {
  NOTE_PREVIEW_LIMIT,
  sortNotesNewestFirst,
  toNotePreview,
  type NotePreview,
} from './notes-ai-widgets/note-excerpt';
import { useScopedResource } from './notes-ai-widgets/use-scoped-resource';
import type { DashboardWidgetProps } from './widget-types';

/**
 * A 2×1 body (44px title strip plus roughly 90–160px of body at the dashboard
 * breakpoints) fits two compact title+excerpt rows. The fitted page size is
 * height-bound, so it is fixed at two; the carousel still pages through all
 * notes and hides its controls when there is only one page.
 */
/**
 * Notes — recent note previews for the current L2, newest first, with title
 * and a one-line excerpt (SPEC-146). A row opens that note in the Notes reader;
 * the empty state starts a new note through the reader's own create flow.
 */
export function NotesWidget({ refreshToken = 0, size }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();

  const sessionLoading = sessionStatus === 'loading';
  const userId = session?.user?.id ?? null;
  const signedIn = !sessionLoading && Boolean(userId);
  // Including the user id in the scope means a different account cannot reuse
  // the previous account's cached notes.
  const scopeKey = signedIn && userId ? `${userId}:${l2.code}` : null;

  const readerHref = `/${l1.code}/${l2.code}/reader`;
  const signInCallback = pathname ?? `/${l1.code}/${l2.code}/dashboard`;
  const notesPerPage = size?.rows === 2 ? 4 : 2;

  const loadNotes = useCallback(
    async (isStale: () => boolean): Promise<NotePreview[]> => {
      const list = await apiClient.get<NoteListItem[]>('/user-notes', {
        params: { l2: l2.code },
      });
      // A superseded request (L2 switch or newer refresh) stops before making
      // follow-up detail calls for the old pair.
      if (isStale()) return [];
      const recent = sortNotesNewestFirst(list ?? []).slice(0, NOTE_PREVIEW_LIMIT);
      if (recent.length === 0) return [];

      // The list route only returns id/title/created_on. Fetch the bodies of the
      // first few notes for excerpts; a failed detail keeps the title without an
      // excerpt instead of failing the whole widget.
      const details = await Promise.all(
        recent.map(async (note) => {
          if (isStale()) return null;
          try {
            return await apiClient.get<Note>(`/user-notes/${note.id}`);
          } catch (err) {
            logwarn('[LP Web] notes widget: note detail failed; keeping title only', {
              noteId: note.id,
              error: err instanceof Error ? err.message : String(err),
            }); // non-info-level: request failure — stack trace needed
            return null;
          }
        }),
      );
      if (isStale()) return [];

      log('[LP Web] notes widget: previews ready', {
        l2: l2.code,
        count: recent.length,
        withExcerpt: details.filter((note) => Boolean(note?.text)).length,
      });
      return recent.map((note, index) => toNotePreview(note, details[index]?.text));
    },
    [l2.code],
  );

  const { items, loading, error, retry } = useScopedResource<NotePreview>({
    name: 'notes widget',
    scopeKey,
    load: loadNotes,
    refreshToken,
  });

  // "Start a note" uses the same create request as the Notes reader's own New
  // button, then opens the created note through the reader's `noteId` deep
  // link (the reader shows an empty note in Edit mode — its new-note flow).
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const creatingRef = useRef(false);

  // A new language pair/account starts with a clean empty-state action.
  useEffect(() => {
    creatingRef.current = false;
    setCreating(false);
    setCreateFailed(false);
  }, [scopeKey]);

  const startNote = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setCreateFailed(false);
    log('[LP Web] notes widget: creating a new note', { l2: l2.code });

    try {
      const created = await apiClient.post<Note>('/user-notes', {
        title: t('msg.untitled_note'),
        text: '',
        translation: '',
        l2: l2.code,
      });
      log('[LP Web] notes widget: new note created', { noteId: created.id });
      router.push(`/${l1.code}/${l2.code}/reader?noteId=${created.id}`);
    } catch (err) {
      logerr('[LP Web] notes widget: create note failed', {
        error: err instanceof Error ? err.message : String(err),
      }); // non-info-level: request failure — stack trace needed
      creatingRef.current = false;
      setCreating(false);
      setCreateFailed(true);
    }
  }, [l1.code, l2.code, router, t]);

  return (
    <DashboardWidgetShell
      id="notes"
      title={t('title.notes')}
      titleHref={readerHref}
      icon={NotebookPen}
    >
      {sessionLoading ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          onSignIn={() =>
            router.push(`/login?callbackUrl=${encodeURIComponent(signInCallback)}`)
          }
        />
      ) : (loading && items.length === 0) || creating ? (
        <WidgetSkeleton variant="lines" />
      ) : error ? (
        <WidgetErrorState compact message={t('msg.failed_to_load_notes')} onRetry={retry} />
      ) : items.length > 0 ? (
        <WidgetCarousel
          items={items}
          stateKey={`notes:${userId}:${l2.code}`}
          ariaLabel={t('title.notes')}
          minItemWidth={150}
          maxItemsPerPage={3}
          itemsPerPage={notesPerPage}
          renderPage={(pageItems) => (
            <div className="flex min-h-0 flex-1 flex-col divide-y divide-border/60 px-0.5 py-1">
              {pageItems.map((note) => (
                <NoteRow key={note.id} note={note} l1Code={l1.code} l2Code={l2.code} />
              ))}
            </div>
          )}
        />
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
          action={{ label: t('action.start_note'), onClick: () => void startNote() }}
        />
      )}
    </DashboardWidgetShell>
  );
}

function NoteRow({
  note,
  l1Code,
  l2Code,
}: {
  note: NotePreview;
  l1Code: string;
  l2Code: string;
}) {
  const t = useT();
  const title = note.title.trim() || t('msg.untitled_note');
  // The accessible name carries the full title and excerpt (CSS truncation only
  // hides them visually); skip the repetition when the excerpt is the title.
  const label =
    note.excerpt && note.excerpt !== title ? `${title} — ${note.excerpt}` : title;

  return (
    <Link
      href={`/${l1Code}/${l2Code}/reader?noteId=${note.id}`}
      aria-label={label}
      className="flex min-h-0 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-0.5 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <FileText
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="truncate text-sm font-semibold leading-snug text-foreground">
          {title}
        </span>
        {note.excerpt && (
          <span dir="auto" className="truncate text-xs leading-snug text-muted-foreground">
            {note.excerpt}
          </span>
        )}
      </span>
    </Link>
  );
}
