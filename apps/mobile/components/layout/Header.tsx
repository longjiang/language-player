import { ScreenHelp } from '@/components/docs/ContextHelp';
import React from 'react';
import { View, Text, Image } from 'react-native';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Search } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useLanguage } from '@/contexts/LanguageContext';
import { useReaderChrome } from '@/contexts/ReaderChromeContext';
import { e2e } from '@/lib/e2e';
import { LanguageSwitcher } from './LanguageSwitcher';
import { SavedWordsButton } from './SavedWordsButton';
import { UserMenu } from './UserMenu';
import { NavBar } from './NavBar';
import { requestDashboardScrollToTop } from '@/lib/dashboard-events';

export function Header() {
  const { l1Lang } = useLanguage();
  const t = useT();
  const colors = usePalette();
  const insets = useSafeAreaInsets();
  const { isMd, isSm, isLg } = useResponsive();
  const { immersed } = useReaderChrome();
  const pathname = usePathname();
  // SPEC-146: inside a language pair the logo opens the dashboard. When the
  // dashboard is already showing, activating the logo scrolls that page to the
  // top (mobile's documented difference; web goes to /index). The dashboard
  // is identified from the path so the behaviour holds on every tab.
  const searching = pathname === '/search';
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
        className="z-50 border-b border-border bg-card px-2 sm:px-4"
        style={{ paddingTop: insets.top }}
      >
        <View className="min-h-14 flex-row items-center gap-0.5 sm:gap-1" style={{ direction: l1Lang.direction }}>
          {/* Logo — matches Next.js header.tsx */}
          <Pressable
            onPress={handleLogoPress}
            accessibilityRole="button"
            accessibilityLabel={t('title.app_name')}
            accessibilityState={{ selected: onDashboard }}
            className="min-h-11 min-w-11 flex-row items-center justify-center gap-2"
            {...e2e('header-logo')}
          >
            <Image
              source={require('@/assets/logo.png')}
              className="h-7 w-7"
              resizeMode="contain"
            />
            {isSm && (!isMd || isLg) && <Text className="text-base font-bold text-foreground">{t('title.app_name')}</Text>}
          </Pressable>

          {/* Desktop/tablet navigation — mirrors web md+ dropdowns */}
          {isMd && <NavBar />}

          {/* Spacer */}
          <View className="flex-1" />

          {/* Saved Words quick access — numeric badge mirrors the shared due count (SPEC-066) */}
          <ScreenHelp />
          <SavedWordsButton />

          {/* Search icon */}
          <Button
            onPress={() => router.push('/(tabs)/(media)/search' as any)}
            variant="ghost"
            size="icon"
            accessibilityLabel={t('action.search')}
            accessibilityState={{ selected: searching }}
            className={searching ? 'size-11 bg-highlight' : 'size-11'}
            {...e2e('header-search-button')}
          >
            <Search size={20} strokeWidth={searching ? 2.6 : 2} color={searching ? colors.highlightForeground : colors.mutedForeground} />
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
