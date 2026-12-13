interface DirectoryEntry {
  channel_id: string;
  title?: string | null;
}

/** Share one directory request across a grid, without calling YouTube per card.
 * Keep only titles, and release the previous directory on a language change. */
export function createChannelTitleLookup(load: (language: string) => Promise<DirectoryEntry[]>) {
  let cached: { language: string; titles: Promise<Map<string, string>> } | undefined;
  return async (language: string, id: string) => {
    if (cached?.language !== language) {
      const titles = load(language).then((rows) => {
        const index = new Map<string, string>();
        for (const row of rows) {
          if (row.title) index.set(row.channel_id, row.title);
        }
        return index;
      });
      cached = { language, titles };
    }
    const request = cached;
    try {
      return (await request.titles).get(id);
    } catch {
      if (cached === request) cached = undefined;
      return undefined;
    }
  };
}
