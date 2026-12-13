import { darkSemantic, hslToHex } from '@langplayer/shared';

/** Icon color derived from dark theme muted-foreground token. */
export const ICON_MUTED = hslToHex(darkSemantic.mutedForeground);
export const ICON_FOREGROUND = hslToHex(darkSemantic.foreground);
export const ICON_ON_SECONDARY = hslToHex(darkSemantic.secondaryForeground);

/** Primary foreground (white in both themes). */
export const ICON_ON_PRIMARY = hslToHex(darkSemantic.primaryForeground);

/** Accent foreground (white in both themes). */
export const ICON_ON_ACCENT = hslToHex(darkSemantic.accentForeground);

/** Primary brand color (derived from dark theme design tokens). */
export const ICON_PRIMARY = hslToHex(darkSemantic.primary);

export const ICON_SUCCESS = hslToHex(darkSemantic.success);

/** Placeholder text color. */
export const PLACEHOLDER_COLOR = hslToHex(darkSemantic.mutedForeground);

/** Destructive/error color. */
export const ICON_DESTRUCTIVE = hslToHex(darkSemantic.destructive);

/** Warning/amber color (pro badges, attention indicators). */
export const ICON_WARNING = hslToHex(darkSemantic.warning);

/** Pro/upgrade accent (SPEC-134 §2) — CTA fill, banner border/tint, Pro badges. */
export const ICON_PRO = hslToHex(darkSemantic.pro);

/** Text/icon on a Pro fill (dark on yellow). */
export const ICON_ON_PRO = hslToHex(darkSemantic.proForeground);

/** Saved word bookmark — amber-500 filled. */
export const ICON_SAVED = hslToHex(darkSemantic.warning);

/** Unsaved word bookmark — amber-500 wireframe (no fill). */
export const ICON_UNSAVED = hslToHex(darkSemantic.warning);
