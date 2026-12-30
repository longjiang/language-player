import { useReducedMotion } from '@/hooks/use-ui-motion';
import React, { useState, useCallback } from 'react';
import { View, Text, Modal, ActivityIndicator } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { MoreVertical } from 'lucide-react-native';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_MUTED, ICON_PRIMARY, ICON_DESTRUCTIVE } from '@/lib/theme-colors';

// ── Types ────────────────────────────────────

export interface ContextMenuItem {
  /** Unique key for the item (used as React key). */
  key: string;
  /** Icon component to display. */
  icon?: React.ComponentType<{ size: number; color: string }>;
  /** Label text. */
  label: string;
  /** Called when the item is pressed. */
  onPress: () => void;
  /** If true, renders with destructive styling (red text). */
  destructive?: boolean;
  /** If true, shows a spinner and disables the item. */
  loading?: boolean;
  /** If true, disables the item (greyed out, not pressable). */
  disabled?: boolean;
}

export interface ContextMenuProps {
  /** Menu items to display in the bottom sheet. */
  items: ContextMenuItem[];

  // ── Controlled mode (optional) ──
  /** Whether the menu is open. When provided, component is controlled. */
  open?: boolean;
  /** Called when the menu should open or close. Required for controlled mode. */
  onOpenChange?: (open: boolean) => void;

  // ── Trigger customization ──
  /** Override the default MoreVertical trigger icon. */
  triggerIcon?: React.ComponentType<{ size: number; color: string }>;
  /** Icon size for the trigger. Default: 14. */
  triggerSize?: number;
  /** Icon color for the trigger. Default: ICON_MUTED. */
  triggerColor?: string;
  /** Additional class names for the trigger Pressable. */
  triggerClassName?: string;
  /** Hit slop for the trigger Pressable. Default: 6. */
  triggerHitSlop?: number;
  /** If true, calls stopPropagation on the trigger press event. Default: true. */
  stopPropagation?: boolean;

  /** Custom trigger element (e.g. a labelled button). When provided it replaces
   *  the default icon button and is given the menu's press handler, so the
   *  caller keeps control of how the trigger looks. */
  trigger?: React.ReactElement<{ onPress?: (e?: unknown) => void }>;

  /** Wait this long (ms) after the sheet closes before running an item's
   *  action. Needed by items that present a native picker: `Modal` dismissal is
   *  animated, and iOS silently drops a presentation that starts while another
   *  one is still in flight (the picker never appears and its promise resolves
   *  as cancelled). Opt-in, because most items have nothing to wait for. */
  itemPressDelayMs?: number;
}

// ── Component ────────────────────────────────

/**
 * A reusable context menu ("..." button → bottom sheet).
 *
 * Renders a trigger button (MoreVertical by default). On press, opens a
 * bottom sheet with the given menu items. Supports both uncontrolled and
 * controlled modes.
 *
 * Used by ChannelActionsMenu, TextActionMenu, offline-dictionaries, and
 * any other place that needs a "..." context menu on mobile.
 *
 * @example
 * // Uncontrolled (most common):
 * <ContextMenu items={[{ key: 'copy', icon: Copy, label: 'Copy', onPress: handleCopy }]} />
 *
 * @example
 * // Controlled (when parent manages open state, e.g. for sub-modals):
 * <ContextMenu open={open} onOpenChange={setOpen} items={items} />
 *
 * @example
 * // Custom trigger:
 * <ContextMenu
 *   items={items}
 *   triggerIcon={Trash2}
 *   triggerSize={20}
 *   triggerClassName="rounded-lg p-2"
 * />
 *
 * @example
 * // Custom labelled trigger (the caller styles it; the menu handles the press):
 * <ContextMenu
 *   items={items}
 *   trigger={<Pressable className="..."><Text>Select images</Text></Pressable>}
 * />
 */
export function ContextMenu({
  items,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  triggerIcon: TriggerIcon = MoreVertical,
  triggerSize = 14,
  triggerColor = ICON_MUTED,
  triggerClassName,
  triggerHitSlop = 6,
  stopPropagation = true,
  trigger,
  itemPressDelayMs = 0,
}: ContextMenuProps) {
  const reduceMotion = useReducedMotion();
  const { isMd } = useResponsive();
  // ── Internal state (uncontrolled mode) ──
  const [internalOpen, setInternalOpen] = useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (isControlled) {
        controlledOnOpenChange?.(next);
      } else {
        setInternalOpen(next);
      }
    },
    [isControlled, controlledOnOpenChange],
  );

  const openMenu = useCallback(
    (e: any) => {
      if (stopPropagation) {
        e.stopPropagation?.();
        e.preventDefault?.();
      }
      setOpen(true);
    },
    [stopPropagation, setOpen],
  );

  const closeMenu = useCallback(() => setOpen(false), [setOpen]);

  const handleItemPress = useCallback(
    (item: ContextMenuItem) => {
      if (item.loading || item.disabled) return;
      if (itemPressDelayMs > 0) {
        // Close the sheet first, then act once it has gone: presenting a native
        // picker (photo library / document browser / camera) while this modal is
        // still dismissing makes iOS drop the presentation silently. See the
        // prop's docs.
        setOpen(false);
        setTimeout(() => item.onPress(), itemPressDelayMs);
        return;
      }
      item.onPress();
      setOpen(false);
    },
    [setOpen, itemPressDelayMs],
  );

  // ── Render ──

  return (
    <>
      {/* Trigger — the caller's element when given, else the default icon button */}
      {trigger ? (
        React.cloneElement(trigger, { onPress: openMenu })
      ) : (
        <Pressable
          onPress={openMenu}
          className={triggerClassName ?? 'h-7 w-7 items-center justify-center rounded-md active:bg-muted'}
          hitSlop={triggerHitSlop}
        >
          <TriggerIcon size={triggerSize} color={triggerColor} />
        </Pressable>
      )}

      {/* Bottom sheet menu on narrow screens; centered dialog on md+ */}
      <Modal
        visible={isOpen}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={closeMenu}
      >
        <Pressable
          className={isMd ? 'flex-1 items-center justify-center bg-black/40 px-4' : 'flex-1 justify-end bg-black/40'}
          onPress={closeMenu}
        >
          <View
            className={isMd ? 'w-full max-w-sm rounded-2xl bg-card p-2' : 'rounded-t-2xl bg-card px-4 pb-8 pt-2'}
          >
            {/* Handle bar */}
            {!isMd && (
              <View className="mb-4 items-center">
                <View className="h-1 w-10 rounded-full bg-muted-foreground/30" />
              </View>
            )}

            {/* Menu items */}
            {items.map((item) => {
              const iconColor = item.destructive ? ICON_DESTRUCTIVE : ICON_PRIMARY;

              return (
                <Pressable
                  key={item.key}
                  onPress={() => handleItemPress(item)}
                  disabled={item.loading || item.disabled}
                  className="flex-row items-center gap-3 rounded-lg px-4 py-3.5 active:bg-muted"
                >
                  <View className="h-8 w-8 items-center justify-center rounded-full bg-muted">
                    {item.loading ? (
                      <ActivityIndicator size="small" color={ICON_MUTED} />
                    ) : item.icon ? (
                      <item.icon size={16} color={iconColor} />
                    ) : null}
                  </View>
                  <Text
                    className={`text-base ${item.destructive ? 'text-destructive' : 'text-foreground'} ${item.disabled ? 'opacity-40' : ''}`}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
