import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { ProBanner } from '@/components/pro-banner';

/**
 * Pro gate for every AI Chat screen (SPEC-134 §5.12, §7.5).
 *
 * The gate variant of the app's shared Pro banner replaces the AI Chat page:
 * lock badge, the sentence-complete block explanation, the situation detail and
 * the standard benefits/CTA parts. Signed-out learners get the banner's log-in
 * prompt (their Pro status lives on the account) rather than a separate
 * sign-in card, so a Pro learner who is merely signed out is not told to pay.
 */
export function ChatProGate() {
  const t = useT();
  const { l2Lang } = useLanguage();
  const { isPro, loaded } = useSubscription();

  // Subscription still resolving — keep the gate quiet instead of flashing an
  // upgrade prompt at a Pro learner.
  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }

  // Pro users never see the gate.
  if (isPro) return null;

  return (
    <ProBanner
      variant="gate"
      reason={t('msg.ai_chat_pro_banner')}
      detail={t('msg.ai_chat_pro_desc', { l2: l2Lang.name })}
    />
  );
}
