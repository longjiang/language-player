import React, { type ReactNode } from 'react';
import { View } from 'react-native';

// Let Yoga resolve the width in the first layout pass, including partial
// rows. The 10 pt list inset + half the 12 pt gap gives a 16 pt page edge.
const halfGap = 6;
export const mediaGridInsets = { paddingHorizontal: 16 - halfGap, rowGap: halfGap * 2 };

export function MediaGridCell({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <View style={{ width: `${100 / columns}%`, paddingHorizontal: halfGap }}>
      {children}
    </View>
  );
}
