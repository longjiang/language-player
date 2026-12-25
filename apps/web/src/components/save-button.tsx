'use client';

import { ensureWebSaveContext } from '@/lib/saved-source-navigation';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Loader2 } from 'lucide-react';
import { SavedWordBookmark } from './dictionary/saved-word-bookmark';
import type { DictionaryEntry, SavedWordContext } from '@langplayer/shared';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { removeCardFromStorage } from '@/hooks/use-srs';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { isInflectable, createSavedEntrySnapshot, findSavedEntryId } from '@langplayer/shared';
import { baseCode } from '@/lib/language-data';
import { dedupeSearchTerms } from '@/lib/mutually-exclusive';
import { PYTHON_API_URL } from '@/lib/api-url';
import { inflectionQuery } from '@langplayer/utils';
import { Button } from '@/components/ui/button';

/** Python inflection endpoints per language (membership is decided by
 *  @langplayer/shared's isInflectable()). */
const INFLECT_ENDPOINTS: Record<string, string> = {
  ja: '/inflect-japanese',
  ko: '/inflect-korean',
  ru: '/inflect-pymorphy',
  uk: '/inflect-pymorphy',
  en: '/inflect-pattern',
  fr: '/inflect-pattern',
  de: '/inflect-pattern',
  es: '/inflect-pattern',
  it: '/inflect-pattern',
  nl: '/inflect-pattern',
};

async function fetchInflectedForms(head: string, l2Code: string): Promise<string[]> {
  const base = baseCode(l2Code);
  const endpoint = INFLECT_ENDPOINTS[base];
  if (!isInflectable(base) || !endpoint) return [head];

  try {
    const res = await fetch(
      `${PYTHON_API_URL}${endpoint}?${inflectionQuery(head, base)}`,
    );
    if (!res.ok) return [head];
    const data = await res.json();
    const forms: string[] = (Array.isArray(data) ? data : [])
      .map((f: any) => (typeof f === 'string' ? f : (f.form as string)))
      .filter((f: string) => f && f.length > 1 && f !== head);
    return dedupeSearchTerms([head, ...forms], head.length - 1);
  } catch {
    return [head];
  }
}

interface SaveButtonProps {
  /** Dictionary entry ID (e.g., "cedict-0", "llm-zh-abc123") */
  wordId: string;
  /** Canonical head form */
  head: string;
  entry?: DictionaryEntry;
  partOfSpeech?: string | null;
  /** Context: where/how the word is being saved */
  context: SavedWordContext;
  /** Additional alternate forms. When omitted, auto-fetches inflected forms. */
  forms?: string[];
  /** Visual size */
  size?: 'xs' | 'sm' | 'default' | 'icon' | 'popup-icon';
}

/**
 * Bookmark toggle button for saving/removing words from the vocabulary list.
 * Mirrors Classic's Star.vue + GO's BookmarkButton.
 *
 * On save, automatically fetches all inflected/conjugated forms from the
 * Python backend so that every form of the word highlights as saved.
 */
export function SaveButton({ wordId, head, entry, partOfSpeech, context, forms, size = 'icon' }: SaveButtonProps) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { savedWords, saveWord, removeSavedWord } = useSavedWordsContext();
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = l2.code;
  const persistedId = findSavedEntryId(savedWords[l2Code] ?? [], wordId, l2Code);
  const saved = !!persistedId;
  const [saving, setSaving] = useState(false);

  const handleToggle = async () => {
    if (saved) {
      removeSavedWord(l2Code, persistedId!);
      removeCardFromStorage(l2Code, persistedId!);
      return;
    }

    // Saving requires an account — send logged-out users to login and bring
    // them back to the same page afterwards.
    if (status === 'loading') return;
    if (!session?.user) {
      const callbackUrl = `${window.location.pathname}${window.location.search}`;
      router.push(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
      return;
    }

    setSaving(true);
    // Pattern invents conjugations for Spanish nouns (plazo → plaza).
    const skipConjugation = l2Code.split('-')[0] === 'es' && partOfSpeech && !/\bverb\b/i.test(partOfSpeech);
    const allForms = forms ?? (skipConjugation ? [head] : await fetchInflectedForms(head, l2Code));
    // The instance form must be the SURFACE the user actually saved
    // (context.form — e.g. kana しかるべき), not the kanji head. Review
    // highlighting matches instance forms against the context sentence
    // tokens, so storing the head here makes a kana surface in the sentence
    // un-highlightable (しかる + べき never match 然るべき).
    const surfaceForm = context.form || head;
    const savedContext = ensureWebSaveContext(context);
    const now = Date.now();
    saveWord(l2Code, {
      id: wordId,
      entrySnapshot: createSavedEntrySnapshot(wordId, l2Code, l1.code, entry),
      forms: allForms,
      date: now,
      context: savedContext,
      instances: [
        {
          timestamp: now,
          form: surfaceForm,
          context: savedContext,
        },
      ],
    });
    setSaving(false);
  };

  if (size === 'icon' || size === 'popup-icon') {
    const label = saved ? t('action.remove_from_saved') : t('action.save_word');
    return (
      <button
        type="button"
        aria-label={label}
        aria-busy={saving}
        onClick={handleToggle}
        disabled={saving || status === 'loading'}
        className={`${size === 'popup-icon' ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring' : 'p-1 rounded text-foreground hover:bg-muted'} transition-colors ${
          size === 'popup-icon' ? 'disabled:opacity-50' : ''
        }`}
        title={label}
      >
        {saving ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <SavedWordBookmark className="h-5 w-5" saved={saved} />
        )}
      </button>
    );
  }

  return (
    <Button
      variant={saved ? 'secondary' : 'outline'}
      size={size}
      onClick={handleToggle}
      disabled={saving || status === 'loading'}
      aria-label={saved ? t('action.remove_from_saved') : t('action.save_word')}
      aria-busy={saving}
      className="gap-1.5"
    >
      {saving ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <SavedWordBookmark className="h-4 w-4" saved={saved} />
      )}
      {saved ? t('label.saved') : t('action.save_word')}
    </Button>
  );
}
