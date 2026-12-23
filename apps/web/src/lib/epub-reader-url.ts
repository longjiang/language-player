/** The shelf query is a one-time navigation intent, not a refresh override. */
export function consumeEpubShelfIntent(href: string): URL | null {
  const url = new URL(href);
  if (url.searchParams.get('view') !== 'shelf') return null;
  url.searchParams.delete('view');
  return url;
}
