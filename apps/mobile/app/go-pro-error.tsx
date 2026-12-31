import { ScreenHelp } from '@/components/docs/ContextHelp';
import { View, Text, Linking } from 'react-native';
import { Button, buttonTextClass } from '@/components/ui/button';
import { router } from 'expo-router';
import { AlertTriangle } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';

/**
 * Top-level error page redirected to by the Python backend after a failed
 * Stripe / PayPal payment. Not under a tab because the Python backend
 * uses a fixed URL: {host}/go-pro-error
 */
export default function GoProErrorPage() {
  const t = useT();
  const { isSm } = useResponsive();

  const handleEmailSupport = () => {
    Linking.openURL('mailto:support@zerotohero.ca');
  };

  return (
    <View className="flex-1 items-center justify-center bg-background px-4 py-16">
      <View className="w-full items-center self-center" style={{ maxWidth: 512 }}>
        <View className="self-end"><ScreenHelp /></View>
        <AlertTriangle size={64} color="#f59e0b" />
        <Text className="mt-4 text-2xl font-bold text-foreground text-center">
          {t('title.payment_issue')}
        </Text>
        <Text className="mt-2 text-base text-muted-foreground text-center">
          {t('msg.payment_issue_desc')}
        </Text>
        <Text className="mt-2 text-sm text-muted-foreground text-center">
          {t('msg.try_again_or_contact')}
        </Text>

        <View className={`mt-8 w-full max-w-sm gap-3 ${isSm ? 'flex-row' : ''}`}>
          <Button
            variant="outline"
            className={isSm ? 'flex-1' : ''}
            onPress={() => router.back()}
          >
            <Text className={buttonTextClass('outline')}>
              {t('action.try_again')}
            </Text>
          </Button>

          <Button
            variant="default"
            className={isSm ? 'flex-1' : ''}
            onPress={handleEmailSupport}
          >
            <Text className={buttonTextClass('default')}>
              {t('action.email_support')}
            </Text>
          </Button>
        </View>
      </View>
    </View>
  );
}
