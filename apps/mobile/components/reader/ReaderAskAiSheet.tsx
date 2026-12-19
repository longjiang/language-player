import { AskAiDialog } from '@/components/AskAiDialog';
import { useT } from '@/hooks/use-t';
import { AiExplanation } from '@/components/dictionary/AiExplanation';
import {
  type AiFollowUpPreset,
  type ReaderAiContent,
} from '@langplayer/utils';
interface ReaderAskAiSheetProps {
  open: boolean;
  onClose: () => void;
  /** The reading subject (title) shown in the modal header. */
  title: string;
  /** The reader's content snapshot for the summary presets. */
  content: ReaderAiContent;
  /** The summary preset set for this reader (text page / epub). */
  presets: AiFollowUpPreset[];
  /** Fired when a quote chip is tapped (opens the reader search for that text). */
  onQuotePress?: (original: string) => void;
  /** Persist the chat transcript under this storage key (per note/page/book). */
  storageKey?: string;
}

/**
 * Reader "Ask AI" summary chat — a modal styled identically to the reader's
 * TOC / Search dialogs, anchored near the top of the screen with its height
 * following the transcript (see AskAiDialog). No auto-response: the user taps a
 * summary preset button or types a message to get a response. Preloads the
 * reader's summary follow-up buttons; shared by the notes / web / image / epub
 * readers.
 */
export function ReaderAskAiSheet({ open, onClose, title, content, presets, onQuotePress, storageKey }: ReaderAskAiSheetProps) {
  const t = useT();
  return (
    <AskAiDialog open={open} onClose={onClose} heading={t('action.ask_ai')}>
      <AiExplanation
        keyboardAwareParent
        word={title}
        entryFound={true}
        demandMode
        storageKey={storageKey}
        followUpPresets={presets}
        readerContent={content}
        quoteChips={!!onQuotePress}
        onQuotePress={onQuotePress}
      />
    </AskAiDialog>
  );
}
