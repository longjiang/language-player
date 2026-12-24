'use client';

import { Speech, UserRound } from 'lucide-react';
import type { GiggyReaderVoice } from '@/lib/giggy-reader';

const COLORS = ['bg-violet-500/20 text-violet-600 dark:text-violet-300','bg-sky-500/20 text-sky-700 dark:text-sky-300','bg-emerald-500/20 text-emerald-700 dark:text-emerald-300','bg-amber-500/20 text-amber-700 dark:text-amber-300','bg-rose-500/20 text-rose-700 dark:text-rose-300'];

export function voiceInitials(name: string): string {
  const words = name.normalize('NFC').match(/[\p{L}\p{M}]+/gu) ?? [];
  const first = words[0];
  if (!first) return '';
  const initial = (word: string) => word.match(/\p{L}\p{M}*/u)?.[0]?.toLocaleUpperCase() ?? '';
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(first)) return initial(first);
  return initial(first) + (words.length > 1 ? initial(words[words.length - 1]!) : '');
}

export function VoiceAvatar({ voice }: { voice?: GiggyReaderVoice }) {
  const initials = voice ? voiceInitials(voice.name) : '';
  let hash = 0;
  for (const char of voice?.name ?? '') hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${initials ? COLORS[hash % COLORS.length] : 'bg-muted text-muted-foreground'}`}>
    {initials || (voice ? <UserRound className="h-4 w-4" /> : <Speech className="h-4 w-4" />)}
  </span>;
}
