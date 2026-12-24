# SPEC-070: Prepare Graphics for App Stores

## Metadata

- **Spec ID**: SPEC-070
- **Feature**: Produce and maintain store-listing graphics (icons, feature graphic,
  screenshots) for the current Language Player iOS and Android apps
- **Status**: complete (workflow specified); current screenshot refresh pending
- **Created**: 2026-08-12
- **Updated**: 2026-12-23
- **See also**: [ADR-0013 — App Store Strategy](../adr/0013-app-store-strategy.md) · [SPEC-048 — Mobile Release Plan](048-mobile-release-plan.md) · [SPEC-067 — Google Play Release Runbook](067-google-play-release-runbook.md)

## Overview

**Current release checklist (2026-12-23):** use the [ten prioritized screenshots](#prioritized-screenshot-list) below. The original August 2026 five-screen core list and its older ten-shot expansion are superseded; they are historical only, not an additional or alternative active checklist.

Use a single editorial shot list, consistent demo state and naming across
stores, but **capture each platform and form factor in the actual native
app**. A current screenshot should demonstrate a real learning flow, not
merely an account or settings screen.

The previous August 2026 capture/export plan and completed asset records
are preserved under [Historical only — superseded August 2026 capture plan](#historical-only--superseded-august-2026-capture-plan).
Its cross-platform conversions are **not** the procedure for this refresh.

## Current store requirements (checked 2026-12-23)

Use the official [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
and [App Review Guidelines §§ 2.3.3, 2.3.9–2.3.10](https://developer.apple.com/app-store/review/guidelines/#accurate-metadata),
and [Google Play preview asset requirements](https://support.google.com/googleplay/android-developer/answer/9866151).
Check the selected listing and its upload validation again before publishing.

| Deliverable | Store | Format / native size target | Count and capture device |
|---|---|---|---|
| iPhone screenshots | App Store | Opaque PNG or JPEG; **1290 × 2796** portrait is accepted for the large Dynamic Island display (iPhone 15 Pro Max); alternative genuine large captures 1260 × 2736 or 1320 × 2868, or the swapped landscape dimensions | 1–10 per size; target 10 current native iPhone screenshots |
| iPad screenshots | App Store | **13-inch category is required for iPadOS**: 2064 × 2752 or 2048 × 2732 portrait, or 2752 × 2064 / 2732 × 2048 landscape | 1–10 per size; target 10 on an actual supported 13-inch / 12.9-inch iPad model, or that precise native iOS simulator profile |
| Android phone screenshots | Google Play | Opaque PNG or JPEG; 9:16 portrait 1080 × 1920 or 16:9 landscape 1920 × 1080 preferred. Accepted phone dimensions 320–3840 px per side, long-to-short ratio ≤ 2.3, ≤8 MB each. | 2–8; target 8 native Android phone captures |
| Android 7-inch tablet screenshots | Google Play | Opaque PNG or JPEG; choose actual 1920 × 1080 landscape or 1080 × 1920 portrait native tablet layout (fits the large-screen guidance and general limits) | Target 4–8, preferably 8; capture on representative native Android 7-inch hardware/emulator |
| Android 10-inch tablet screenshots | Google Play | Same candidate resolutions as above, separately capture the actual Android tablet layout | Target 4–8, preferably 8; representative 10-inch hardware/emulator |
| App icon | Both | Play 512 × 512, 32-bit PNG, ≤1024 KB, square without baked-in mask/shadow; Apple 1024 × 1024 RGB, opaque source icon | One each, derived from the existing `apps/mobile/assets/icon.png` as appropriate |
| Feature graphic | Google Play | Opaque PNG or JPEG, 1024 × 500 | One; separate composed promotional graphic, not a substitute for a screenshot |
| App preview | App Store (optional) | MOV, M4V or MP4, 15–30 s, ≤500 MB, appropriate device resolution | Up to three |
| Preview video | Google Play (optional) | Public/unlisted, embeddable YouTube video; ads disabled, no age restriction | One |

Apple's required-device summary now names the medium Dynamic Island iPhone
and 13-inch iPad categories. Its scaling guidance allows the highest
applicable resolution to supply consistent smaller layouts. Upload the actual
iPhone 15 Pro Max captures to the accepted large set, then verify that
App Store Connect supplies the required medium category in its media manager.
If a separate medium capture is required, produce a genuine 1179 × 2556 or
1206 × 2622 portrait set (or landscape dimensions reversed) from an accepted
medium iPhone profile. Never generate that set by stretching the large
screens manually. An 11-inch iPad screenshot is useful for QA but is not a
13-inch screenshot. Apple will scale the largest suitable iPad set to
smaller iPad classes; add smaller genuine captures only if the layout merits
its own set.

Google Play requires at least two screenshots overall; its phone section
allows 2–8 and its current large-screen directions call for 4–8 tablet
screenshots, 16:9 or 9:16, within 1080–7680 px. Choose native 1080 × 1920 or
1920 × 1080 capture surfaces when feasible; both satisfy those directions
and the general 3840 px ceiling. At least four images at those resolutions
and aspect ratios qualify for screenshot-based recommendation formats.
If a Pixel's native portrait is 1080 × 2400, keep that original and validate
the store's acceptance rather than distorting it; for recommendation-ready
9:16, capture the actual app at a supported Android 9:16 display instead.

No TV, Chromebook-specific, Wear OS or XR assets are planned unless those
targets are added. Recheck later requirements before that expansion. Apple's
current documentation also flags an iPhone Duo screenshot requirement from
April 2027 for apps using the iOS 27.1 SDK or newer; this is not a requirement
for the December 2026 refresh.

## Prioritized screenshot list

Use the same story on each real device; adapt the UI composition to the phone
or tablet's natural layout. Use the same story, UI language and learning-language examples consistently throughout a set. **Capture every screenshot in portrait orientation and dark mode, signed in to an account with an active Pro subscription**, on every platform and device size. **Use two learning languages per localized ten-shot set: six primary-language shots and four secondary-language shots.** For the English UI listing, use six Mandarin Chinese and four Spanish shots. For the Simplified Chinese UI listing, use six English and four Japanese shots. Assign the primary learning language to shots 01–04, 07 and 09; assign the secondary language to shots 05–06, 08 and 10. Keep the same feature and language assignment across equivalent device sets. This December 2026 capture round is iOS-only; Android can follow independently.

The first three shots carry the strongest product story. Apple can use all
ten; Google Play has eight slots per device, so start with 01–08 and use 09–10
as alternatives when a different emphasis makes sense.

| Priority / filename stem | Feature / shot | Capture state that should be legible |
|---|---|---|
| 01-dashboard | Learning dashboard | Current native dashboard showing substantive media, reading and study widgets, with sample activity |
| 02-video-subtitles | Learn through real video | Play a rights-cleared example video; show interactive source subtitles, translation if appropriate, and readable player controls |
| 03-dictionary-popup | Instant word lookup | Tap a source word: current tabbed popup with a legible definition, pronunciation/level where relevant and useful sentence context; no obscuring keyboard |
| 04-explore | Find videos at your level | Populated Explore feed with language and level controls and a realistic media selection |
| 05-pdf-page | Read an original PDF | Page View of a rights-cleared illustrated or typeset PDF, with saved-word marking or a demonstrated word interaction; preserve page layout |
| 06-reader-text | Read comfortably | Clean Text View of the same PDF passage as shot 05; display the natural page/translation layout with relevant glosses |
| 07-vocabulary-test | Find your vocabulary level | Prefer a genuine completed result if one is available and suitable for public display; otherwise show an actual unanswered test question. Estimates vocabulary recognition, not general fluency. |
| 08-review | Retain vocabulary | Populated SRS review card showing its target word and context |
| 09-language-picker | Many learning languages | Open L2 picker with authentic language rows and stored level badges; keyboard dismissed and confirm button visible |
| 10-saved-words | Build your vocabulary | A populated Saved Words view with legible definitions, examples and solid saved bookmarks |

Do not repeat virtually identical Settings, Profile, Go Pro, search or
generic lists to fill quotas. In-app screenshots must reflect the version being submitted,
not a speculative mockup of an unreleased feature.

## Native-device capture plan and checklist

Capture only after the intended build and UI are ready. Prefer release or
internal builds with clean app chrome, and record the exact build/version,
device, orientation, locale and sample surface. A debug build is useful for
staging/QA only if its visible UI matches the actual new release; no debug
menus, test flags, local error messages or developer overlays in deliverables.

| Set | Capture target | Upload/validation checklist |
|---|---|---|
| Apple iPhone | iPhone 15 Pro Max, native 1290 × 2796 portrait | [ ] 01–10 captured [ ] dimensions and content checked [ ] large set uploaded, required smaller set verified via Apple scaling or separate native capture |
| Apple iPad | Correct 13-inch category supported device or native simulator, native 2064 × 2752 or 2048 × 2732 portrait | [ ] target hardware/profile available [ ] 01–10 captured [ ] dimensions and content checked [ ] 13-inch set uploaded, smaller categories verified |
| Play phone | Android phone or representative native Android 9:16 portrait emulator if physical aspect differs | [ ] 01–08 captured [ ] size/format checked [ ] screenshot alt text recorded [ ] phone set uploaded |
| Play 7-inch tablet | Representative Android 7-inch tablet hardware or emulator | [ ] target available [ ] 01–08 captured (at least 4 if supplying tablet set) [ ] size/format and alt text checked [ ] correct slot uploaded |
| Play 10-inch tablet | Representative Android 10-inch tablet hardware or emulator | [ ] target available [ ] 01–08 captured (at least 4 if supplying tablet set) [ ] size/format and alt text checked [ ] correct slot uploaded |
| Icon + feature graphic | Existing source icon; feature graphic refresh only if needed | [ ] inspect current listing [ ] verify dimensions, rights and branding [ ] update only the assets that need replacement |

If the relevant device or native simulator is not available, mark its set
pending. Do **not** resize the 11-inch iPad Air/iPad 10 to the 13-inch
category, derive Apple screenshots from Pixel/Android captures, derive
Play screenshots from iPad, reuse one tablet layout for a different device
without checking it, or substitute the web browser or an image mockup.
Identical editorial content does not establish a matching native layout.

**Capture/export workflow:**

1. Configure an isolated sample profile with a legitimate active Pro subscription and rights-cleared sample materials. Select dark mode in the app and verify both the theme and Pro entitlement before capturing every shot. Do not change subscription entitlements or purchase a plan solely for this procedure; use an authorized existing Pro account. Avoid showing personal account or billing information.
   Navigate manually or through current app-supported deep links; wait for
   actual video, saved cards, test data or reader content.
2. For a physical device, use its native screen capture or the existing
   documented device-capture tooling. Android example:
   `adb -s <device> exec-out screencap -p > <filename>.png`.
   For an available exact-target iOS simulator, use
   `xcrun simctl io <simulator> screenshot <filename>.png`.
   For physical Apple devices use the native screenshot/capture workflow in
   [ARCH-028 — Local Development Runbook](../arch/028-local-development-runbook.md).
   Do not change another device's settings or install runtimes merely as a
   fallback without authorization.
3. Save untouched originals at their native resolution. Validate dimensions,
   format and alpha via e.g.
   `sips -g pixelWidth -g pixelHeight -g format -g hasAlpha <filename>.png`.
   Export an opaque copy only if conversion is needed; preserve the exact
   geometry and avoid stretching, cropping essential UI, upscaling, or
   artificially removing the device/layout distinction. A feature graphic
   may be separately composed or cropped with rights-cleared imagery.
4. Inspect full-size outputs for wrong states, unavailable functionality,
   blocked videos, blank panes, overlapping UI, clipped controls, stale
   localizations and private details. Keep the order and sample language
   consistent. Record file dimensions and Play alt text in the private
   asset manifest.
5. Review the final set in each device's actual store slot before submitting
   it. Capture/preparation does not itself authorize a listing upload or a
   release submission; perform those only when requested.

## Storage and source of truth

**Verified 2026-12-23:**

- The August 2026 screenshots were **tracked in Git** at commit `506d6d2855315cfa55aa71f78297fbeb015b8c65`: 20 historical originals, 40 derived screenshots and one feature graphic (about 57 MiB total). All 61 files were checked against the remote-tracking commit before replacing the working-copy screenshots. The 60 superseded screenshot PNGs remain recoverable from Git history; the separately useful Play feature graphic is preserved at `apps/mobile/store-assets/google-play/feature-graphic-1024x500.png`.
- The repository's `tmp/` is gitignored; its iPad QA captures
  (`tmp/qa-ipad-2026-12-23/`) are private temporary testing evidence, not
  approved store images. Use `tmp/store-graphics/` as gitignored staging
  for the new capture pass if necessary.
- An existing separate asset folder is present in the owner's Dropbox:
  `Work/Language Player/Graphics/Language Player Go/Screenshots/`.
  The folder contains 35 older image files, including App Store iPhone
  size subfolders and named iPad screenshots. It is a suitable existing
  parent for versioned capture sets. The December 23 original capture archive remains there.

**Capture archive:** retain the private versioned originals in Dropbox, e.g.:

```text
Screenshots/
  YYYY-MM-DD-vX.Y.Z-build-N/
    manifest.md
    ios/iphone-15-pro-max-1290x2796/en-US/original/
    ios/iphone-15-pro-max-1290x2796/zh-Hans/original/
    ios/ipad-13in-2064x2752/en-US/original/
    ios/ipad-13in-2064x2752/zh-Hans/original/
    android/phone-1080x1920/en-US/original/
    android/tablet-7in-1920x1080/en-US/original/
    android/tablet-10in-1920x1080/en-US/original/
    exports/
```

**Current Git working directory:** keep only the current screenshot set under `apps/mobile/store-assets/screenshots/`, organized as platform / storefront locale / native device resolution. The four current iOS folders each contain ten PNGs and the root manifest records capture provenance.

```text
screenshots/
  manifest.md
  ios/
    en-US/
      iphone-1290x2796/
      ipad-2064x2752/
    zh-Hans/
      iphone-1290x2796/
      ipad-2064x2752/
```

Future Android screenshots use the same platform / locale / device pattern. Stage native captures in Dropbox or ignored temporary folders while Metro is running. Copy the current selected images into the working directory for review and store preparation; preserve original dimensions and export opaque RGB PNGs. The manifest should contain build/
commit, device model/resolution, orientation, filename, capture state, alt
text (Play) and upload status. Keep existing access restrictions, do not
share a public link, and ensure no new screenshot/manifest is staged in Git
unless explicitly requested. The repository is public: check screenshot content and rights before committing or uploading. Superseded assets remain recoverable in Git history; do not rewrite history.

## Content rules (both stores)

- Show the current app in use on the actual target platform. No web
  substitute, emulator chrome, decorative device frames, hands or non-UI
  filler; prefer unadorned screenshots for this pass.
- Use rights-cleared media and books. Use fictional/sample account
  details; avoid personal libraries, email, names, alerts, secrets,
  developer server URLs and other private data. Represent Pro features
  accurately and distinguish paid access where relevant.
- No ranking claims, platform/store logos, promotional prices or install
  calls to action. If optional text or feature-graphic overlays are used,
  localize them, keep UI primary, and avoid obstructing any real controls.
- Screenshots and feature graphic must be opaque. Play screenshots are
  ≤8 MB each; provide concise alt text up to 140 characters in the private
  manifest for upload.

## Historical only — superseded August 2026 capture plan

Keep this record for provenance, **not** as a recommendation to reuse the
old cross-platform transforms. A prior pass captured 10 Chinese phone shots
on a Pixel and 10 tablet shots on an 11-inch iPad; it derived multiple store
sets by scaling/cropping those originals. That is the procedure being
superseded here.

| Historical tracked folder (at commit `506d6d285`) relative to `apps/mobile/store-assets/screenshots/` | PNGs | Historic output |
|---|---:|---|
| `phone/zh/original/` | 10 | Android original 1080 × 2400 |
| `phone/zh/apple-app-store-iphone-1320x2868/` | 10 | Derived iPhone-size exports from old Android originals |
| `phone/zh/google-play-phone-1080x1920/` | 10 | Derived Play phone exports |
| `tablet/original/` | 10 | iPad original 2360 × 1640 landscape |
| `tablet/apple-app-store-ipad-2732x2048/` | 10 | Derived 2732 × 2048 landscape exports |
| `tablet/google-play-tablet-1920x1080/` | 10 | Derived Play tablet exports, formerly reused for 7-inch and 10-inch |
| `tablet/google-play-feature-graphic-1024x500/` | 1 | Explore feature graphic |

The historical five-screen core was Explore, video with subtitles, dictionary popup, saved words/review, and Reader. It is no longer the capture checklist.

The old ten-shot phone/tablet sequence was Explore, video, dictionary, saved words,
review, reader, display settings, profile, Go Pro, music. On 2026-08-12 the
spec recorded six previously uploaded iPhone 6.9-inch images, and a Play
icon export awaiting its slot. The 2026-08-14 API checks superseded those
status notes: [SPEC-048](048-mobile-release-plan.md) recorded iPhone 6.7-inch
×10 and the iPad sets ×3 and ×9 in the en-CA 3.0.0/3.1.0 localizations;
[SPEC-067](067-google-play-release-runbook.md#44-store-listing) recorded
Play icon ×1, feature graphic ×1, phone ×2, 7-inch ×6, and 10-inch ×6.

Those are completed historical capture/upload observations, not assertions
about which assets are currently live. This refresh has no new captures or
uploads recorded yet.

## Dependencies

- [SPEC-048 — Mobile Release Plan](048-mobile-release-plan.md)
- [SPEC-067 — Google Play Release Runbook](067-google-play-release-runbook.md)
- [ARCH-028 — Local Development Runbook](../arch/028-local-development-runbook.md)
- `apps/mobile/assets/icon.png` — source app icon


## Open questions

1. Confirm final public-use rights and that the release build matches the selected screenshots before submitting. On December 23, 2026, the refreshed four sets (40 screenshots) were placed and verified on the editable 3.30.2 version in App Store Connect, in en-CA (English UI) and zh-Hans. Simplified Chinese metadata is saved in `apps/mobile/store-assets/app-store-metadata/zh-Hans.json`. The same screenshots and metadata were carried forward to version 3.30.4 (build 67), submitted for App Review December 23, 2026; see the build ledger and capture manifest.
2. If a preferred English Image Reader image is supplied, compare it with the original fallback in the demo and retake the affected dashboard if stronger.
3. Add other storefront localizations in later rounds only if their audience and content warrant separate sets.

Resolved for this capture round: shot 06 is PDF Clean Text View paired with Page View; shot 07 prefers a genuine completed result with a live question allowed when none exists; shot 10 is Saved Words. English and Simplified Chinese storefront language splits, portrait orientation, dark mode, and active Pro are fixed.
