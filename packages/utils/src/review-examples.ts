import { applyFilterAndSort, type SubsSearchSortKey } from './subs-search';
import { subtitleClip } from '@langplayer/shared';
import type { SubsSearchVideo } from '@langplayer/shared';
import { parseSubsL2, findMatchLine } from './subs-csv';

export type ExampleFilters = {
  forms: boolean;
  category?: number;
  show?: number;
  sort: Exclude<SubsSearchSortKey, 'ai'> | 'title';
  filter?: 'all' | 'tvShows' | 'entertainment' | 'other';
  search?: string;
};
type Row = Omit<SubsSearchVideo, 'matchLineIndex' | 'subs_l2'> & { subs_l2: string };

export function reviewExampleQuery(
  l2: string,
  target: string,
  forms: string[],
  options: ExampleFilters,
) {
  const terms = [...new Set([target, ...(options.forms ? forms : [])])]
    .filter((t) => typeof t === 'string' && t.trim() && t.length <= 70 && !/[,?*_]/.test(t))
    .slice(0, 12)
    .join(',');
  if (!terms) throw Error('No supported search term');
  const q = new URLSearchParams({ terms, l2, limit: '50', context: '3' });
  if (options.category) q.set('category', String(options.category));
  if (options.show) q.set('tv_show', String(options.show));

  return { terms, path: '/subs-search?' + q };
}

export function reviewExampleMatches(rows: Row[], terms: string, options: ExampleFilters) {
  const eligible = rows
    .filter((row) => {
      if (options.filter === 'tvShows') return !!row.tv_show;
      const entertainment = row.category === 10 || row.category === 24;
      if (options.filter === 'entertainment') return entertainment;
      if (options.filter === 'other') return !entertainment;
      return true;
    })
    .flatMap((row) => {
      if (!/^[A-Za-z0-9_-]{11}$/.test(row.youtube_id)) return [];
      const lines = parseSubsL2(row.subs_l2);
      const index = findMatchLine(lines, terms),
        match = lines[index];
      const clip = subtitleClip(row.youtube_id, lines, index);
      if (!clip || !match) return [];
      const video: SubsSearchVideo = { ...row, subs_l2: lines, matchLineIndex: index };
      return [
        {
          video,
          clip,
          line: match.line,
          identity: JSON.stringify([row.youtube_id, clip.start, clip.end, clip.timing, match.line]),
        },
      ];
    })
    .slice(0, 5);
  // As on the review page, content pills precede the free cap. Search and
  // sorting operate within the authorized list and cannot page around it.
  const ordered = applyFilterAndSort(
    eligible.map((row) => row.video),
    options.search ?? '',
    options.sort === 'title' ? 'ai' : options.sort,
    terms.split(',')[0]!,
  );
  if (options.sort === 'title') ordered.sort((a, b) => a.title.localeCompare(b.title));
  return ordered.map((video) => eligible.find((row) => row.video === video)!);
}
