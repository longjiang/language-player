import React, { forwardRef, useEffect, useRef } from 'react';
import {
  MenuView as NativeMenuView,
  type MenuComponentProps,
  type MenuComponentRef,
} from '@react-native-menu/menu';
import { beginNativeMenu, endNativeMenu } from '@/lib/menu-tap-guard';

/**
 * App-wide MenuView wrapper. Reports the native menu's open/close so the
 * dismissal tap that iOS also delivers to the Pressable underneath
 * (react-native#58983) is swallowed. Always import MenuView from here, never
 * directly from `@react-native-menu/menu`.
 */
export const MenuView = forwardRef<MenuComponentRef, MenuComponentProps>(function MenuView(
  { onOpenMenu, onCloseMenu, ...props },
  ref,
) {
  const idRef = useRef<object>({});
  const openRef = useRef(false);

  useEffect(() => () => {
    if (openRef.current) {
      openRef.current = false;
      endNativeMenu(idRef.current);
    }
  }, []);

  return (
    <NativeMenuView
      ref={ref}
      {...props}
      onOpenMenu={() => {
        openRef.current = true;
        beginNativeMenu(idRef.current);
        onOpenMenu?.();
      }}
      onCloseMenu={() => {
        if (openRef.current) {
          openRef.current = false;
          endNativeMenu(idRef.current);
        }
        onCloseMenu?.();
      }}
    />
  );
});
