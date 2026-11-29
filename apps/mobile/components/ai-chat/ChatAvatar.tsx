import React, { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import type { AiChatAvatar } from '@langplayer/shared';
import { AI_AVATAR_COLUMNS, AI_AVATAR_ROWS } from '@langplayer/utils';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';

const SHEET = require('../../assets/avatars/ai-avatars.jpg');

/** One cell of the 10×20 portrait sheet, clipped to a circle. */
export function ChatAvatar({
  avatar,
  size = 32,
}: {
  avatar: AiChatAvatar | null | undefined;
  size?: number;
}) {
  const t = useT();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatar?.row, avatar?.col]);

  if (!avatar || failed) {
    return (
      <View
        accessible
        accessibilityLabel={t('label.ai_character')}
        className="items-center justify-center rounded-full bg-muted"
        style={{ width: size, height: size }}
      >
        <Sparkles size={size * 0.5} color={ICON_MUTED} />
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={t('label.ai_character')}
      className="overflow-hidden rounded-full bg-muted"
      style={{ width: size, height: size }}
    >
      <Image
        source={SHEET}
        onError={() => setFailed(true)}
        style={{
          width: size * AI_AVATAR_COLUMNS,
          height: size * AI_AVATAR_ROWS,
          transform: [
            { translateX: -(Math.max(1, avatar.col) - 1) * size },
            { translateY: -(Math.max(1, avatar.row) - 1) * size },
          ],
        }}
      />
    </View>
  );
}
