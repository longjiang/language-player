# SPEC-143 — Cross-tab settings/theme sync (web)

## Metadata

- **Spec ID**: SPEC-143
- **Feature**: Web `lp_settings` changes propagate to every open tab through `storage` events, and the applied theme follows `display.theme` without fighting next-themes.
- **Status**: complete (2026-12-15)
- **Created**: 2026-12-15
- **ROADMAP Phase**: Phase 7 — Mobile Integration (web settings follow-up)
- **Governing decisions**: [ARCH-011](../arch/011-settings-architecture.md) (Settings V2; its design goal 3 calls for cross-tab propagation through `storage` events, and its as-built notes currently say that is not wired), [ADR-0011](../adr/0011-shared-design-tokens.md) (theme via `next-themes` + the `.dark` class), [SPEC-142](142-visual-usability-diagnostics.md) (its Task 2 verification surfaced this bug)
- **Related specs**: SPEC-142, SPEC-017

## Why this spec exists

During SPEC-142 Task 2 verification, the Design Workbench and an Explore tab
were open at the same time. Switching the theme in one tab produced repeated
`[settings] theme sync → light (next-themes was dark)` logs and a React
“Maximum update depth exceeded” warning. The tabs ping-ponged the theme.

The cause is two sources of truth that are only partly cross-tab synced:

- `next-themes` listens to its own `theme` localStorage key and updates each
  tab's theme state when another tab changes it.
- `useSettings` does **not** listen to `lp_settings`, so the receiving tab's
  `display.theme` stays stale.
- `ThemeSync` applies `display.theme` whenever `next-themes`' `theme` differs.
  Its dependency on `setTheme` matters because next-themes creates a new
  setter whenever the theme changes: the effect fires on the external theme
  change and writes the stale `display.theme` back, which the other tab
  answers with the new value, and so on.

The Workbench is not the root cause; it takes the same
`updateDisplay()` + `setTheme()` path as Settings → Display. The fix belongs
in the shared settings/theme sync layer.

## Behavior

- Any tab that writes a newer `v: 2` `lp_settings` blob is authoritative.
  The other tabs receive the `storage` event and adopt the blob.
- The receiving tab **applies** the blob but does not persist it locally or
  schedule a cloud PUT — the writing tab already owns those.
- Out-of-order / stale events are ignored (timestamp comparison), as are
  malformed or non-v2 values.
- The receiving tab marks the settings as coming from a real source so it is
  allowed to persist later.
- `ThemeSync` applies `display.theme` only when settings load or
  `display.theme` changes. It does not react to next-themes' own cross-tab
  theme-state changes.
- Local writers (`updateDisplay`, other `update*` setters) are unchanged.
- **Decision**: sync the whole `lp_settings` blob, not just `display.theme`.
  The rest of the blob can also be changed in another tab, and ARCH-011's
  design goal already calls for all settings to propagate. A theme-only patch
  would leave the rest stale and could overwrite changes.
- **Platform**: web only. Mobile has one window and no cross-tab channel; no
  mobile code or behavior change.

## Implementation plan

1. **Pure helpers and tests** — parse a storage value into a normalized
   `SettingsV2` and compare timestamps. Cover valid v2, malformed JSON,
   non-v2, and newer/equal/older values.
2. **`useSettings` storage listener** — on a `storage` event for
   `lp_settings`, parse/validate, apply only if the incoming `ts` is newer
   than the in-memory `ts`, mark the hydrated flag, log at info level, and do
   not persist or cloud-sync. Clean up the listener on unmount.
3. **`ThemeSync` hardening** — keep the current theme and setter in refs and
   drive the sync effect from `loaded` + `display.theme` only, so the
   unstable next-themes setter cannot re-trigger the effect and fight an
   external theme change.
4. **Docs** — update ARCH-011's as-built section (cross-tab propagation is
   now wired for `lp_settings`) and the spec index.

## Acceptance criteria

- A newer settings blob written in another tab is reflected in this tab's
  settings state; a stale or invalid event is ignored.
- The receiving tab does not write `lp_settings` or call the cloud endpoint
  because of an incoming event.
- Two open tabs converge on the same theme, with no repeated
  `theme sync` writes and no React update-depth error.
- A next-themes theme change that arrives before its settings update does
  not get reverted by `ThemeSync`.
- Unit tests cover the parse/LWW helpers, the settings storage listener, and
  the `ThemeSync` behaviour. ARCH-011 reflects the new state.

## Verification (2026-12-15)

- `apps/web/src/lib/settings-storage.test.ts` — parse/normalize, invalid
  values, and strictly-newer timestamp.
- `apps/web/src/hooks/use-settings.test.tsx` — a `storage` event applies a
  newer blob, a stale/malformed event is ignored, and the receiver makes no
  cloud PUT.
- `apps/web/src/components/theme-sync.test.tsx` — an external next-themes
  theme change is not fought while settings are stale; the settings-change
  path still writes the theme.
- Brave two-tab check on a separate localStorage origin (`192.168.1.68:3000`,
  Explore): writing the `theme` key first left the receiver light with no
  write-back and no `theme sync` log; writing the newer `lp_settings` blob
  then produced `[settings] cross-tab settings event received` and both tabs
  stayed light. No “Maximum update depth exceeded”. The main `localhost`
  session and its theme was untouched.
