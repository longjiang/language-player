# SPEC-073: About Page (web + mobile)

## Metadata

- **Spec ID**: SPEC-073
- **Feature**: Update the About surface in `apps/web` and `apps/mobile` with
  contact information, docs, and tokenizer-test links
- **Status**: complete
- **Created**: 2026-08-12
- **ROADMAP Phase**: Phase 2.5 — UI Internationalization / general polish
- **See also**: [SPEC-071 — Classic Route Redirect Adapter](071-classic-route-redirect-adapter.md) · [SPEC-072 — Channels Directory + Subscriptions](072-channels-directory-and-subscriptions.md)

## 1. Overview

The About surface is a modal dialog in both apps (web already uses one; mobile
currently has a dedicated route that becomes a dialog). It currently shows
technical build metadata but no way to reach support, the documentation, or
the tokenizer test. This spec updates both apps:

- Remove the commit and branch display fields
- Add a contact block (email support + Discord server)
- Add a documentation link
- Add a tokenizer test link (new on web; mobile already has one)

## 2. Current State

### Web (`apps/web`)

- `AboutContent` is rendered inside the UserMenu's `AboutDialog`
  (`apps/web/src/components/about/about-content.tsx`,
  `apps/web/src/components/about/about-dialog.tsx`)
- Add a thin `/{l1}/{l2}/about` route that opens the dialog — it is a stable
  deep-link target for Classic's `/contact-us` redirect (SPEC-071)
- Shows: version, build date, environment, **commit**, **branch**
- No contact, docs, or tokenizer links

### Mobile (`apps/mobile`)

- Dedicated route `(tabs)/(me)/about.tsx`, opened from the UserMenu — becomes
  a modal dialog instead (same pattern as web)
- Shows: version, build date, environment
- No commit/branch fields (keep it that way)
- Has a dev-only tokenizer test link
- No contact or docs links

## 3. Requirements

### 3.1 Remove commit and branch

- Web: delete the two hardcoded `Commit` / `Branch` rows from `AboutContent`
- Mobile: no commit/branch fields exist — do not add them back

Keep the version, build date, and environment rows.

### 3.2 Contact block

Add a "Contact" card/section to both apps with:

| Item | Value |
|---|---|
| Email support | `jon.long@zerotohero.ca` (mailto link) |
| Discord server | `https://discord.gg/D7vKcuKXuA` (same link as Classic's contact page) |

Both platforms render each row as a label + chevron link — the raw email
address and Discord URL are intentionally hidden. Web uses `mailto:` /
`Linking`-style navigation; mobile uses `Linking.openURL`.

### 3.3 Documentation link

- Web: link to `/{l1}/{l2}/docs`
- Mobile: link to `(tabs)/(me)/docs`

The link lives inside the modal and closes it before navigating.

Label: `title.docs`.

### 3.4 Tokenizer test link

- Web: link to `/{l1}/{l2}/tokenizer` (new)
- Mobile: existing link to `(tabs)/(me)/tokenizer-test`; make it visible in
  all builds (currently `__DEV__` only) for parity

Label: `title.tokenizer_test`.

### 3.5 Modal behavior (mobile)

- Add a mobile `AboutDialog` component mirroring web's `AboutDialog`
- Render as a **bottom sheet on phones** and a **centered dialog on larger
  screens** (tablets, landscape) using the existing responsive breakpoint
  (e.g. `useResponsive().isSm`)
- Remove the `(tabs)/(me)/about` route from the Me stack layout and from the
  UserMenu's navigation; the UserMenu opens the dialog instead

### 3.6 Deep-link route (web)

- Add `/{l1}/{l2}/about` which renders the `AboutDialog` open on mount; closing
  it navigates back to Explore
- The About UI itself remains a modal — the route is only a stable URL target
- Classic's `/contact-us` now redirects (308) to the public support page (§3.7; SPEC-071)

### 3.7 Public support page (App Store support URL)

`/support` is a public, L2-independent, server-rendered route. As with
`/docs`, optional `?l1=<supported UI locale>` selects the language, otherwise
the browser language is resolved with English fallback. Use the shared
translation catalog for the page heading, support copy and link labels.
The Email support card visibly prints the copyable address and links directly
to `mailto:support@zerotohero.ca`; the established Discord invite and documentation for the same
locale are available without authentication, client JavaScript or a dialog.
Email and Discord sit side by side on wider screens and stack on phones;
a Documentation heading, the shared Ask AI button, localized search, and the
complete documentation table of contents appear below the contact cards.
The search and table of contents share the same implementation as the Docs
page; searching replaces the tree with matching articles.
The legacy `/{l1}/{l2}/contact-us` URL redirects to `/support?l1={l1}` so
already-published support URLs remain functional. Support replaces Docs in the web user menu for guests and signed-in users.
In the web About dialog, a single Support link under Contact Us replaces
the direct email and Discord rows. Both destinations remain on the public page;
the existing About documentation link stays unchanged. Native mobile mirrors the
web navigation with a Support screen in the Me stack, using the existing
localized native docs directory, article detail view, search and Ask AI.
Email and Discord appear together on wider devices and stack on phones.
Each article shows just the Markdown H1 (native uses its document title only
as a fallback when the Markdown has no opening H1). The native article
header keeps Back, Ask AI and the compact table-of-contents opener in an
in-flow action row that can wrap and remains above the compact scroll body;
the opener is absent when the permanent
wide sidebar is visible. The compact web article drawer has its close button
in the same in-flow action row as Ask AI, not over it. Docs directory and
article sidebar use the shared embedded search and clear icon convention;
their existing query, results and navigation behavior remains intact.
Recommended App Store Connect Support URL:
`https://languageplayer.io/support?l1=en`.

## 4. Layout

Both dialogs keep the existing header (logo + app name + "About") and footer
(copyright), then render, in order:

1. Build info card (version, build date, environment — no commit/branch)
2. Contact card (email support, Discord server)
3. Links card (Documentation, Tokenizer Test)

## 5. Wireframes

### 5.1 Web dialog (centered modal, ~512px wide)

```
┌─────────────────────────────────────────────────┐
│                                          [X]    │
│                    ┌─────┐                      │
│                    │Logo │                      │
│                    └─────┘                      │
│               Language Player                   │
│                   About                         │
│                                                 │
│  ┌───────────────────────────────────────────┐  │
│  │ Version            v0.0.0                │  │
│  │ Build Date         2026-08-12            │  │
│  │ Environment        production            │  │
│  └───────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────┐  │
│  │ Contact                                  │  │
│  │ ✉ Email support                    →    │  │
│  │ 💬 Discord server                  →    │  │
│  └───────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────┐  │
│  │ Documentation                      →     │  │
│  │ Tokenizer Test                     →     │  │
│  │                                          │  │
│  └───────────────────────────────────────────┘  │
│                                                 │
│            © 2026 Language Player               │
└─────────────────────────────────────────────────┘
```

### 5.2 Mobile dialog (bottom sheet, ~85vw wide)

```
┌──────────────────────────────┐
│ [X]            About         │
│           ┌─────┐            │
│           │Logo │            │
│           └─────┘            │
│        Language Player       │
│                              │
│  ┌────────────────────────┐  │
│  │ Version     v0.0.0     │  │
│  │ Build Date  2026-08-12 │  │
│  │ Environment development│  │
│  └────────────────────────┘  │
│  ┌────────────────────────┐  │
│  │ Contact                │  │
│  │ ✉ Email support     ›  │  │
│  │ 💬 Discord server   ›  │  │
│  └────────────────────────┘  │
│  ┌────────────────────────┐  │
│  │ Documentation          │  │
│  │ Tokenizer Test         │  │
│  └────────────────────────┘  │
│                              │
│   © 2026 Language Player     │
└──────────────────────────────┘
```

Notes:

- Email and Discord rows are tappable chevron links; the raw address/URL is
  never shown. Web arrows indicate navigation; mobile rows use the whole row
  as the tap target with a chevron
- Documentation and Tokenizer Test rows close the dialog before navigating
- Mobile uses a bottom sheet with a close button on phones and a centered
  dialog on larger screens; web always uses a centered dialog

## 6. i18n

Existing keys:

- `action.email_support`
- `action.contact_us`
- `title.docs`
- `title.tokenizer_test`
- `label.version`, `label.build_date`, `label.environment`

New key (added through the `translations.csv` workflow):

- `label.discord_server` — "Discord server"

## 7. Acceptance Criteria

- About no longer shows a commit hash or branch anywhere
- About is a modal dialog in both apps (mobile no longer has an `/about` route)
- Mobile About renders as a bottom sheet on phones and a centered dialog on
  larger screens
- Web `/{l1}/{l2}/about` opens the About dialog; Classic `/contact-us`
  redirects to the public support page (§3.7)
- Email support row opens `mailto:jon.long@zerotohero.ca`
- Discord row opens `https://discord.gg/D7vKcuKXuA`
- Documentation link navigates to docs in both apps
- Tokenizer test link navigates to the tokenizer page/screen in both apps
- Mobile tokenizer link is no longer dev-only

## 8. Testing

- Web: typecheck, lint, existing Vitest suite, `npm run build:check -w apps/web`
- Mobile: typecheck (`cd apps/mobile && ./node_modules/.bin/tsc --noEmit`)
- Manual: open About from the user menu in both apps; verify each link
