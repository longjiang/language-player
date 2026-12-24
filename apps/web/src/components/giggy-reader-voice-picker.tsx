'use client';

import { useEffect, useRef, useState } from 'react';
import { SearchField } from '@/components/ui/search-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getGiggyReaderVoice, listGiggyReaderVoices, selectGiggyReaderVoice, type GiggyReaderVoice } from '@/lib/giggy-reader';

type Props = { preview: (done: () => void, interrupted: () => void) => void; stop: () => void; isSpeaking: boolean };
const SYSTEM = '__system__';

/** A separate local-development selector, not a system pronunciation setting. */
export function GiggyReaderVoicePicker({ preview, stop, isSpeaking }: Props) {
  const [selected, setSelected] = useState<GiggyReaderVoice | null>(null);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('narrator');
  const [offset, setOffset] = useState(0);
  const [voices, setVoices] = useState<GiggyReaderVoice[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewPending = useRef(false);

  useEffect(() => setSelected(getGiggyReaderVoice()), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setVoices([]);
    setNextOffset(null);
    void listGiggyReaderVoices(query, offset, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setVoices(result.voices);
      setNextOffset(result.nextOffset);
      // Refresh the selected ticket after account/catalog changes.
      const previous = getGiggyReaderVoice();
      const refreshed = result.voices.find(v => v.id === previous?.id);
      if (refreshed) {
        selectGiggyReaderVoice(refreshed);
        setSelected(refreshed);
      }
    }, () => {
      if (controller.signal.aborted) return;
      setVoices([]);
      setNextOffset(null);
      setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [query, offset]);

  const entries = selected && !voices.some(v => v.id === selected.id) ? [selected, ...voices] : voices;

  return (
    <div className="min-w-0 w-full max-w-full space-y-2">
      <label className="text-sm font-medium text-muted-foreground" htmlFor="giggy-reader-voice">Continuous reading voice</label>
      <p className="text-xs text-muted-foreground">Spanish cloud voice pilot. Selecting Giggy sends spoken sentences to its service; repeated audio is cached. System pronunciation is unchanged.</p>
      <form className="flex min-w-0 items-center gap-2" onSubmit={event => {
        event.preventDefault();
        setOffset(0);
        setQuery(input.trim() || 'narrator');
      }}>
        <SearchField
          type="search" aria-label="Search Spanish Giggy voices" value={input} maxLength={80}
          onChange={event => setInput(event.target.value)}
          onClear={() => { setInput(''); setOffset(0); setQuery('narrator'); }}
          clearLabel="Clear voice search" placeholder="Search Spanish voices"
          wrapperClassName="min-w-0 flex-1"
        />
        <button type="submit" className="shrink-0 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted">Search</button>
      </form>
      <Select value={selected?.id ?? SYSTEM} onValueChange={value => {
        const voice = entries.find(v => v.id === value) ?? null;
        previewPending.current = false;
        setPreviewFailed(false);
        stop();
        selectGiggyReaderVoice(voice);
        setSelected(getGiggyReaderVoice());
      }}>
        <SelectTrigger id="giggy-reader-voice" className="w-full min-w-0 max-w-full">
          <SelectValue className="min-w-0 flex-1 truncate" placeholder="System voice">
            {selected ? `${selected.name}${selected.recommended ? ' (suggested)' : ''}${selected.accent ? ` · ${selected.accent}` : ''}` : 'System voice (default)'}
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-[min(var(--radix-select-content-available-height),20rem)]">
          <SelectItem value={SYSTEM}>System voice (default)</SelectItem>
          {entries.map(v => (
            <SelectItem key={v.id} value={v.id}>
              <div className="min-w-0 flex-1">
                <div className="truncate">{v.name}{v.recommended ? ' (suggested)' : ''}</div>
                <div className="truncate text-xs text-muted-foreground">{[v.accent, v.useCase.replaceAll('_', ' '), v.gender].filter(Boolean).join(' · ')}</div>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {loading && <p className="text-xs text-muted-foreground" role="status">Loading Spanish voices…</p>}
      {error && <p className="text-xs text-muted-foreground" role="status">Cloud voices are unavailable. You can still use your system voice.</p>}
      {!loading && !error && voices.length === 0 && <p className="text-xs text-muted-foreground">No matching Spanish voices.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {offset > 0 && <button type="button" disabled={loading} className="text-sm underline" onClick={() => setOffset(Math.max(0, offset - 30))}>Previous</button>}
          {nextOffset !== null && <button type="button" disabled={loading} className="text-sm underline" onClick={() => setOffset(nextOffset)}>More voices</button>}
        </div>
        {selected && <button type="button" onClick={() => {
          if (isSpeaking) { previewPending.current = false; stop(); return; }
          previewPending.current = true;
          setPreviewFailed(false);
          preview(
            () => { previewPending.current = false; },
            () => {
              if (previewPending.current) setPreviewFailed(true);
              previewPending.current = false;
            },
          );
        }} disabled={loading || error}
          className="rounded-md border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">
          {isSpeaking ? 'Stop preview' : 'Test cloud voice'}
        </button>}
      </div>
      {selected && <p className="text-xs text-muted-foreground">The first generation uses credits; cached replays are free.</p>}
      {previewFailed && <p role="status" className="text-xs text-muted-foreground">Cloud preview stopped or was unavailable. Try the system voice or choose another narrator.</p>}
    </div>
  );
}
