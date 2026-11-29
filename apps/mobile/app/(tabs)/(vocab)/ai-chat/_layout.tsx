import React from 'react';
import { Stack } from 'expo-router';
import { AiChatProvider } from '@/components/ai-chat/AiChatProvider';

export default function AiChatStackLayout() {
  return (
    <AiChatProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </AiChatProvider>
  );
}
