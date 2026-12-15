import React from 'react';
import { View, Text, ScrollView, Image, Linking, Share } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Card, CardContent } from '@/components/ui/card';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import * as Dialog from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useResponsive } from '@/hooks/use-responsive';
import {
  Package,
  Calendar,
  Globe,
  Mail,
  MessageCircle,
  ChevronRight,
  BookOpen,
  Wrench,
  X,
  GitCommit,
  Monitor,
  Puzzle,
  Compass,
  Share2,
  Palette,
} from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { getAppsSrcUrl } from '@langplayer/shared';
import { log } from '@/lib/logger';
import { isDesignWorkbenchEnabled } from '@/lib/design-workbench-gate';

const logoSource = (() => {
  try {
    return require('@/assets/logo.png');
  } catch {
    return null;
  }
})();

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface InfoRowProps {
  icon: React.ComponentType<{ color: string; size: number }>;
  label: string;
  value: string;
}

function InfoRow({ icon: Icon, label, value }: InfoRowProps) {
  return (
    <View className="flex-row items-center justify-between border-b border-border py-2.5">
      <View className="flex-row items-center gap-2.5">
        <Icon color={ICON_MUTED} size={16} />
        <Text className="text-sm text-muted-foreground">{label}</Text>
      </View>
      <Text className="text-sm font-medium text-foreground">{value}</Text>
    </View>
  );
}

interface LinkRowProps {
  icon: React.ComponentType<{ color: string; size: number }>;
  label: string;
  onPress: () => void;
}

function LinkRow({ icon: Icon, label, onPress }: LinkRowProps) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center gap-2.5 border-b border-border py-2.5 active:bg-muted last:border-0"
    >
      <Icon color={ICON_MUTED} size={16} />
      <Text className="text-sm text-foreground">{label}</Text>
      <ChevronRight size={16} color={ICON_MUTED} className="ml-auto" />
    </Pressable>
  );
}

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { isSm } = useResponsive();
  const version = Constants.expoConfig?.version ?? '0.0.0';
  const environment = __DEV__ ? 'development' : 'production';
  const buildDate = new Date().toISOString();
  // Debug builds ("dev builds") can embed the exact git commit via
  // EXPO_PUBLIC_GIT_SHA — set it when starting Metro (Metro inlines
  // EXPO_PUBLIC_* at serve time), e.g.:
  //   EXPO_PUBLIC_GIT_SHA=$(git rev-parse HEAD) npx expo start --host lan
  // Referencing it here is what makes Metro inline the value into the served
  // bundle, so it shows in About (SPEC-076 § 4.8). Store builds never set
  // it, so the row stays hidden there.
  const gitSha = process.env.EXPO_PUBLIC_GIT_SHA;

  const openLink = (url: string) => {
    onOpenChange(false);
    Linking.openURL(url);
  };

  const pushRoute = (href: string) => {
    onOpenChange(false);
    router.push(href as any);
  };

  /** B2 — hand the extension link to whatever the learner uses to move a URL
   *  to their computer (AirDrop, Messages, Notes). The share sheet is the only
   *  transport a phone has; a QR cannot be scanned by the device showing it. */
  const shareToComputer = async () => {
    log('[LP Mobile] promo: share', { target: 'get-apps' });
    try {
      await Share.share({ message: `${t('promo.send_to_computer')} ${getAppsSrcUrl('mobile-about')}` });
    } catch {
      // The user dismissed the sheet — nothing to do.
    }
  };

  const body = (
    // flexGrow 0 + flexShrink 1: the scroll view takes only the content's
    // height (the sheet hugs its content on tall screens) but SHRINKS within
    // the sheet's max-h when the content is taller than the space (the sheet
    // scrolls instead of overflowing). Default flexShrink is 0 in Yoga, which
    // let the content overflow a short sheet.
    <ScrollView style={{ maxHeight: 520, flexGrow: 0, flexShrink: 1 }}>
      <View className="items-center pt-4 pb-2">
        {logoSource && (
          <Image source={logoSource} className="mb-3 h-16 w-16 rounded-xl" resizeMode="contain" />
        )}
        <Text className="text-2xl font-bold text-foreground">{t('title.app_name')}</Text>
        <Text className="mt-0.5 text-sm text-muted-foreground">{t('title.about')}</Text>
      </View>

      {/* Build info */}
      <Card className="mt-4">
        <CardContent>
          <InfoRow icon={Package} label={t('label.version')} value={`v${version}`} />
          <InfoRow icon={Calendar} label={t('label.build_date')} value={formatDate(buildDate)} />
          {gitSha ? (
            <InfoRow icon={GitCommit} label={t('label.commit')} value={gitSha.slice(0, 12)} />
          ) : null}
          <InfoRow icon={Globe} label={t('label.environment')} value={environment} />
        </CardContent>
      </Card>

      {/* Contact */}
      <Card className="mt-3">
        <CardContent>
          <Text className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('action.contact_us')}
          </Text>
          <LinkRow
            icon={Mail}
            label={t('action.email_support')}
            onPress={() => openLink('mailto:support@zerotohero.ca')}
          />
          <LinkRow
            icon={MessageCircle}
            label={t('label.discord_server')}
            onPress={() => openLink('https://discord.gg/D7vKcuKXuA')}
          />
        </CardContent>
      </Card>

      {/* Links */}
      <Card className="mt-3">
        <CardContent>
          <LinkRow
            icon={BookOpen}
            label={t('title.docs')}
            onPress={() => pushRoute('/(tabs)/(me)/docs')}
          />
          <LinkRow
            icon={Wrench}
            label={t('title.tokenizer_test')}
            onPress={() => pushRoute('/(tabs)/(me)/tokenizer-test')}
          />
          {isDesignWorkbenchEnabled() && (
            <LinkRow
              icon={Palette}
              label={t('title.design_workbench')}
              onPress={() => pushRoute('/(tabs)/(me)/design-workbench')}
            />
          )}
        </CardContent>
      </Card>

      {/* Elsewhere (SPEC-133 A2/B1) — the other surfaces this account works on.
          iOS/Android rows are omitted: the learner is already in one. */}
      <Card className="mt-3">
        <CardContent>
          <Text className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('promo.elsewhere')}
          </Text>
          <LinkRow
            icon={Compass}
            label={t('promo.where_to_study')}
            onPress={() => openLink(getAppsSrcUrl('mobile-about'))}
          />
          <LinkRow
            icon={Monitor}
            label={t('platform.web_title')}
            onPress={() => openLink(getAppsSrcUrl('mobile-about', 'web'))}
          />
          <LinkRow
            icon={Puzzle}
            label={t('platform.chrome_title')}
            onPress={() => openLink(getAppsSrcUrl('mobile-about', 'extension'))}
          />
          <LinkRow
            icon={Share2}
            label={t('promo.send_to_computer')}
            onPress={() => void shareToComputer()}
          />
        </CardContent>
        {/* The large-screen argument is only honest against a phone, never as
            a claim that the web app is the only big-screen client (SPEC-133
            §3.2, SPEC-052). */}
        {!isSm && (
          <Text className="mt-2 px-5 pb-4 text-xs text-muted-foreground">
            {t('promo.more_room')}
          </Text>
        )}
      </Card>

      <Text className="py-4 text-center text-xs text-muted-foreground">
        &copy; {new Date().getFullYear()} Language Player
      </Text>
    </ScrollView>
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {isSm ? (
          <Dialog.Content>
            <View className="mb-2 flex-row items-center justify-between">
              <Dialog.Title>{t('title.about')}</Dialog.Title>
              <Dialog.Close className="rounded p-1 active:bg-muted">
                <X size={18} color={ICON_MUTED} />
              </Dialog.Close>
            </View>
            {body}
          </Dialog.Content>
        ) : (
          <Dialog.SheetContent>
            <View className="mb-2 flex-row items-center justify-between">
              <Dialog.Title>{t('title.about')}</Dialog.Title>
              <Dialog.Close className="rounded p-1 active:bg-muted">
                <X size={18} color={ICON_MUTED} />
              </Dialog.Close>
            </View>
            {body}
          </Dialog.SheetContent>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
