import { View } from 'react-native';
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';

/**
 * Centered auth form container — mirrors apps/web's `max-w-md` card wrapper
 * (SPEC-052 Phase 6).
 */
export function AuthContainer({ children }: { children: React.ReactNode }) {
  return (
    <KeyboardAwareScrollView
      className="flex-1 bg-background"
      contentContainerClassName="grow justify-center p-6"
      bottomOffset={16}
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full self-center" style={{ maxWidth: 448 }}>
        {children}
      </View>
    </KeyboardAwareScrollView>
  );
}
