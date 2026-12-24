export type ReaderVoiceFilters = { accent: string; gender: string; useCase: string };
export const EMPTY_READER_VOICE_FILTERS: ReaderVoiceFilters = { accent: '', gender: '', useCase: '' };
export const readerVoiceFilterKey = (language: string) => 'lp:reader-voice-filters:' + language;
export function parseReaderVoiceFilters(raw: string | null): ReaderVoiceFilters {
  try {
    const value = JSON.parse(raw ?? '{}') as Partial<ReaderVoiceFilters> | null;
    const filters = {...EMPTY_READER_VOICE_FILTERS};
    for (const key of ['accent', 'gender', 'useCase'] as const) {
      if (typeof value?.[key] === 'string' && value[key].length <= 80) filters[key] = value[key];
    }
    return filters;
  } catch { return {...EMPTY_READER_VOICE_FILTERS}; }
}
