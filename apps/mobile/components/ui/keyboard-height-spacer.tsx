import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

/** Closes a flex column beneath an anchored composer. Use just once per layout. */
export function KeyboardHeightSpacer({ enabled = true }: { enabled?: boolean }) {
  const { height } = useReanimatedKeyboardAnimation();
  const style = useAnimatedStyle(() => ({ height: enabled ? Math.abs(height.value) : 0 }));
  return <Animated.View pointerEvents="none" style={style} />;
}
