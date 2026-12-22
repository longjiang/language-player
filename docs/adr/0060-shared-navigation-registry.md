# ADR-0060 — The product navigation list lives in `packages/shared`

**Date**: 2026-12-09
**Status**: accepted
**See also**: [ADR-0003 (no shared UI)](./0003-no-shared-ui.md), [ADR-0011 (shared design tokens)](./0011-shared-design-tokens.md), [SPEC-052 (iPad layout parity)](../specs/052-mobile-large-screen-ipad-layout-parity-with-web.md)

## Context

The same three nav groups (Media, Reading, Study) render on four surfaces:

- `apps/web/src/components/layout/header.tsx` — desktop dropdowns **and** the
  web mobile drawer, from one local `NAV_GROUPS`
- `apps/mobile/components/layout/NavBar.tsx` — persistent header nav at ≥768
- `apps/mobile/components/layout/HamburgerDrawer.tsx` — phones

That was **two independent definitions**, each with its own copy of the per-L2
gating logic (`requiresTextbook`, `requiresWordList`, `requiresChinese`) and its
own route strings. They drifted, repeatedly and in both apps:

- Word List (SPEC-126), Level Test (SPEC-127) and Learning Path (SPEC-129) were
  added to the mobile drawer only. `NavBar` never got them, so iPads — which
  render `NavBar` at 820 pt — showed an older Study menu. Fixed in `94e70872c`
  by merging the two mobile copies.
- Web already carried a `grammar` item that mobile cannot render (SPEC-119), and
  used a different route shape (`dictionary` vs `/(tabs)/(vocab)/dictionary`).

Merging the two mobile copies fixed the symptom but left three definitions of
one product concept: any new menu item still needed three edits, and a
forgotten one produced a silently different menu per device.

## Decision

`packages/shared/src/nav.ts` is the **single source of truth** for the product
navigation:

1. `NAV_GROUPS` holds groups, translation keys, route ids and gating flags.
   There is exactly one list; neither app defines one.
2. `NAV_ROUTES` maps each route id to a **per-platform path** — web stores the
   segment after `/{l1}/{l2}/`, mobile stores the absolute expo-router href
   (which includes tab groups and cannot be derived from the web segment).
3. `navGroupsFor({ l2, platform, hasTextbook })` applies the gating and resolves
   each link to that platform's `href`.
4. `NavRouteId` doubles as the **icon id**. Each app keeps its own icon
   components — lucide, or SF Symbols for the iOS native menu — because icons
   are React/JSX and per-platform (ADR-0003).

### What stays per-platform

- Icon components and the menu widgets themselves.
- The URL prefixing: web prepends `/{l1}/{l2}/` for language-scoped routes and preserves absolute public paths (Apps → `/get-apps`); mobile pushes internal hrefs and opens the existing HTTPS destination for Apps.
- The textbook predicate: `hasTextbookForL2` lives in `@langplayer/textbooks`,
  which `packages/shared` must not depend on, so the caller passes
  `hasTextbook` in. Word-list support is already shared and is applied inside.

### Platform-specific items

A link can declare `platforms: ['web']` (today: `grammar`). This is preferred
over omitting the route from one map, so the platform gap is visible in the data
instead of looking like a typo. `nav.test.ts` fails if a declared link has no
route on a platform that offers it — "added a menu item, forgot a route" is now
a red test rather than a missing menu entry on one device.

## Consequences

- **Adding a menu item is one edit** in `packages/shared/src/nav.ts`, plus an
  icon entry per app. Nothing can appear on one device and not another.
- Gating rules (`requiresWordList`, `requiresChinese`, `requiresTextbook`) are
  stated once instead of being re-derived per surface.
- `packages/shared` gains a product-level contract: it now knows both apps' URL
  shapes for these routes. Renaming a mobile or web route means updating
  `NAV_ROUTES` — which is the point, and the tests cover it.
- ADR-0003 still holds: no JSX, no React, no platform imports in the shared
  module. This shares *data and pure functions*, which ADR-0003 explicitly
  permits.
- Tests: `packages/shared/src/nav.test.ts` covers gating per language and
  platform; `apps/mobile/lib/nav-single-source.test.ts` fails if either mobile
  surface reintroduces a local list.
