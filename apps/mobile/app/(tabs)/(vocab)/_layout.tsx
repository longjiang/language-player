import { Stack } from 'expo-router';

export default function VocabLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="saved-words" />
      {/* Study → Word List (SPEC-126). */}
      <Stack.Screen name="word-list" />
      {/* Study → Grammar (SPEC-119 § Mobile port). */}
      <Stack.Screen name="grammar/index" />
      <Stack.Screen name="grammar/[id]" />
      {/* Study → Level Test (SPEC-127). */}
      <Stack.Screen name="level-test" />
      <Stack.Screen name="study-time" />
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
