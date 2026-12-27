import React, { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { COLLOCATION_COLUMN_GAP, collocationColumnCount } from '@langplayer/shared';

/** Measure this view after popup/panel padding, not the hardware screen. */
export function CollocationGroupGrid({children, textScale = 1, dir}: {
  children: React.ReactNode; textScale?: number; dir?: 'rtl' | 'ltr';
}) {
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const gap = COLLOCATION_COLUMN_GAP;
  const columns = collocationColumnCount(width, textScale * fontScale);
  const itemWidth = columns === 2 ? Math.floor((width - gap) / 2) : '100%' as const;
  return (
    <View testID="collocation-group-grid" onLayout={event => setWidth(event.nativeEvent.layout.width)}
      style={{flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, alignItems: 'flex-start', direction: dir}}>
      {React.Children.toArray(children).map(child => (
        <View key={React.isValidElement(child) ? child.key : undefined} style={{width: itemWidth, minWidth: 0}}>
          {child}
        </View>
      ))}
    </View>
  );
}
