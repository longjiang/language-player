import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { Text, View } from 'react-native';
import type {
  AiChatAvatar,
  AiChatMessage,
  AiChatSegment,
} from '@langplayer/shared';
import { isAbsorbedAction } from '@langplayer/utils';
import { Footprints, Loader2 } from 'lucide-react-native';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { ChatAvatar } from '@/components/ai-chat/ChatAvatar';
import { ICON_MUTED } from '@/lib/theme-colors';

function Caret() {
  return <Text className="text-primary">▌</Text>;
}

function NarrationSegment({
  segment,
  l2Code,
  l1Code,
  streaming,
}: {
  segment: AiChatSegment;
  l2Code: string;
  l1Code: string;
  streaming: boolean;
}) {
  return (
    <View className="flex-row items-start gap-2 pl-1">
      <Footprints size={14} color={ICON_MUTED} style={{ marginTop: 4 }} />
      <View className="min-w-0 flex-1">
        {streaming ? (
          <Text className="text-sm leading-relaxed text-muted-foreground">
            {segment.text}
            <Caret />
          </Text>
        ) : (
          <TextActionMenu
            text={segment.text}
            l2Code={l2Code}
            l1Code={l1Code}
            hideSpeak
          >
            <View>
              <TokenizedText
                text={segment.text}
                ctx={{source:makeMobileSnippet('generated')}}
                l2Code={l2Code}
                textColor="text-muted-foreground"
              />
            </View>
          </TextActionMenu>
        )}
      </View>
    </View>
  );
}

function DialogueSegment({
  segment,
  avatar,
  l2Code,
  l1Code,
  streaming,
}: {
  segment: AiChatSegment;
  avatar: AiChatAvatar | null;
  l2Code: string;
  l1Code: string;
  streaming: boolean;
}) {
  return (
    <View className="flex-row items-start gap-2">
      <ChatAvatar avatar={avatar} size={32} />
      <View className="max-w-[78%]">
        {streaming ? (
          <View className="rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-2">
            <Text className="text-sm leading-relaxed text-foreground">
              {segment.text}
              <Caret />
            </Text>
          </View>
        ) : (
          <TextActionMenu fitContent text={segment.text} l2Code={l2Code} l1Code={l1Code}>
            <View className="rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-2">
              <TokenizedText text={segment.text} l2Code={l2Code} ctx={{source:makeMobileSnippet('generated')}} />
            </View>
          </TextActionMenu>
        )}
      </View>
    </View>
  );
}

/** One transcript message; actions are hidden when the next narration absorbs them. */
export function ChatMessage({
  message,
  next,
  avatar,
  l1Code,
  l2Code,
  streaming = false,
}: {
  message: AiChatMessage;
  next?: AiChatMessage;
  avatar: AiChatAvatar | null;
  l1Code: string;
  l2Code: string;
  streaming?: boolean;
}) {
  if (message.role === 'user') {
    const isAction = isAbsorbedAction(message);
    if (!isAction) {
      return (
        <View className="items-end">
          <View className="max-w-[78%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2">
            <Text className="text-sm leading-relaxed text-primary-foreground">
              {message.segments[0]?.text ?? ''}
            </Text>
          </View>
        </View>
      );
    }

    const absorbedByNext =
      next?.role === 'assistant' && next.segments[0]?.type === 'narration';
    if (absorbedByNext) return null;

    return (
      <View className="flex-row items-start gap-2">
        <Footprints size={14} color={ICON_MUTED} style={{ marginTop: 4 }} />
        <Text className="flex-1 text-sm leading-relaxed text-muted-foreground">
          {message.segments[0]?.text ?? ''}
        </Text>
      </View>
    );
  }

  if (message.segments.length === 0) {
    return (
      <View className="flex-row items-center gap-2 pl-1">
        <Loader2 size={14} color={ICON_MUTED} />
        <View className="h-3 w-16 rounded bg-muted" />
      </View>
    );
  }

  return (
    <View className="gap-1.5">
      {message.segments.map((segment, index) =>
        segment.type === 'narration' ? (
          <NarrationSegment
            key={index}
            segment={segment}
            l2Code={l2Code}
            l1Code={l1Code}
            streaming={streaming}
          />
        ) : (
          <DialogueSegment
            key={index}
            segment={segment}
            avatar={avatar}
            l2Code={l2Code}
            l1Code={l1Code}
            streaming={streaming}
          />
        ),
      )}
    </View>
  );
}
