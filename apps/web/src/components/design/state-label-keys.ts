import type { VisualStateId } from '@langplayer/shared';

/** Translation key for each semantic state heading in the Design Workbench. */
export const VISUAL_STATE_LABEL_KEYS = {
  'saved-word': 'label.saved_word_highlight',
  'key-term': 'label.key_term_highlight',
  'translation-highlight': 'label.translation_highlight',
  'muted-translation': 'label.muted_translation',
  'level-badge': 'label.level_badge',
  'selected-token': 'label.selected_token',
  'note-badge': 'label.note_badge',
} as const satisfies Record<VisualStateId, string>;
