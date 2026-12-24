/** Owner-reported audible screeches/static. Exact IDs, mirrored by Flask.
 * Check saved choices and memory-cached playback as well as fresh catalogs. */
export const BLOCKED_READER_VOICES = {
  '329ccd40-dd9a-5a6a-ba41-62630d87f43c': 'Linda I. Henderson',
  '77b713d0-047a-5a06-845f-9ae7b81f57ab': 'Grace Turner',
  'deb634dc-bd99-5267-a399-52d17c075ead': 'Elara A.',
  '6bb1991d-40e3-56d3-9849-11aa27958c15': 'Trevor K.',
} as const;
const NAMES = new Set<string>(Object.values(BLOCKED_READER_VOICES).map(name=>name.toLowerCase()));
export function blockedReaderVoice(id: string, name?: string): boolean {
  return Object.prototype.hasOwnProperty.call(BLOCKED_READER_VOICES,id.toLowerCase()) ||
    (!!name && NAMES.has(name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()));
}
