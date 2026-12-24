import React from 'react';
import { View, Text } from 'react-native';
import { generatedBookCover } from '@langplayer/shared';

export function GeneratedBookCover({ name, width }: { name: string; width: number }) {
  const { title, background, foreground, accent } = generatedBookCover(name);
  return (
    <View testID="generated-book-cover" accessible={false} className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: background }}>
      <View className="absolute inset-y-0 start-0" style={{ width: '5%', backgroundColor: accent, opacity: .3 }} />
      <View className="absolute items-center justify-center border"
        style={{ top: '9%', bottom: '9%', left: '9%', right: '9%', borderColor: accent, paddingHorizontal: '8%' }}>
        <Text numberOfLines={7} className="w-full text-center font-medium"
          style={{ color: foreground, fontSize: Math.max(10, Math.min(27, width * .1)) }}>{title}</Text>
      </View>
    </View>
  );
}
