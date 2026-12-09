import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Pressable } from '@/components/ui/pressable';
import { Lock } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useT } from '@/hooks/use-t';
import { renderTaggedText } from '@/lib/tagged-text';
import { ICON_PRO } from '@/lib/theme-colors';

/**
 * The app's single Pro upgrade banner (SPEC-134).
 *
 * Every mobile Pro surface renders this component instead of its own markup
 * (§1.8.4). Parts, in fixed order:
 *
 *   1. the block explanation (`reason`) — mandatory wherever a feature or limit
 *      is blocked; omitted only for the profile upsell, which blocks nothing;
 *   2. the standard benefits sentence (`msg.upgrade_to_pro_banner`);
 *   3. the real `[ Upgrade → ]` button (`action.upgrade`) → native Go Pro screen;
 *   4. no sale part on mobile — store billing cannot honour a Stripe coupon
 *      (SPEC-112 §7);
 *   5. the log-in prompt (`msg.ai_pro_feature_login`), smaller, only once auth
 *      has resolved and the learner is signed out.
 *
 * Pro users never see a banner, and nothing flashes while the subscription
 * check or the stored session is still resolving (§1.5, §1.8.1 and §1.8.3).
 */
export type ProBannerVariant = 'inline' | 'gate' | 'bare';

export interface ProBannerProps {
  /** Part 1 — surface-specific block explanation. Omit for the profile upsell. */
  reason?: string;
  /** Muted detail line under the reason (AI Chat gate description). */
  detail?: string;
  /** Layout variant: in-flow card, full-page gate, or borderless profile card. */
  variant?: ProBannerVariant;
  className?: string;
}

export function ProBanner({
  reason,
  detail,
  variant = 'inline',
  className,
}: ProBannerProps) {
  const t = useT();
  const router = useRouter();
  const { isPro, loaded } = useSubscription();
  const { user, loading: authLoading } = useAuth();

  // No banner for Pro users, and no flash of a free-user banner while the
  // subscription check is still resolving (§1.5).
  if (!loaded || isPro) return null;

  const isGate = variant === 'gate';
  const centered = isGate;

  const body = (
    <>
      {isGate ? (
        /* Gate variant: leading lock badge (§5.12). */
        <View className="h-12 w-12 items-center justify-center rounded-full bg-pro/15">
          <Lock size={20} color={ICON_PRO} />
        </View>
      ) : null}

      {/* 1. Block explanation — the banner's main text (the gate's heading). */}
      {reason ? (
        <Text
          className={
            isGate
              ? 'mt-4 text-center text-lg font-semibold text-foreground'
              : 'text-sm font-medium text-foreground'
          }
        >
          {reason}
        </Text>
      ) : null}

      {detail ? (
        <Text
          className={`mt-2 text-sm text-muted-foreground${centered ? ' text-center' : ''}`}
        >
          {detail}
        </Text>
      ) : null}

      {/* 2. The one standard benefits sentence — never paraphrased. */}
      <Text
        className={`text-sm text-muted-foreground${reason ? ' mt-1' : ''}${centered ? ' text-center' : ''}`}
      >
        {t('msg.upgrade_to_pro_banner')}
      </Text>

      {/* 3. The one CTA: [ Upgrade → ] in the Pro token, a real Pressable. */}
      <Pressable
        className={`rounded-md bg-pro px-3 py-1.5 ${isGate ? 'mt-4 self-center' : 'mt-3 self-end'}`}
        onPress={() => router.push('/(tabs)/(me)/go-pro' as any)}
        accessibilityRole="button"
      >
        <Text className="text-sm font-semibold text-pro-foreground">
          {t('action.upgrade')} →
        </Text>
      </Pressable>

      {/* 5. Log-in prompt — only after auth resolves, and never while signed in. */}
      {!authLoading && !user ? (
        <Text className="mt-2 text-center text-xs text-muted-foreground">
          {renderTaggedText(t('msg.ai_pro_feature_login'), {
            login: (chunks) => (
              <Text
                className="font-medium underline"
                onPress={() => router.push('/login' as any)}
                accessibilityRole="link"
              >
                {chunks}
              </Text>
            ),
          })}
        </Text>
      ) : null}
    </>
  );

  if (variant === 'gate') {
    return (
      <View className="flex-1 items-center justify-center bg-background p-6">
        <View
          className={`w-full max-w-md items-center rounded-xl border border-pro/40 bg-card p-6${className ? ` ${className}` : ''}`}
        >
          {body}
        </View>
      </View>
    );
  }

  if (variant === 'bare') {
    // Profile / account upsell: same parts, no extra border or tint (§1.6).
    return <View className={className}>{body}</View>;
  }

  // Inline: full-width tinted card inside the content flow (§1.6).
  return (
    <View
      className={`w-full rounded-lg border border-pro/40 bg-pro/10 p-3${className ? ` ${className}` : ''}`}
    >
      {body}
    </View>
  );
}
