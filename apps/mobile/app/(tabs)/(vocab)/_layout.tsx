import { Stack } from 'expo-router';

export default function VocabLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="saved-words" />
      {/* Study → Word List (SPEC-126). */}
      <Stack.Screen name="word-list" />
      <Stack.Screen name="review" />
      <Stack.Screen name="word/[entryId]" />
      {/* AI Chat (SPEC-115). */}
      <Stack.Screen name="ai-chat" />
      {/* Study → Tasks (SPEC-095). */}
      <Stack.Screen name="tasks/index" />
      <Stack.Screen name="tasks/[bookId]/index" />
      <Stack.Screen name="tasks/[bookId]/[unitId]/[lessonId]/[taskId]" />
    </Stack>
  );
}
