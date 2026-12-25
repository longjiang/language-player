'use client';

import React from 'react';
import { MessageCircle } from 'lucide-react';
import type { BulletNotesStimulus } from '@langplayer/textbooks';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useInstructionTranslation } from './use-instruction-translation';

/**
 * A category heading over bulleted statements (D ➌).
 *
 * The recording's notes are printed as categories — "直接回答对方问题的话：" and "提起其它信息
 * 或注意点的话：" — each statement behind a speech bubble. The heading is tokenized L2 in the
 * primary colour, and its L1 machine translation sits underneath it when the display setting
 * asks for translations, the same rule the task instructions follow. The statements are
 * ordinary passage text, so their inline blanks and look-ups work exactly as they do there.
 */
export function BulletNotes({ stimulus }: { stimulus: BulletNotesStimulus }) {
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2.code).display.translation;
  const headingTranslation = useInstructionTranslation(
    stimulus.heading,
    l1.code,
    l2.code,
    showTranslation,
  );

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-col gap-0.5">
        <h3 className="text-lg font-semibold text-primary">
          <TokenizedText text={stimulus.heading} l2Code={l2.code} />
        </h3>
        {headingTranslation && (
          <p className="text-sm text-muted-foreground">{headingTranslation}</p>
        )}
      </header>

      <ul className="flex flex-col gap-3">
        {stimulus.items.map((text, i) => (
          <li key={i} className="flex items-start gap-2">
            {/* The bullet is the recording's speech: a bubble, in the same primary colour as
                the heading, so the statements read as things that were said. */}
            <MessageCircle className="mt-2 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0 flex-1 text-lg leading-loose text-foreground">
              <TokenizedText text={text} l2Code={l2.code} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
