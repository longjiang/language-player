import React from 'react';
import { Text } from 'react-native';

export function SectionHeader({ title }: { title: string }) {
  return (
    <Text className="mb-2 self-start pb-2 text-sm font-semibold text-muted-foreground">
      {title}
    </Text>
  );
}
