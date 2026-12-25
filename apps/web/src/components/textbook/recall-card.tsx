'use client';

import React, { useEffect, useState } from 'react';
import type { RecallStimulus } from '@langplayer/textbooks';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useInstructionTranslation } from './use-instruction-translation';
import { loadPersistedTask, useTextbookTask } from './task-provider';

/**
 * Shows what the student wrote in an earlier task (SPEC-095).
 *
 * D ➐ asks them to record themselves reading the draft from ➏, so the draft is shown here
 * in the same shape they wrote it: a grid of note cards, each with its `【…】` heading and
 * its note. Headings are tokenized and read-only — the student wrote them in ➏, and this is
 * the page where they read the whole thing back, not edit it. A card whose heading was left
 * blank shows `【_______】`, matching the blank it was written under.
 *
 * The state is the same saved state the source task's store loads, including its content
 * version: a saved answer against an older version is discarded there (ADR-0044), so it must
 * not be shown here either — that mismatch is what made ➐ show notes ➏ no longer had.
 */
export function RecallCard({ stimulus }: { stimulus: RecallStimulus }) {
  const t = useT();
  const ctx = useTextbookTask()!;
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const [values, setValues] = useState<Record<string, string> | null>(null);

  const showTranslation = getL2(l2.code).display.translation;
  const titleTranslation = useInstructionTranslation(
    stimulus.title ?? '',
    l1.code,
    l2.code,
    showTranslation,
  );

  useEffect(() => {
    setValues(
      loadPersistedTask(stimulus.taskId, ctx.book.contentVersion, ctx.book)?.responses ?? {},
    );
  }, [stimulus.taskId, ctx.book]);

  return (
    <section className="flex flex-col gap-3">
      {stimulus.title && (
        <header className="flex flex-col gap-0.5">
          <h3 className="text-base font-semibold text-foreground">
            <TokenizedText text={stimulus.title} l2Code={l2.code} />
          </h3>
          {titleTranslation && (
            <p className="text-sm text-muted-foreground">{titleTranslation}</p>
          )}
        </header>
      )}

      {values === null ? (
        <p className="text-sm text-muted-foreground">{t('msg.loading')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {stimulus.items.map((item) => {
            // A student-written heading comes back from the source task's responses; a
            // printed one (D ➎'s) is content. An empty heading keeps the blank it had.
            const heading =
              (item.headingBlankId ? values[item.headingBlankId] : item.title) ?? '';
            const note = (values[item.blankId] ?? '').trim();
            return (
              <div
                key={item.blankId}
                className="flex flex-col gap-1.5 rounded-lg border border-border p-3"
              >
                <h4 className="text-base font-semibold text-primary">
                  【<TokenizedText text={heading || '_______'} l2Code={l2.code} />】
                </h4>
                <p className="whitespace-pre-wrap text-base leading-relaxed text-foreground">
                  {note || (
                    <span className="text-muted-foreground">{t('label.none')}</span>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
