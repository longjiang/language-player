import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ArrowRight, BookOpen, FilePenLine, RotateCcw, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import {
  feedbackSourceChars,
  type CorrectiveFeedback,
  type CorrectiveFeedbackSource,
  type GrammarIssue,
} from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { logerr } from '@/lib/logger';
import { Pressable } from '@/components/ui/pressable';
import { MarkdownExplanation } from '@/components/dictionary/MarkdownExplanation';
import { useGrammarItem } from '@/hooks/use-grammar-item';
import { GrammarPointDialog } from '@/components/grammar/GrammarPointDialog';
import { matchedBankTarget } from '@/lib/grammar';
import { FeedbackWordCard } from '@/components/reader/FeedbackWordCard';
import { ICON_MUTED } from '@/lib/theme-colors';
import {
  generateCorrectiveFeedback,
  type CorrectiveFeedbackResult,
  type FeedbackStage,
} from '@/lib/corrective-feedback';

/**
 * The notes reader's corrective-feedback report (SPEC-122), mobile port.
 *
 * Same content and pipeline as web: overall feedback, each ungrammatical span
 * with the rule and a Focus on Form chip (SPEC-121), then a bullet list of the
 * word choices and the saved-words grid of savable dictionary cards.
 *
 * The grammar detail is a **sibling** dialog, not a child of this modal: when a
 * chip is tapped the report modal hides and the grammar dialog opens, then the
 * report comes back on close. Presenting a dialog inside a React Native `Modal`
 * is the nesting case that clips or fails on iOS, and the report state survives
 * because this component stays mounted.
 */

/** Below this, there is nothing to write about and the model would pad. */
const MIN_FEEDBACK_CHARS = 20;

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'short';

export function CorrectiveFeedbackDialog({
  open,
  onOpenChange,
  source,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * What to analyse: a piece of writing (notes reader, composition task) or a
   * role-play transcript (SPEC-122 § Tasks).
   */
  source: CorrectiveFeedbackSource;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { width } = useWindowDimensions();
  const twoColumns = width >= 700;

  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<CorrectiveFeedbackResult | null>(null);
  const [stage, setStage] = useState<FeedbackStage>('analyzing');
  const [selected, setSelected] = useState<{ id: string; quote: string } | null>(null);

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  /** The latest source, read by `start` (see the web dialog's note). */
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const start = useCallback(() => {
    const current = sourceRef.current;
    if (feedbackSourceChars(current) < MIN_FEEDBACK_CHARS) {
      setStatus('short');
      setResult(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++runIdRef.current;

    setStage('analyzing');
    setStatus('loading');
    setResult(null);

    generateCorrectiveFeedback({
      source: current,
      l1Name: l1Lang.name,
      l2Name: l2Lang.name,
      signal: controller.signal,
      onStage: (next) => {
        if (runId === runIdRef.current) setStage(next);
      },
    })
      .then((next) => {
        if (runId !== runIdRef.current) return;
        setResult(next);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (runId !== runIdRef.current) return;
        const name = (error as { name?: string } | null)?.name;
        if (name === 'AbortError') return;
        logerr(
          `[LP Mobile] corrective feedback failed: ${
            error instanceof Error ? error.stack ?? error.message : String(error)
          }`,
        );
        setStatus('error');
        setResult(null);
      });
  }, [l1Lang.name, l2Lang.name]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    start();
    return () => abortRef.current?.abort();
  }, [open, start]);

  useEffect(() => {
    if (!open) setSelected(null);
  }, [open]);

  const feedback: CorrectiveFeedback | null = result?.feedback ?? null;

  return (
    <>
      <Modal
        visible={open && selected === null}
        transparent
        animationType="fade"
        onRequestClose={() => onOpenChange(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/40 px-4">
          <View className="h-[85%] w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            {/* Header */}
            <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
              <FilePenLine size={18} color={ICON_MUTED} />
              <View className="flex-1">
                <Text className="text-base font-semibold text-foreground">
                  {t('title.corrective_feedback')}
                </Text>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                  {t('msg.feedback_description')}
                </Text>
              </View>
              <Pressable
                onPress={() => onOpenChange(false)}
                className="rounded p-1.5 active:bg-muted"
                accessibilityLabel={t('action.close')}
              >
                <X size={18} color={ICON_MUTED} />
              </Pressable>
            </View>

            <ScrollView
              className="flex-1 px-4 py-4"
              contentContainerStyle={{ paddingBottom: 24 }}
              keyboardShouldPersistTaps="handled"
            >
              {(status === 'idle' || status === 'loading') && (
                <FeedbackLoading stage={stage} />
              )}

              {status === 'short' && (
                <Text className="py-8 text-center text-sm text-muted-foreground">
                  {t('msg.feedback_too_short')}
                </Text>
              )}

              {status === 'error' && (
                <View className="items-center gap-3 py-8">
                  <Text className="text-center text-sm text-muted-foreground">
                    {t('msg.feedback_failed')}
                  </Text>
                  <Pressable
                    onPress={start}
                    className="flex-row items-center gap-1.5 rounded-md border border-border px-3 py-2 active:bg-muted"
                  >
                    <RotateCcw size={14} color={ICON_MUTED} />
                    <Text className="text-sm text-foreground">{t('action.regenerate')}</Text>
                  </Pressable>
                </View>
              )}

              {status === 'ready' && feedback && (
                <View className="gap-6">
                  {result?.truncated && (
                    <Text className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
                      {t('msg.feedback_truncated')}
                    </Text>
                  )}

                  {!!feedback.overall && (
                    <View>
                      <SectionHeading label={t('label.overall_feedback')} />
                      <MarkdownExplanation text={feedback.overall} l2Code={l2Lang.code} />
                    </View>
                  )}

                  <View>
                    <SectionHeading
                      label={t('label.grammar_issues')}
                      count={feedback.grammar.length}
                    />
                    {feedback.grammar.length === 0 ? (
                      <Text className="text-sm text-muted-foreground">
                        {t('msg.no_grammar_issues')}
                      </Text>
                    ) : (
                      <View className="gap-3">
                        {feedback.grammar.map((issue, index) => (
                          <GrammarIssueRow
                            key={`${issue.quote}-${index}`}
                            issue={issue}
                            l2Code={l2Lang.code}
                            onOpenPoint={(id, quote) => setSelected({ id, quote })}
                          />
                        ))}
                      </View>
                    )}
                  </View>

                  <View>
                    <SectionHeading
                      label={t('label.word_choice')}
                      count={feedback.vocabulary.length}
                    />
                    {feedback.vocabulary.length === 0 ? (
                      <Text className="text-sm text-muted-foreground">
                        {t('msg.no_word_issues')}
                      </Text>
                    ) : (
                      <View className="gap-4">
                        <View className="gap-2">
                          {feedback.vocabulary.map((item, index) => {
                            // See the web dialog: an unchanged span falls back to the
                            // headword pair rather than showing `quote -> quote`.
                            const showsSpan = item.correction !== item.quote;
                            return (
                            <View
                              key={`${item.quote}-${index}`}
                              className="flex-row items-start gap-2"
                            >
                              <Text className="text-sm text-muted-foreground">•</Text>
                              <View className="flex-1">
                                <View className="flex-row flex-wrap items-center gap-x-2">
                                  <Text className="text-sm font-medium text-foreground">
                                    {showsSpan ? item.quote : item.word}
                                  </Text>
                                  <ArrowRight size={13} color={ICON_MUTED} />
                                  <Text className="text-sm font-medium text-primary">
                                    {showsSpan ? item.correction : item.suggestion}
                                  </Text>
                                </View>
                                {!!item.reason && (
                                  <View className="mt-0.5">
                                    <MarkdownExplanation
                                      text={item.reason}
                                      l2Code={l2Lang.code}
                                    />
                                  </View>
                                )}
                              </View>
                            </View>
                            );
                          })}
                        </View>

                        <View>
                          <Text className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {t('label.vocabulary')}
                          </Text>
                          <View className="flex-row flex-wrap gap-2">
                            {feedback.vocabulary.map((item, index) => (
                              <View
                                key={`${item.suggestion}-${index}`}
                                style={{ width: twoColumns ? '48%' : '100%' }}
                              >
                                <FeedbackWordCard
                                  item={item}
                                  l1Code={l1Lang.code}
                                  l2Code={l2Lang.code}
                                />
                              </View>
                            ))}
                          </View>
                        </View>
                      </View>
                    )}
                  </View>

                  <View className="flex-row items-center justify-between gap-3 border-t border-border pt-3">
                    <Text className="flex-1 text-[11px] leading-snug text-muted-foreground">
                      {t('msg.feedback_disclaimer')}
                    </Text>
                    <Pressable
                      onPress={start}
                      className="flex-row items-center gap-1.5 rounded-md border border-border px-3 py-2 active:bg-muted"
                    >
                      <RotateCcw size={14} color={ICON_MUTED} />
                      <Text className="text-sm text-foreground">{t('action.regenerate')}</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Sibling, not a child: see the component doc. */}
      {selected && (
        <GrammarChipDialog
          id={selected.id}
          quote={selected.quote}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────

function SectionHeading({ label, count }: { label: string; count?: number }) {
  return (
    <View className="mb-2 flex-row items-center gap-2">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      {count !== undefined && (
        <View className="rounded-full bg-muted px-2 py-0.5">
          <Text className="text-[11px] text-muted-foreground">{count}</Text>
        </View>
      )}
    </View>
  );
}

function FeedbackLoading({ stage }: { stage: FeedbackStage }) {
  const t = useT();
  return (
    <View className="gap-4 py-2">
      <View className="flex-row items-center gap-2">
        <ActivityIndicator size="small" color={ICON_MUTED} />
        <Text className="text-sm text-muted-foreground">
          {stage === 'matching' ? t('msg.feedback_matching') : t('msg.feedback_analyzing')}
        </Text>
      </View>
      <View className="gap-2">
        <View className="h-3 w-3/4 rounded bg-muted" />
        <View className="h-3 w-full rounded bg-muted" />
        <View className="h-3 w-5/6 rounded bg-muted" />
        <View className="mt-3 h-20 w-full rounded-lg bg-muted" />
        <View className="h-20 w-full rounded-lg bg-muted" />
      </View>
    </View>
  );
}

/**
 * One ungrammatical span with its rule and the chip that opens the SPEC-119
 * detail view. The chip is a compact inline adaptation of SPEC-121's card-wide
 * chip, as on web.
 */
function GrammarIssueRow({
  issue,
  l2Code,
  onOpenPoint,
}: {
  issue: GrammarIssue;
  l2Code: string;
  onOpenPoint: (id: string, quote: string) => void;
}) {
  const t = useT();

  return (
    <View className="rounded-lg border border-border bg-card p-3">
      <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
        <Text
          className="rounded bg-destructive/10 px-1.5 py-0.5 text-sm text-destructive"
          style={{ textDecorationLine: 'line-through' }}
        >
          {issue.quote}
        </Text>
        <ArrowRight size={13} color={ICON_MUTED} />
        <Text className="rounded bg-primary/10 px-1.5 py-0.5 text-sm font-medium text-primary">
          {issue.correction}
        </Text>
      </View>

      {!!issue.explanation && (
        <View className="mt-2">
          <MarkdownExplanation text={issue.explanation} l2Code={l2Code} />
        </View>
      )}

      <View className="mt-2.5">
        {issue.itemId ? (
          <Pressable
            onPress={() => onOpenPoint(issue.itemId!, issue.quote)}
            className="flex-row items-center gap-1.5 self-start rounded-full border border-border bg-background px-2.5 py-1 active:bg-muted"
            accessibilityLabel={t('title.focus_on_form')}
          >
            <BookOpen size={12} color={ICON_MUTED} />
            <Text className="text-xs font-medium text-foreground">{issue.itemId}</Text>
            {!!issue.itemTitle && (
              <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                {issue.itemTitle}
              </Text>
            )}
          </Pressable>
        ) : (
          <Text className="text-xs text-muted-foreground">{t('msg.no_grammar_matches')}</Text>
        )}
      </View>
    </View>
  );
}

/** Resolves the matched row and hands it to the SPEC-121 dialog. */
function GrammarChipDialog({
  id,
  quote,
  onClose,
}: {
  id: string;
  quote: string;
  onClose: () => void;
}) {
  const row = useGrammarItem(id);
  const router = useRouter();
  // SPEC-119 § Mobile port landed the bank route: the matched point links to it (SPEC-121).
  const target = row ? matchedBankTarget(row) : null;
  return (
    <GrammarPointDialog
      row={row}
      extraExamples={[quote]}
      matchedBank={
        target ? { label: target.label, onPress: () => router.push(target.path as never) } : null
      }
      onClose={onClose}
    />
  );
}
