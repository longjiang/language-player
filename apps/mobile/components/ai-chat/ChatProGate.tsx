import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Lock, LogIn } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { Button, buttonTextClass } from '@/components/ui/button';
import { ICON_MUTED } from '@/lib/theme-colors';

/** Pro gate for every AI Chat screen. */
export function ChatProGate() {
  const t = useT();
  const router = useRouter();
  const { l2Lang } = useLanguage();
  const { isPro, loaded } = useSubscription();
  const { user } = useAuth();

  if (!user) {
    return (
      <View className="flex-1 items-center justify-center bg-background p-6">
        <View className="max-w-md items-center rounded-xl border border-border bg-card p-6">
          <View className="h-12 w-12 items-center justify-center rounded-full bg-muted">
            <LogIn size={20} color={ICON_MUTED} />
          </View>
          <Text className="mt-4 text-center text-sm text-muted-foreground">
            {t('msg.sign_in_to_ai_chat')}
          </Text>
          <Button className="mt-5" size="sm" onPress={() => router.push('/login' as any)}>
            <Text className={buttonTextClass('default')}>{t('action.sign_in')}</Text>
          </Button>
        </View>
      </View>
    );
  }

  if (!loaded || isPro) return null;

  return (
    <View className="flex-1 items-center justify-center bg-background p-6">
      <View className="max-w-md items-center rounded-xl border border-border bg-card p-6">
        <View className="h-12 w-12 items-center justify-center rounded-full bg-muted">
          <Lock size={20} color={ICON_MUTED} />
        </View>
        <Text className="mt-4 text-center text-lg font-semibold text-foreground">
          {t('msg.ai_chat_pro_title')}
        </Text>
        <Text className="mt-2 text-center text-sm text-muted-foreground">
          {t('msg.ai_chat_pro_desc', { l2: l2Lang.name })}
        </Text>
        <Button
          className="mt-5"
          size="sm"
          onPress={() => router.push('/(tabs)/(me)/go-pro' as any)}
        >
          <Text className={buttonTextClass('default')}>{t('action.go_pro')}</Text>
        </Button>
      </View>
    </View>
  );
}
