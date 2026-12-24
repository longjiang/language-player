# iOS store screenshot capture — 2026-12-23

Status: 40 native PNG candidates captured and verified, all opaque RGB. Working tree layout: ios/<locale>/<device-resolution>/. The original capture archive remains in Dropbox. Local folder en-US maps to the existing en-CA storefront locale. Uploaded to the editable App Store Connect draft on December 23, 2026, then retained when the draft was updated to version 3.30.4 (build 67); submitted for App Review on December 23, 2026 (Waiting for Review). All 40 placements verified in order (10 iPhone + 10 iPad for en-CA and zh-Hans).

## Capture requirements
- Portrait, dark mode, active Pro entitlement.
- Physical iPhone 15 Pro Max: 1290 × 2796, dev-build ledger 68, user's existing signed-in account.
- iPad Pro 13-inch (M5), iOS 26.5 simulator: 2064 × 2752, fresh ARM64 Debug native shell from source commit 506d6d285 (subsequent commits were documentation-only) (CFBundleVersion 66), existing authorized Pro App Review demo account.
- English UI: shots 01–04, 07, 09 Chinese; 05–06, 08, 10 Spanish.
- Simplified Chinese UI: shots 01–04, 07, 09 English; 05–06, 08, 10 Japanese.
- iPhone shot 07 uses the actual existing completed level result; iPad uses actual live questions because the demo account had no completed results. No fabricated scores.
- iPhone PDFs are the user's existing books; iPad Spanish/Japanese PDFs are original reading samples, with actual native PDF text extraction, saved words, and translations.
- The English Image Reader preview on iPad uses an original temporary sample until the preferred image is supplied.

## Pre-submission review
- All shots are candidates; check suitability/rights of third-party catalog thumbnails, videos and book excerpts before publishing. The Japanese iPhone review shot was replaced in the working directory with the user-supplied neutral word 漲る. The user-supplied review retake was flattened onto the matching dark background, and its 1290 × 2796 dimensions are unchanged. Dropbox retains the prior archived candidate.
- Native captures, no resizing, web mockups or cross-platform reuse. All working-tree screenshots are opaque RGB PNGs. The iPad originals had fully opaque alpha channels that were stripped without changing RGB pixels; the user-supplied Japanese iPhone review screenshot was composited onto the matching dark background.
- The phone has been restored to Simplified Chinese UI, Spanish learning language, dark mode and Do Not Disturb. No user review answer, rating, saved vocabulary or notes were altered.
- Some PNGs may be online-only placeholders locally. Dropbox cloud metadata confirmed all files have nonzero content; download on demand rather than taking new captures.

## Current working-tree candidates (native dimensions)

### ios/en-US/iphone-1290x2796

| File | Candidate bytes |
|---|---:|
| 01-dashboard-zh.png | 2061091 |
| 02-video-subtitles-zh.png | 1518736 |
| 03-dictionary-popup-zh.png | 1435169 |
| 04-explore-zh.png | 3468310 |
| 05-pdf-page-view-es.png | 3310066 |
| 06-pdf-clean-text-es.png | 878254 |
| 07-level-test-result-zh.png | 205531 |
| 08-review-es.png | 220988 |
| 09-language-picker-zh.png | 370410 |
| 10-saved-words-es.png | 280780 |

### ios/zh-Hans/iphone-1290x2796

| File | Candidate bytes |
|---|---:|
| 01-dashboard-en.png | 2384971 |
| 02-video-subtitles-en.png | 705163 |
| 03-dictionary-popup-en.png | 1009223 |
| 04-explore-en.png | 3220122 |
| 05-pdf-page-view-ja.png | 925124 |
| 06-pdf-clean-text-ja.png | 371478 |
| 07-level-test-result-en.png | 178847 |
| 08-review-ja.png | 237886 |
| 09-language-picker-en.png | 233425 |
| 10-saved-words-ja.png | 304178 |

### ios/en-US/ipad-2064x2752

| File | Candidate bytes |
|---|---:|
| 01-dashboard-zh.png | 1375661 |
| 02-video-subtitles-zh.png | 1645982 |
| 03-dictionary-popup-zh.png | 1072118 |
| 04-explore-zh.png | 3386802 |
| 05-pdf-page-es.png | 1269318 |
| 06-reader-text-es.png | 567748 |
| 07-vocabulary-test-zh.png | 97514 |
| 08-review-es.png | 149777 |
| 09-language-picker-zh.png | 1101536 |
| 10-saved-words-es.png | 380465 |

### ios/zh-Hans/ipad-2064x2752

| File | Candidate bytes |
|---|---:|
| 01-dashboard-en.png | 1390015 |
| 02-video-subtitles-en.png | 778445 |
| 03-dictionary-popup-en.png | 626044 |
| 04-explore-en.png | 3107398 |
| 05-pdf-page-ja.png | 1338772 |
| 06-reader-text-ja.png | 763958 |
| 07-vocabulary-test-en.png | 138897 |
| 08-review-ja.png | 150582 |
| 09-language-picker-en.png | 1069085 |
| 10-saved-words-ja.png | 382048 |

## Sample sources on iPad

- Chinese Zero to Hero lesson video; existing real video catalog and curated playlists.
- Lu Xun, *吶喊* (Project Gutenberg #27166); Jane Austen, *Pride and Prejudice* (Project Gutenberg #1342); Natsume Sōseki, *吾輩は猫である* (Aozora Bunko #789); Spanish EPUBs from the user's collection.
- Original Spanish and Japanese PDF sample reading passages and original fallback Image Reader cards; genuine saved vocabulary and notes created on the demo account; actual AI roleplay conversations.


## App Store Connect status

- Version 3.30.2: REJECTED/editable, attached build 64 (VALID).
- Simplified Chinese app information and localized version metadata are saved; verified description, 94-byte keyword string, release notes and localized Support URL. Source localized metadata: `../app-store-metadata/zh-Hans.json`.
- 40 processed screenshot placements verified in sequence across the two device groups and two locales. The superseded draft placements were removed, not their underlying library images.
- Not submitted for review. Verify the final release build matches the screenshot UI, and confirm content rights before resubmission.
