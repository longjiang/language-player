import { applyFilterAndSort,durationToSeconds,subtitleSearchLimit,subtitleSearchVisible,type SubtitleSearchPolicy, type SubsSearchSortKey } from './subs-search';
import { subtitleClip } from '@langplayer/shared';
import type { SubsSearchVideo } from '@langplayer/shared';
import { parseSubsL2, findMatchLine } from './subs-csv';
import { baseCode } from './language';
import { subsSearchAdvancedScope,excludesSubtitleMatch } from './subs-search-advanced';

export type ExampleFilters = {
  forms: boolean;
  category?: number;
  show?: number;
  categories?: number[];
  shows?: number[];
  excludeTerms?: string;
  sort: Exclude<SubsSearchSortKey, 'ai'> | 'title';
  filter?: 'all' | 'tvShows' | 'entertainment' | 'other';
  search?: string;
  /** Server-derived literal normal dictionary search terms for exact replay. */
  queryTerms?: string;
};
type Row = Omit<SubsSearchVideo, 'matchLineIndex' | 'subs_l2'> & { subs_l2: string };

export function reviewExampleScopes(options:ExampleFilters){
  if(options.category!==undefined&&options.categories!==undefined||options.show!==undefined&&options.shows!==undefined)throw Error('Conflicting search scopes');
  return {categories:options.categories??(options.category!==undefined?[options.category]:null),
          shows:options.shows??(options.show!==undefined?[options.show]:null),excludeTerms:options.excludeTerms??''};
}

export function reviewExampleQuery(
  l2: string,
  target: string,
  forms: string[],
  options: ExampleFilters,
  policy: SubtitleSearchPolicy={isPro:false,expand:false},
) {
  const requested=options.queryTerms!==undefined?options.queryTerms.split(','):[target,...(options.forms?forms:[])];
  const normalized=[...new Set(requested)].filter(t=>typeof t==='string'&&t.trim()&&t.length<=200&&!/[,?*_\x00]/.test(t));
  if(options.queryTerms!==undefined&&(normalized.length!==new Set(requested).size||normalized.join(',')!==options.queryTerms))throw Error('Invalid derived search terms');
  const terms=normalized.join(',');
  // Bound the existing transport size; do not silently clip the number of
  // normal forms or introduce an MCP-only result limit.
  if(!terms||new TextEncoder().encode(terms).length>4096)throw Error('Unsupported search terms');
  const q = new URLSearchParams({ terms, l2:baseCode(l2), limit: String(subtitleSearchLimit(policy)), context: '3' });
  const scopes=reviewExampleScopes(options);
  const {empty,categoryQuery,tvShowQuery}=subsSearchAdvancedScope('',scopes.categories,scopes.shows,scopes.excludeTerms,subtitleSearchLimit(policy));
  if(categoryQuery)q.set('category',categoryQuery);
  if(tvShowQuery)q.set('tv_show',tvShowQuery);
  return { terms, path: '/subs-search?' + q,empty };
}

/** The connected normal Videos tab, not the agent, determines which
 * supplied replay terms are allowed for its currently mounted exact entry. */
export function validReviewReplayTerms(terms:string,normal:readonly string[],saved:readonly string[]):boolean{
  const requested=terms.split(',');
  if(!terms||new TextEncoder().encode(terms).length>4096||new Set(requested).size!==requested.length)return false;
  const allowed=new Set([...normal,...saved]);
  return requested.every(term=>term.trim().length>0&&term.length<=200&&!/[,?*_\x00]/.test(term)&&allowed.has(term));
}

export function reviewExampleMatches(rows: Row[],terms:string,options:ExampleFilters,policy:SubtitleSearchPolicy={isPro:false,expand:false}) {
  const scopes=reviewExampleScopes(options);
  if(scopes.categories?.length===0||scopes.shows?.length===0)return [];
  const eligible = subtitleSearchVisible(rows
    .filter((row) => {
      if(scopes.categories&&!scopes.categories.includes(Number(row.category)))return false;
      if(scopes.shows&&!scopes.shows.includes(Number(row.tv_show)))return false;
      if (options.filter === 'tvShows') return row.tv_show!=null&&Number(row.tv_show)>0;
      const entertainment = Number(row.category) === 10 || Number(row.category) === 24;
      if (options.filter === 'entertainment') return entertainment;
      if (options.filter === 'other') return !entertainment;
      return true;
    })
    .flatMap((row) => {
      if (!/^[A-Za-z0-9_-]{11}$/.test(row.youtube_id)) return [];
      const lines = parseSubsL2(row.subs_l2);
      if(!lines.some(line=>terms.split(',').some(term=>line.line.toLowerCase().includes(term.trim().toLowerCase()))))return [];
      const index = findMatchLine(lines, terms),
        match = lines[index];
      const clip = subtitleClip(row.youtube_id, lines, index);
      if (!clip || !match || excludesSubtitleMatch(match.line,scopes.excludeTerms)) return [];
      const video: SubsSearchVideo = { ...row, category:row.category!=null?Number(row.category):null,tv_show:row.tv_show!=null?Number(row.tv_show):null,duration:durationToSeconds(row.duration),subs_l2: lines, matchLineIndex: index };
      return [
        {
          video,
          clip,
          line: match.line,
          identity: JSON.stringify([row.youtube_id, clip.start, clip.end, clip.timing, match.line]),
        },
      ];
    }),policy);
  // As on the review page, content pills precede the plan-specific cap.
  // Pro receives the normal pool; free users retain the existing quota.
  const ordered = applyFilterAndSort(
    eligible.map((row) => row.video),
    options.search ?? '',
    options.sort === 'title' ? 'ai' : options.sort,
    terms,
  );
  if (options.sort === 'title') ordered.sort((a, b) => a.title.localeCompare(b.title));
  return ordered.map((video) => eligible.find((row) => row.video === video)!);
}
