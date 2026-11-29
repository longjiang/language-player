'use client';

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { AiChatAvatar } from '@langplayer/shared';
import { AI_AVATAR_COLUMNS, AI_AVATAR_ROWS, cn } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';

const SHEET_SRC = '/avatars/ai-avatars.jpg';

/**
 * One cell of the 10×20 portrait sheet. Rendered as a clipped view of the whole
 * sheet translated by whole cells, so no CSS background-position math is needed
 * and an error can fall back to the Sparkles icon.
 */
export function ChatAvatar({
  avatar,
  size = 32,
  className,
}: {
  avatar: AiChatAvatar | null | undefined;
  size?: number;
  className?: string;
}) {
  const t = useT();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatar?.row, avatar?.col]);

  const style = { width: size, height: size };
  if (!avatar || failed) {
    return (
      <span
        role="img"
        aria-label={t('label.ai_character')}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full bg-muted',
          className,
        )}
        style={style}
      >
        <Sparkles
          className="text-muted-foreground"
          style={{ width: size * 0.5, height: size * 0.5 }}
        />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={t('label.ai_character')}
      className={cn(
        'relative inline-block shrink-0 overflow-hidden rounded-full bg-muted',
        className,
      )}
      style={style}
    >
      {/* The sheet at 20×/10× the avatar box; the crop is a whole-cell offset. */}
      <img
        src={SHEET_SRC}
        alt=""
        draggable={false}
        onError={() => setFailed(true)}
        style={{
          position: 'absolute',
          left: -(Math.max(1, avatar.col) - 1) * size,
          top: -(Math.max(1, avatar.row) - 1) * size,
          width: size * AI_AVATAR_COLUMNS,
          height: size * AI_AVATAR_ROWS,
          maxWidth: 'none',
          userSelect: 'none',
        }}
      />
    </span>
  );
}

/** Warm the one sheet request when the AI Chat route mounts. */
export function usePreloadAvatarSheet(): void {
  useEffect(() => {
    const image = new Image();
    image.src = SHEET_SRC;
  }, []);
}
