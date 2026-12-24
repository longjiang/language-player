export type ReaderVoiceFilters = { accent: string; gender: string; useCase: string; energy: string };
export const EMPTY_READER_VOICE_FILTERS: ReaderVoiceFilters = { accent: '', gender: '', useCase: '', energy: '' };
export const readerVoiceFilterKey = (language: string) => 'lp:reader-voice-filters:' + language;
export function parseReaderVoiceFilters(raw: string | null): ReaderVoiceFilters {
  try {
    const value = JSON.parse(raw ?? '{}') as Partial<ReaderVoiceFilters> | null;
    const filters = {...EMPTY_READER_VOICE_FILTERS};
    for (const key of ['accent', 'gender', 'useCase', 'energy'] as const) {
      if (typeof value?.[key] === 'string' && value[key].length <= 80) filters[key] = value[key];
    }
    if (!['', 'low','medium','high'].includes(filters.energy)) filters.energy = '';
    return filters;
  } catch { return {...EMPTY_READER_VOICE_FILTERS}; }
}
