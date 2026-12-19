import AsyncStorage from '@react-native-async-storage/async-storage';
import { NOTE_PREVIEW_LIMIT, sortNotesNewestFirst, toNotePreview, type NotePreview } from '@/lib/dashboard-format';
import { getCachedNote, getCachedNotesList } from '@/lib/notes-storage';
import { getEntityCacheRow } from '@/lib/sync-db';
import { dashboardPreviewGeneration } from '@/lib/dashboard-preview-cache';

// Ownership evidence only, not a second list of titles or note bodies. The
// notes_list_ prefix is covered by the canonical sign-out wipe. Legacy Notes
// rows do not contain a trustworthy account identifier, so only IDs seen in a
// successful account request (or created in that account) are previewed.
const ownershipKey = (owner: string, l2: string) =>
  `notes_list_dashboard_owner_v1:${encodeURIComponent(JSON.stringify([owner, l2]))}`;

async function ownedDashboardNoteIds(owner: string, l2: string): Promise<number[]> {
  try {
    const raw = await AsyncStorage.getItem(ownershipKey(owner, l2));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.filter((id): id is number => Number.isSafeInteger(id)) : [];
  } catch { return []; }
}

export async function verifyDashboardNoteIds(
  owner: string,
  l2: string,
  ids: readonly number[],
  isStale: () => boolean,
  created = false,
): Promise<void> {
  const started = dashboardPreviewGeneration();
  if (!owner || isStale()) return;
  const previous = await ownedDashboardNoteIds(owner, l2);
  if (isStale() || dashboardPreviewGeneration() !== started) return;
  const keep = created ? previous : previous.filter((id) => id < 0);
  const allowed = [...new Set([...ids.filter(Number.isSafeInteger), ...keep])].slice(0, 1024);
  await AsyncStorage.setItem(ownershipKey(owner, l2), JSON.stringify(allowed)).catch(() => undefined);
}

/** SPEC-146: read the Notes reader’s canonical stores; never persist dashboard excerpts. */
export async function readDashboardLocalNotes(owner: string, l2: string, isStale = () => false): Promise<NotePreview[]> {
  const [list, owned] = await Promise.all([getCachedNotesList(l2), ownedDashboardNoteIds(owner, l2)]);
  const allowed = new Set(owned);
  const rows = sortNotesNewestFirst(list.filter((row) => allowed.has(row.id))).slice(0, NOTE_PREVIEW_LIMIT);
  if (isStale()) return [];
  const previews = await Promise.all(rows.map(async (row) => {
    const [note, entity] = await Promise.all([
      getCachedNote(row.id),
      getEntityCacheRow('note', String(row.id)).catch(() => null),
    ]);
    if (isStale() || entity?.deleted_at != null) return null;
    let title = note?.title ?? row.title;
    let text = note?.text;
    if (entity) {
      try {
        const patch = JSON.parse(entity.payload) as { title?: unknown; text?: unknown } | null;
        // The reader also merges partial SQLite changes over the saved body.
        if (typeof patch?.title === 'string') title = patch.title;
        if (typeof patch?.text === 'string') text = patch.text;
      } catch { /* a malformed patch must not hide an accessible note */ }
    }
    return toNotePreview({ ...row, title }, text);
  }));
  return isStale() ? [] : previews.filter((note): note is NotePreview => note !== null);
}
