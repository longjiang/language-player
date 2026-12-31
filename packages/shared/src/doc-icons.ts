/** SPEC-162. Article markup identifies a control, never a component or an asset URL. */
export function stripDocIcons(text: string): string {
  return text.replace(/\{@[a-z0-9-]+\}/g, '');
}

/** Only a label (bold or linked) may request artwork. Keep its accessible text. */
export function docControl(text: string) {
  const match = /^\{@([a-z0-9-]+)\}(.+)$/.exec(text);
  return match ? { icon: match[1]!, label: match[2]! } : undefined;
}

export function docSearchEntry<T extends { content: string }>(entry: T): T {
  return { ...entry, content: stripDocIcons(entry.content) };
}
