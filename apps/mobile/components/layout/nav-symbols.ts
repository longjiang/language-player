import type { NavRouteId } from '@langplayer/shared';
import type { SFSymbol } from 'expo-symbols';

export const SF_SYMBOLS: Partial<Record<NavRouteId, SFSymbol>> = {
  dashboard: 'rectangle.grid.2x2',
  explore: 'safari',
  'live-tv': 'tv',
  'tv-shows': 'play.rectangle',
  channels: 'play.tv',
  'local-media': 'arrow.up.doc',
  reader: 'doc.text',
  'web-reader': 'globe',
  epub: 'book',
  'image-reader': 'photo',
  dictionary: 'book.closed',
  grammar: 'text.book.closed',
  'word-list': 'list.bullet.rectangle',
  'level-test': 'gauge',
  'learning-path': 'map',
  'study-time': 'clock',
  review: 'arrow.clockwise',
  tasks: 'checklist',
  'ai-chat': 'bubble.left',
  apps: 'square.grid.2x2',
};
