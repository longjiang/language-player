import React from 'react';
import { View, Text, Image } from 'react-native';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Search } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useReaderChrome } from '@/contexts/ReaderChromeContext';
import { e2e } from '@/lib/e2e';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ReviewButton } from './ReviewButton';
import { UserMenu } from './UserMenu';
import { NavBar } from './NavBar';
import { SyncStatusIcon } from '@/components/sync/SyncStatusIcon';
import { requestDashboardScrollToTop } from '@/lib/dashboard-events';

export function Header() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { isMd, isSm } = useResponsive();
  const { immersed } = useReaderChrome();
  const pathname = usePathname();
  // SPEC-146: inside a language pair the logo opens the dashboard. When the
  // dashboard is already showing, activating the logo scrolls that page to the
  // top (mobile's documented difference; web goes to /index). The dashboard
  // is identified from the path so the behaviour holds on every tab.
  const onDashboard = pathname === '/dashboard' || pathname.endsWith('/dashboard');
  const handleLogoPress = React.useCallback(() => {
    if (onDashboard && requestDashboardScrollToTop()) return;
    router.push('/(tabs)/(media)/dashboard' as any);
  }, [onDashboard]);

  // An immersive reader (EPUB) is open — the header hides so the book fills
  // the screen; the reader shows its own chrome (including this same Header
  // component) as overlays.
  if (immersed) return null;

  return (
    <>
      <View
        className="z-50 border-b border-border bg-background px-4 pb-2"
        style={{ paddingTop: insets.top + 8 }}
      >
        <View className="flex-row items-center gap-1.5">
          {/* Logo — matches Next.js header.tsx */}
          <Pressable
            onPress={handleLogoPress}
            className="flex-row items-center gap-2"
            {...e2e('header-logo')}
          >
            <Image
              source={require('@/assets/logo.png')}
              className="h-7 w-7"
              resizeMode="contain"
            />
            {isSm && <Text className="text-base font-bold text-foreground">{t('title.app_name')}</Text>}
          </Pressable>

          {/* Desktop/tablet navigation — mirrors web md+ dropdowns */}
          {isMd && <NavBar />}

          {/* Spacer */}
          <View className="flex-1" />

          {/* Review quick access — dots mirror the current pair's due counts (SPEC-066) */}
          <ReviewButton />

          {/* Sync status — immediately left of Search (SPEC-053 Phase 2) */}
          <SyncStatusIcon />

          {/* Search icon */}
          <Button
            onPress={() => router.push('/(tabs)/(media)/search' as any)}
            variant="ghost"
            size="icon"
            {...e2e('header-search-button')}
          >
            <Search size={20} color={ICON_MUTED} />
          </Button>

          {/* Language switcher */}
          <LanguageSwitcher />

          {/* User menu */}
          <UserMenu />

          {!isMd && <NavBar compact />}
        </View>
      </View>

    </>
  );
}
