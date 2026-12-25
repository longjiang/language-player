import React from 'react';
import { Pressable } from '@/components/ui/pressable';
import { useSpeech } from '@/hooks/use-speech';
import { Volume2 } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';

interface SpeakButtonProps {
  text: string;
  l2Code: string;
  size?: number;
  touchTarget?: number;
  touchTargetAlign?: 'center'|'start'|'end';
  accessibilityLabel?: string;
}

/**
 * TTS button for pronouncing a word aloud.
 * Matches web's SpeakButton — uses the mobile useSpeech hook (expo-speech).
 */
export function SpeakButton({ text, l2Code, size = 18, touchTarget, touchTargetAlign = 'center', accessibilityLabel }: SpeakButtonProps) {
  const { speak } = useSpeech();

  return (
    <Pressable onPress={() => speak(text, l2Code)} hitSlop={touchTarget ? undefined : 8}
      style={touchTarget ? {width:touchTarget,height:touchTarget,alignItems:touchTargetAlign==='end'?'flex-end':touchTargetAlign==='start'?'flex-start':'center',justifyContent:'center',paddingStart:touchTargetAlign==='start'?10:0,paddingEnd:touchTargetAlign==='end'?4:0} : undefined}
      accessibilityRole={accessibilityLabel ? "button" : undefined} accessibilityLabel={accessibilityLabel}>
      <Volume2 size={size} color={ICON_MUTED} />
    </Pressable>
  );
}
