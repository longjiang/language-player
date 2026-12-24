import React from 'react';
import { Text, View } from 'react-native';
import { Speech, UserRound } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import type { GiggyVoice } from '@/lib/giggy-reader';

const COLORS=['bg-violet-500/20 text-violet-600 dark:text-violet-300','bg-sky-500/20 text-sky-700 dark:text-sky-300','bg-emerald-500/20 text-emerald-700 dark:text-emerald-300','bg-amber-500/20 text-amber-700 dark:text-amber-300','bg-rose-500/20 text-rose-700 dark:text-rose-300'];
export function voiceInitials(name:string) {
  const words=name.normalize('NFC').match(/[\p{L}\p{M}]+/gu)??[];
  const first=words[0];if(!first)return '';
  const initial=(w:string)=>w.match(/\p{L}\p{M}*/u)?.[0]?.toLocaleUpperCase()??'';
  if(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(first))return initial(first);
  return initial(first)+(words.length>1?initial(words.at(-1)!):'');
}
export function VoiceAvatar({voice}:{voice?:GiggyVoice|null}) {
  const initials=voice?voiceInitials(voice.name):'';
  let hash=0;for(const char of voice?.name??'')hash=(Math.imul(hash,31)+char.codePointAt(0)!)>>>0;
  const [bg,...fg]=COLORS[hash%COLORS.length]!.split(' ');
  return <View accessible={false} className={`h-9 w-9 shrink-0 items-center justify-center rounded-full ${initials?bg:'bg-muted'}`}>
    {initials?<Text className={`text-xs font-semibold ${fg.join(' ')}`}>{initials}</Text>:voice?<UserRound size={18} color={ICON_MUTED}/>:<Speech size={20} color={ICON_MUTED}/>}
  </View>;
}
