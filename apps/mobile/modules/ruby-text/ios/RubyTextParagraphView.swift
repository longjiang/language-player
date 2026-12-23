import CoreText
import ExpoModulesCore
import QuartzCore
import UIKit

/**
 * Selectable UITextView that presents a minimal selection context menu
 * (SPEC-033 tooltip revision): exactly Copy / Read Aloud / Look Up. Copy is
 * the system action; Read Aloud / Look Up are custom selectors forwarded to
 * the owning paragraph view (which emits an `onSelectionAction` event so the
 * JS side speaks the selection or opens the dictionary popup). Every other
 * standard edit-menu action (Select All, Paste, …) is suppressed.
 *
 * This class is the view you select in, so it owns `canPerformAction` and the
 * custom selectors; the paragraph view holds a weak back-reference to emit.
 */
private final class RubySelectionTextView: UITextView {
  weak var source: RubyTextParagraphView?

  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if action == #selector(UIResponderStandardEditActions.copy(_:)) { return true }
    if action == #selector(readAloud(_:)) { return true }
    if action == #selector(readFromHere(_:)) { return source?.selectionActionLabels?["readFromHere"] != nil }
    if action == #selector(lookUp(_:)) { return true }
    return false
  }

  @objc func readAloud(_ sender: Any?) { source?.emitSelectionAction("readAloud") }
  @objc func readFromHere(_ sender: Any?) { source?.emitSelectionAction("readFromHere") }
  @objc func lookUp(_ sender: Any?) { source?.emitSelectionAction("lookUp") }
}

/**
 * Token-tap recognizer that remembers when the touch driving it began.
 *
 * A UITapGestureRecognizer judges a tap by MOVEMENT only — there is no upper
 * bound on how long the finger may rest — so a stationary press-and-hold that
 * creates a text selection also satisfies it. Stamping the touch-down time
 * lets the paragraph view tell "this release ended a selection gesture" apart
 * from "this release is a genuine token tap" (see
 * `RubyTextParagraphView.selectionEstablishedDuringCurrentTouch`).
 */
private final class TokenTapGesture: UITapGestureRecognizer {
  private(set) var touchDownTime: CFTimeInterval = 0

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    touchDownTime = CACurrentMediaTime()
    super.touchesBegan(touches, with: event)
  }
}

/**
 * Paragraph-level ruby renderer (iOS only).
 *
 * Unlike RubyTextView (one UILabel per token), this view puts an entire
 * block of tokens into ONE attributed string rendered by a single
 * UITextView. Core Text can then see every neighbor glyph while laying out
 * the line, so CTRubyAlignment/CTRubyOverhang can actually compute against
 * adjacent tokens (JIS-style overhang into punctuation blanks and at line
 * edges) instead of being confined to one token's box.
 *
 * Fabric/Yoga does not measure custom host views, so JS renders an invisible
 * RN Text with the same font/line-height and passes the exact box via
 * `style`. Taps are mapped back to a token id using UITextView's UITextInput
 * geometry (closestPosition → UTF-16 offset → run lookup).
 *
 * The text view is selectable (SPEC-084): drag-selection reports UTF-16
 * offsets of the BASE text (readings are CTRubyAnnotation attributes, not
 * part of the string), so selection.toString() matches the source text like
 * web's select-none annotations.
 */
internal final class RubyTextParagraphView: ExpoView {
  /// Last mounted paragraph view, so the JS side can pull diagnostics through
  /// the module when a paragraph renders blank (dev builds only).
  internal static weak var lastDiagnosticsView: RubyTextParagraphView?

  private let textView = RubySelectionTextView()
  /// Token-tap recognizer (see `TokenTapGesture`): records its touch-down time
  /// so the release that ended a selection gesture is not ALSO read as a tap.
  private let tokenTap = TokenTapGesture()
  /// CACurrentMediaTime() of the last NON-collapsed selection change. Only
  /// non-collapsed changes are stamped: a tap that merely dismisses an old
  /// selection (the textView collapses it) must still count as a tap.
  private var lastSelectionChangeTime: CFTimeInterval = 0
  /// Last NON-collapsed selection range (UTF-16). Kept after a collapse: UIKit
  /// can collapse the selection on the touch-down that starts a handle grab,
  /// before the tap is recognized, and the 2026-12-10 report needs that range
  /// to tell "tap on the handle" apart from "tap on another word".
  private var lastLiveSelection = NSRange(location: 0, length: 0)
  /// CACurrentMediaTime() of the last collapsed selection change. A tap that
  /// arrives shortly after is the touch that collapsed it (a handle grab), not
  /// a tap on a word — see `isInLiveSelectionGrabZone`.
  private var lastSelectionCollapseTime: CFTimeInterval = 0
  /// Whether the selection is (or was, until the change being handled) live.
  /// Keeps the collapse diagnostic to one line per collapse instead of one per
  /// collapsed event (every tap moves the caret and collapses the range).
  private var hadLiveSelection = false
  let onTokenTap = EventDispatcher()
  let onLineGrid = EventDispatcher()
  /// Selection changed (SPEC-084): { start, end } — UTF-16 offsets into the
  /// base-text string. Emitted only for non-collapsed ranges; JS tracks the
  /// range but no longer auto-opens the popup (the edit menu is the tooltip).
  let onSelection = EventDispatcher()
  /// Native selection context-menu action (SPEC-033 tooltip revision):
  /// { action: "readAloud" | "lookUp", start, end }.
  let onSelectionAction = EventDispatcher()
  /// Localized labels for the native selection context-menu items, passed
  /// from JS so the menu respects the app's i18n.
  var selectionActionLabels: [String: String]? {
    didSet { if oldValue?.hashValue != selectionActionLabels?.hashValue { refreshEditMenu() } }
  }
  /// Bump this prop to collapse the native selection (popup dismiss) —
  /// SPEC-084 Task 1.3, web's clear() equivalent.
  var clearSelection: Int = 0 { didSet { if clearSelection != oldValue { collapseSelection() } } }
  /// Cheap key of the last emitted line grid (content length + width) — the
  /// grid depends only on those, so this dedupes re-layouts without paying
  /// for the in-memory replica layout.
  private var lastGridKey = ""

  var runs: [RubyTextParagraphRun] = [] { didSet { rebuild() } }
  var fontSize: Double = 16 { didSet { rebuild() } }
  var lineHeight: Double = 26 { didSet { rebuild() } }
  var readingSize: Double = 9 { didSet { rebuild() } }
  var isRtl = false { didSet { rebuild() } }
  var textAlign = "left" { didSet { rebuild() } }
  var fontFamily: String? { didSet { rebuild() } }
  /// BCP-47 language of the base text (e.g. "ja", "zh-Hans", "zh-Hant", "ko").
  /// Applied as the language attribute on both base and reading runs so the
  /// system font's CJK fallback picks the CORRECT script font and glyph
  /// variants per language (SPEC-087 — the system font has no CJK glyphs and
  /// falls back per language; pure-hanzi Chinese needs this tag to avoid the
  /// Japanese/wrong-variant forms).
  var language: String? { didSet { rebuild() } }
  /// Optional separate font for the READINGS only (furigana/kana). When nil,
  /// readings use `fontFamily`. Diagnostic: lets us compare Hiragino vs e.g.
  /// the system font for the reading to reduce per-script line growth.
  var rubyFontFamily: String? { didSet { rebuild() } }
  /** When true, paints the base runs with a translucent yellow background and
   *  the readings with a translucent cyan background so the JS side can see
   *  the vertical space each takes (base vs ruby) — SPEC-087 diagnostic. */
  var diagnosticMetrics = false { didSet { rebuild() } }

  /// Vertical nudge of every base run, which sets the visible furigana↔base
  /// gap. The Core Text ruby annotation is anchored to the base run's original
  /// metrics and does NOT follow `baselineOffset`, so this constant moves only
  /// the base: a positive value raises the base toward the reading (tightens
  /// the gap), 0 leaves the natural Core Text gap (the web-browser default),
  /// negative lowers the base further (widens it). Tuned to +2 (2026-08-23) —
  /// the readings were rendering ~2px too high above the base (pinyin/furigana
  /// gap too wide) on zh/yue/ru/ar; raising the base 2px closes the gap.
  /// Applied to every base run (whitespace, byeonggi, gloss included) so the
  /// whole line keeps one baseline.
  private let rubyBaseTextOffset: CGFloat = 2

  private var attributedString: NSAttributedString?
  /// Whether the current attributed string has been applied to a real
  /// (non-zero) text container. UITextView lays out lazily: setting
  /// attributedText while the container is still zero-sized can leave the
  /// text blank even after the frame is set, so we re-apply once bounds exist.
  private var hasLaidOutText = false

  /// Dev-build diagnostic channel for the selection / token-tap arbitration
  /// (SPEC-084). Debug-only: a device build is the only way to reproduce touch
  /// behavior, and these lines are how a "the selection disappeared" report is
  /// attributed to a tap, a clear-nonce, or a re-render without guessing.
  static func log(_ message: String) {
#if DEBUG
    print("[LP Mobile] [RubyTextParagraph] \(message)")
#endif
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    RubyTextParagraphView.lastDiagnosticsView = self
    print("[LP Mobile] [RubyTextParagraph] init textKit=\(textView.textLayoutManager != nil ? "2" : "1") textLayoutManager=\(String(describing: textView.textLayoutManager))")

    isOpaque = false
    clipsToBounds = false

    textView.isEditable = false
    // SPEC-084: selectable so long-press drag-selection works; readings are
    // CTRubyAnnotation attributes (not in the string), so selection text is
    // pure base text. The callout is suppressed by RubySelectionTextView.
    textView.isSelectable = true
    textView.isScrollEnabled = false
    textView.textContainerInset = .zero
    textView.textContainer.lineFragmentPadding = 0
    textView.backgroundColor = .clear
    textView.isOpaque = false
    textView.clipsToBounds = false
    textView.delegate = self
    textView.source = self
    addSubview(textView)

    // Allow the textView's own selection gestures to recognize alongside our
    // tap — a single tap still opens the token popup, while long-press/drag
    // drives native selection (SPEC-084 Task 1.4). The release that ENDS a
    // selection gesture is filtered in handleTap.
    tokenTap.addTarget(self, action: #selector(handleTap(_:)))
    tokenTap.delegate = self
    addGestureRecognizer(tokenTap)
  }

  /// Emit a native selection context-menu action (SPEC-033 tooltip revision):
  /// the selected action plus the current UTF-16 selection offsets.
  func emitSelectionAction(_ action: String) {
    let sel = textView.selectedRange
    guard sel.length > 0 else { return }
    onSelectionAction(["action": action, "start": sel.location, "end": sel.location + sel.length])
  }

  /// Rebuild the legacy UIMenuController items when the localized labels
  /// arrive (iOS < 16 path; 16+ uses the delegate editMenuForTextIn).
  private func refreshEditMenu() {
    guard let labels = selectionActionLabels else { return }
    var items = [
      UIMenuItem(title: labels["copy"] ?? "Copy", action: #selector(UIResponderStandardEditActions.copy(_:))),
      UIMenuItem(title: labels["readAloud"] ?? "Read Aloud", action: #selector(RubySelectionTextView.readAloud(_:))),
    ]
    if let title = labels["readFromHere"] {
      items.append(UIMenuItem(title: title, action: #selector(RubySelectionTextView.readFromHere(_:))))
    }
    items.append(UIMenuItem(title: labels["lookUp"] ?? "Look Up", action: #selector(RubySelectionTextView.lookUp(_:))))
    UIMenuController.shared.menuItems = items
  }

  /// Collapse the current selection so a dismissed popup cannot be
  /// re-triggered by a stray gesture on the still-highlighted text
  /// (web clear() parity — SPEC-084 Task 1.3).
  private func collapseSelection() {
    guard textView.selectedRange.length > 0 else { return }
    Self.log("collapseSelection (clearSelection nonce \(clearSelection)) — collapse requested by JS")
    textView.selectedRange = NSRange(location: NSMaxRange(textView.selectedRange), length: 0)
  }

  internal var diagnostics: [String: Any] {
    // BASE/READING VERTICAL METRICS — diagnose the furigana↔base gap. Core Text
    // anchors a CTRubyAnnotation to the base run's metrics; the visible gap
    // depends on these plus `.baselineOffset` (rubyBaseTextOffset). Read-only
    // (no textView.layoutManager access — ARCH-030 rule 1).
    let baseFont = makeFont(size: CGFloat(fontSize), weight: .regular)
    let readingFont = makeReadingFont()
    var diagnostics: [String: Any] = [
      "runs": runs.count,
      "chars": attributedString?.length ?? -1,
      "bounds": String(describing: bounds),
      "tvFrame": String(describing: textView.frame),
      "tvTextLen": textView.attributedText?.length ?? -1,
      "tvText": String(textView.text.prefix(40)),
      "runTexts": runs.prefix(8).map(\.text),
      "textKit": textView.textLayoutManager != nil ? "2" : "1",
      "readingSize": readingSize,
      "fontFamily": fontFamily ?? "nil",
      "lineHeight": lineHeight,
      "rubyBaseTextOffset": Double(rubyBaseTextOffset),
      "baseAscender": Double(baseFont.ascender),
      "baseDescender": Double(baseFont.descender),
      "baseCapHeight": Double(baseFont.capHeight),
      "readingAscender": Double(readingFont.ascender),
      "readingDescender": Double(readingFont.descender),
      "readingBody": Double(readingFont.ascender + readingFont.descender),
    ]
    // First-line geometry of the live engine's TextKit 2 replica (same string,
    // same pin, same width): the fragment box vs the base baseline vs the
    // reading's estimated top. `readingFitsInBox` = reading top not above the
    // fragment top (no collision with the line above).
    let tk2 = makeLineGrid()
    if var first = tk2.first {
      let fragTop = first["y"] ?? 0
      let baseBaseline = (first["ascender"] ?? 0) + fragTop
      let readingTop = baseBaseline - readingFont.ascender
      first["readingTop"] = Double(readingTop)
      first["readingFitsInBox"] = (readingTop >= fragTop) ? 1.0 : 0.0
      first["fragmentHeight"] = first["height"] ?? 0
      diagnostics["line0"] = first
    }
    return diagnostics
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let frameChanged = textView.frame.size != bounds.size
    textView.frame = bounds
    if let attributedString, (!hasLaidOutText || frameChanged), bounds.width > 0, bounds.height > 0 {
      textView.attributedText = attributedString
      hasLaidOutText = true
    }
    print("[LP Mobile] [RubyTextParagraph] layout bounds=\(bounds) tvFrame=\(textView.frame) textLen=\(textView.attributedText?.length ?? -1)")
    // ⚠️ DO NOT re-add layoutManager access here (e.g. a debug-only
    // logLineFragments dump): forcing `textView.layoutManager` glyph layout
    // after layout breaks CTRubyAnnotation painting on iPadOS 26.6 (readings
    // silently never draw in Debug builds; Release was unaffected only
    // because the code was #if DEBUG). See build ledger — 2026-08-16.
    emitLineGridIfChanged()
  }

  /// True when the non-collapsed selection currently on screen was created by
  /// the touch that is ending right now — i.e. this release is the tail of a
  /// SELECTION gesture, not a token tap.
  ///
  /// Both conditions are load-bearing:
  ///   - `selectedRange.length > 0` — still-selected text. A tap that merely
  ///     dismisses an old selection collapses it, so that tap is unaffected.
  ///   - `lastSelectionChangeTime >= tokenTap.touchDownTime` — the selection
  ///     appeared during THIS touch. A later, independent tap starts after
  ///     the stamp, supersedes the selection, and opens its token as before.
  private var selectionEstablishedDuringCurrentTouch: Bool {
    guard textView.selectedRange.length > 0 else { return false }
    return lastSelectionChangeTime >= tokenTap.touchDownTime
  }

  /// True when a tap at `offset` belongs to the LIVE selection (its text or one
  /// of its two handle grab points) rather than to a word.
  ///
  /// The native selection handles sit ON the selection's boundaries: grabbing
  /// the RIGHT handle is a touch at the insertion point `NSMaxRange(selection)`,
  /// so the character under the finger resolves to the FIRST UNSELECTED one
  /// (e.g. with 觀測紀錄 selected, the handle is grabbed on the 來 of 以來 —
  /// the token that starts exactly at the selection end). Grabbing the LEFT
  /// handle resolves to the character just before `selection.location`.
  ///
  /// The 2026-09-11 guard only drops the release that *created* a selection. A
  /// later touch that grabs a handle (or lands just beside the knob) is a
  /// stationary / sub-slop release — movement alone still makes it a valid tap —
  /// so it opened a token popup for that neighbouring character, and the
  /// popup's `clearSelection` collapsed the selection mid-drag. That is the
  /// 2026-12-10 report: "dragging the right handle sometimes makes the
  /// selection go away instead of extending it" (confirmed from device logs:
  /// `SELECTION-TRACK 39-43` → `POPUP-TRIGGER=tap word="以來" lastSelection=39-43`).
  ///
  /// A tap on any OTHER word is deliberately unaffected: it still opens that
  /// token's popup and clears the selection (SPEC-084 Test Plan).
  private func isInLiveSelectionGrabZone(offset: Int) -> Bool {
    let sel = textView.selectedRange
    if sel.length > 0 {
      return offset >= sel.location - 1 && offset <= NSMaxRange(sel)
    }
    // UIKit may collapse the selection on the grab touch-down, before the tap
    // is recognized: a tap that resolves into the range we JUST lost is still
    // that grab. The window is short so an old, dismissed selection can never
    // make a word un-tappable.
    guard lastLiveSelection.length > 0,
          CACurrentMediaTime() - lastSelectionCollapseTime < 2.0 else { return false }
    return offset >= lastLiveSelection.location && offset <= NSMaxRange(lastLiveSelection)
  }

  @objc
  private func handleTap(_ gesture: UITapGestureRecognizer) {
    // A release that ended a SELECTION gesture must not also open a token
    // popup (2026-09-11 report: long-pressing ONE character showed the
    // dictionary popup on top of the native Copy / Read Aloud / Look Up
    // menu, while a multi-character selection — which needs a drag — showed
    // the menu correctly). iOS judges a tap by movement alone, so a
    // stationary hold, exactly what selecting a single character is,
    // satisfies both the textView's selection long-press and this recognizer;
    // the popup then covered the menu. Multi-character selections escaped it
    // only because dragging a handle exceeds `allowableMovement` and fails
    // the tap. Confirmed from device logs: SELECTION-TRACK len=1 followed
    // 721 ms later by POPUP-TRIGGER=tap with no SELECTION-ACTION.
    if selectionEstablishedDuringCurrentTouch {
      let sel = textView.selectedRange
      Self.log("token tap ignored — release ended a selection gesture (selection \(sel.location)..<\(NSMaxRange(sel))); native menu stays up")
      return
    }
    let point = gesture.location(in: textView)
    guard let offset = characterOffset(at: point) else { return }
    // A tap on the selection itself or on/near one of its handles is a
    // selection interaction, not a word lookup: opening a popup here collapses
    // the selection the user is still adjusting (2026-12-10 report).
    if isInLiveSelectionGrabZone(offset: offset) {
      let sel = textView.selectedRange
      Self.log("token tap ignored — offset \(offset) is inside/next to the live selection \(sel.location)..<\(NSMaxRange(sel)) (last live \(lastLiveSelection.location)..<\(NSMaxRange(lastLiveSelection))); selection stays")
      return
    }
    // A tap in the empty space past the last glyph resolves to the text end
    // (offset == total). Don't open a token popup from an empty-space tap —
    // the surrounding RN Pressable seeks the line instead. Taps ON a glyph
    // (including the last one) disambiguate to an offset < total, so those
    // still open their popup. (characterOffset returns total only for taps
    // at/past the end caret; see the geometry commentary above.)
    let total = runs.reduce(0) { $0 + ($1.text as NSString).length }
    guard offset < total else {
      Self.log("empty-space tap x=\(Int(point.x)) y=\(Int(point.y)) offset=\(offset) total=\(total) — ignoring (no token popup)")
      return
    }
    guard let run = run(atUtf16Offset: offset), run.tappable else { return }
    Self.log("tap x=\(Int(point.x)) y=\(Int(point.y)) offset=\(offset) token=\(run.tokenId) text=\"\(run.text)\"")
    onTokenTap(["tokenId": run.tokenId])
  }

  /// UTF-16 offset of the CHARACTER under `point`.
  ///
  /// `closestPosition(to:)` returns the closest character BOUNDARY (insertion
  /// point), not the character under the finger: a tap on the right half of a
  /// glyph resolved to the boundary AFTER it, so tapping the last character of
  /// a token opened the NEXT token's popup (e.g. 人 ending a wrapped reader
  /// line opened 也, the next line's first token — 2026-09-04 report).
  /// `characterRange(at:)` can't decide this either (its UITextView
  /// implementation is itself boundary-derived and imprecise at glyph edges),
  /// so the boundary is disambiguated from caret GEOMETRY, mirroring
  /// `characterOffsetAt` on Android:
  ///   1. The boundary caret on a DIFFERENT line than the tap (the next
  ///      line's start — tapping a wrapped line's last glyph or its trailing
  ///      empty space) resolves to the character BEFORE the boundary.
  ///   2. Same line: a tap left of the boundary caret (right of it on RTL
  ///      lines) belongs to the character before the boundary.
  /// Only `caretRect(for:)`/`baseWritingDirection` are used — UITextInput
  /// geometry queries the selection engine already drives; no
  /// `textView.layoutManager` access (ARCH-030 hard rule 1).
  private func characterOffset(at point: CGPoint) -> Int? {
    guard let position = textView.closestPosition(to: point) else { return nil }
    let boundary = textView.offset(from: textView.beginningOfDocument, to: position)
    guard boundary > 0,
          let previous = textView.position(from: position, offset: -1) else { return boundary }
    let caret = textView.caretRect(for: position)
    let previousCaret = textView.caretRect(for: previous)
    // A null/zero-height rect means that position isn't laid out yet — keep
    // the boundary answer rather than guessing from garbage geometry.
    // (Width is not checked: insertion-point carets can be hairline.)
    if caret.isNull || caret.height <= 0 || previousCaret.isNull || previousCaret.height <= 0 {
      return boundary
    }
    let previousOffset = textView.offset(from: textView.beginningOfDocument, to: previous)

    // Correction 1: the boundary sits on another line than the tap.
    let inBoundaryLine = point.y >= caret.minY && point.y <= caret.maxY
    let inPreviousLine = point.y >= previousCaret.minY && point.y <= previousCaret.maxY
    if !inBoundaryLine && inPreviousLine {
      return previousOffset
    }

    // Correction 2: same line — pick the side of the boundary caret.
    let rtl = textView.baseWritingDirection(for: position, in: .forward) == .rightToLeft
    let onPreviousSide = rtl ? point.x > caret.midX : point.x < caret.midX
    return onPreviousSide ? previousOffset : boundary
  }

  private func run(atUtf16Offset offset: Int) -> RubyTextParagraphRun? {
    let total = runs.reduce(0) { $0 + ($1.text as NSString).length }
    guard total > 0 else { return nil }
    let clamped = min(max(offset, 0), total - 1)
    var cursor = 0
    for run in runs {
      cursor += (run.text as NSString).length
      if clamped < cursor {
        return run
      }
    }
    return runs.last
  }

  private func rebuild() {
    // Diagnostic: re-assigning `attributedText` resets `selectedRange`, so a
    // props-driven rebuild during a selection is another way the selection
    // disappears. If a future report shows this line, the fix is to preserve
    // (or skip) the text re-application, not the tap arbitration.
    if textView.selectedRange.length > 0 {
      Self.log("rebuild with a live selection \(textView.selectedRange.location)..<\(NSMaxRange(textView.selectedRange)) — re-applying the attributed text collapses it")
    }
    attributedString = makeAttributedString()
    hasLaidOutText = false
    if bounds.width > 0, bounds.height > 0 {
      textView.attributedText = attributedString
      hasLaidOutText = true
    }
    // Reading-length stats: max kana count per single annotation + count of
    // annotated runs — the suspected driver of TextKit 2's per-language line
    // growth (word-level ja annotations vs per-char pinyin). If per-char
    // annotations don't equalize the pitch, these numbers identify the cause.
    let readLens = runs.compactMap { $0.reading.map { ($0 as NSString).length } }
    let maxReadLen = readLens.max() ?? 0
    let nReads = readLens.count
    print("[LP Mobile] [RubyTextParagraph] rebuild runs=\(runs.count) chars=\(attributedString?.length ?? -1) readingSlotLineHeight=\(lineHeight) readingSize=\(readingSize) fontFamily=\(fontFamily ?? "nil") readingFont=\(makeReadingFont().fontName) maxReadLen=\(maxReadLen) nReads=\(nReads)")
    emitLineGridIfChanged()
  }

  /// Line grid of the base text as the live UITextView (TextKit 2) lays it out
  /// WITH its ruby annotations: per line `y`/`height` (fragment rect) and
  /// `ascender` (base baseline offset from the line top, ruby band included).
  /// Measured on a throwaway in-memory TextKit 2 replica — same attributed
  /// string, same pinned paragraph style, same container width. Uses the SAME
  /// engine as the live view (never touches the live textView's layout
  /// manager; see layoutSubviews note).
  private func makeLineGrid() -> [[String: Double]] {
    guard let attributedString, bounds.width > 0, bounds.height > 0 else { return [] }
    return gridFor(attributedString: attributedString)
  }

  private func gridFor(attributedString: NSAttributedString) -> [[String: Double]] {
    let contentStorage = NSTextContentStorage()
    contentStorage.attributedString = attributedString
    let layoutManager = NSTextLayoutManager()
    contentStorage.addTextLayoutManager(layoutManager)
    let container = NSTextContainer(size: CGSize(width: bounds.width, height: .greatestFiniteMagnitude))
    container.lineFragmentPadding = 0
    layoutManager.textContainer = container
    let range = contentStorage.documentRange
    layoutManager.ensureLayout(for: range)
    var grid: [[String: Double]] = []
    // Enumerate per TEXT LINE (fragment.textLineFragments), not per layout
    // fragment: a layout fragment is a whole paragraph, so a multi-line
    // paragraph previously collapsed into ONE grid entry (h = the whole
    // paragraph) and the reader's per-line translation baseline alignment
    // only saw a single "line". Each text line fragment is one visual line.
    layoutManager.enumerateTextLayoutFragments(from: range.location, options: [.ensuresLayout]) { fragment in
      // Enumerate per TEXT LINE (fragment.textLineFragments), not per layout
      // fragment: a layout fragment is a whole paragraph, so a multi-line
      // paragraph previously collapsed into ONE grid entry. Per line:
      //   y      = fragment origin + typographicBounds.origin.y (stacks lines)
      //   height = typographicBounds.size.height (≈ the line pitch)
      //   ascender = glyphOrigin.y — the base baseline offset from the line's
      //              own top (line-fragment coordinate system), which is what
      //              the reader's translation column baseline-aligns to.
      let fragOriginY = fragment.layoutFragmentFrame.origin.y
      for line in fragment.textLineFragments {
        let tb = line.typographicBounds
        grid.append([
          "y": Double(fragOriginY + tb.origin.y),
          "height": Double(tb.size.height),
          "ascender": Double(line.glyphOrigin.y),
        ])
      }
      return true
    }
    return grid
  }

  private func emitLineGridIfChanged() {
    guard let attributedString, bounds.width > 0, bounds.height > 0 else { return }
    let key = "\(attributedString.length):\(Int(bounds.width)):\(Int(lineHeight)):\(Int(readingSize)):\(Int(fontSize)):\(isRtl ? 1 : 0):\(fontFamily ?? "")"
    guard key != lastGridKey else { return }
    lastGridKey = key
    let grid = makeLineGrid()
    guard !grid.isEmpty else { return }
    let sig = grid
      .map { "\(Int($0["y"] ?? 0)):\(Int($0["height"] ?? 0)):\(Int($0["ascender"] ?? 0))" }
      .joined(separator: "|")
    print("[LP Mobile] [RubyTextParagraph] line-grid-tk2 lines=\(grid.count) sig=\(sig)")
    diagnoseRubyFit(grid: grid)
    onLineGrid(["lines": grid])
  }

  /// Dev/audit print: the engine's ruby line metrics vs the same string with
  /// the ruby annotations stripped (identical base runs, identical pin), for
  /// the FIRST line. Reports:
  ///   - Hdelta: how much the reading grows the line box (pitch vs plain).
  ///   - Bdelta: how much the reading pushes the base baseline down.
  ///   - readingTop/readingBottom vs baseGlyphTop/overlap: where the reading
  ///     sits relative to the base glyphs (overlap > 0 = reading descends into
  ///     them). Ground truth for the ARCH-030 line-box audit.
  private func diagnoseRubyFit(grid: [[String: Double]]) {
    guard let attributedString, let first = grid.first else { return }
    let fragTop = first["y"] ?? 0
    let fragHeight = first["height"] ?? 0
    let baseBaseline = (first["ascender"] ?? 0) + fragTop
    let baseFont = makeFont(size: CGFloat(fontSize), weight: .regular)
    let readingFont = makeReadingFont()
    let baseGlyphTop = baseBaseline - Double(baseFont.ascender)
    let readingTop = baseBaseline - Double(readingFont.ascender)
    let readingBottom = baseBaseline + Double(readingFont.descender)
    let overlap = readingBottom - baseGlyphTop

    let stripped = NSMutableAttributedString(attributedString: attributedString)
    stripped.removeAttribute(
      NSAttributedString.Key(kCTRubyAnnotationAttributeName as String),
      range: NSRange(location: 0, length: stripped.length)
    )
    let plainGrid = gridFor(attributedString: stripped)
    var augmentInfo = "noPlain"
    if let plain0 = plainGrid.first {
      let plainHeight = plain0["height"] ?? 0
      let plainBaseline = (plain0["ascender"] ?? 0) + (plain0["y"] ?? 0)
      augmentInfo = String(
        format: "plainH=%.1f rubyH=%.1f Hdelta=%.1f plainBaseline=%.1f Bdelta=%.1f",
        plainHeight, fragHeight, fragHeight - plainHeight, plainBaseline, baseBaseline - plainBaseline
      )
    }
    print(
      String(
        format: "[LP Mobile] [RubyTextParagraph] ruby-fit line0 fragTop=%.1f fragH=%.1f baseBaseline=%.1f baseGlyphTop=%.1f readingTop=%.1f readingBottom=%.1f readingAsc=%.1f overlap=%.1f %@",
        fragTop, fragHeight, baseBaseline, baseGlyphTop, readingTop, readingBottom,
        Double(readingFont.ascender), overlap, augmentInfo
      )
    )
  }

  private func makeAttributedString() -> NSAttributedString? {
    guard !runs.isEmpty else { return nil }

    let paragraph = NSMutableParagraphStyle()
    // Every line gets the same box: base line height + reserved reading slot.
    // Ruby lines and plain lines therefore stay uniform, mirroring the
    // per-token views' reserveReadingSlot behavior.
    paragraph.minimumLineHeight = CGFloat(lineHeight)
    paragraph.maximumLineHeight = CGFloat(lineHeight)
    paragraph.lineBreakMode = .byWordWrapping
    paragraph.alignment = textAlign == "center" ? .center : textAlign == "right" ? .right : .left
    if isRtl {
      paragraph.baseWritingDirection = .rightToLeft
    }

    let result = NSMutableAttributedString()
    for (runIndex, run) in runs.enumerated() {
      let runFontSize = run.fontSize ?? fontSize
      let baseFont = makeFont(size: CGFloat(runFontSize), weight: run.bold ? .bold : .regular)
      var attributes: [NSAttributedString.Key: Any] = [
        .font: baseFont,
        .foregroundColor: run.color.withAlphaComponent(CGFloat(run.opacity)),
        .paragraphStyle: paragraph,
        // Nudge the base text down so the reading sits ~RUBY_READING_GAP
        // above it (Core Text's annotation gap is ~4–5px — see
        // rubyBaseTextOffset). Uniform across runs, so every line's baseline
        // stays aligned.
        .baselineOffset: rubyBaseTextOffset,
      ]
      if diagnosticMetrics {
        // Yellow box over the base glyphs — its height is the base's space.
        attributes[.backgroundColor] = UIColor.systemYellow.withAlphaComponent(0.25)
      }
      if let language, !language.isEmpty {
        // Tag the language so Core Text's CJK font fallback picks the right
        // script font + glyph variants (SPEC-087 — system-font CJK).
        attributes[NSAttributedString.Key(kCTLanguageAttributeName as String)] = language
      }
      if run.underline {
        attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
      }
      if run.italic {
        applyRubyItalic(baseFont, to: &attributes)
      }
      if let background = run.background {
        attributes[.backgroundColor] = background.withAlphaComponent(CGFloat(run.backgroundAlpha))
      }

      let range = NSRange(location: result.length, length: (run.text as NSString).length)
      result.append(NSAttributedString(string: run.text, attributes: attributes))

      if let reading = run.reading, !reading.isEmpty {
        let readingFont = makeReadingFont()
        var readingAttributes: [String: Any] = [
          kCTFontAttributeName as String: readingFont,
          kCTForegroundColorAttributeName as String: run.readingColor.withAlphaComponent(CGFloat(run.opacity)),
        ]
        if let language, !language.isEmpty {
          readingAttributes[kCTLanguageAttributeName as String] = language
        }
        if diagnosticMetrics {
          // Cyan box over the reading glyphs — its height is the ruby's space.
          readingAttributes[kCTBackgroundColorAttributeName as String] =
            UIColor.systemCyan.withAlphaComponent(0.35)
        }
#if DEBUG
        let syllables = reading.split(separator: " ").count
        print("[LP Mobile] [RubyTextParagraph] attach-ruby run=\(runIndex) range=\(range.location)..<\(range.location + range.length) baseChars=\(range.length) syllables=\(syllables) reading=\"\(reading)\"")
#endif
        let annotation = CTRubyAnnotationCreateWithAttributes(
          .center,
          .auto,
          .before,
          reading as CFString,
          readingAttributes as CFDictionary
        )
        result.addAttribute(
          NSAttributedString.Key(kCTRubyAnnotationAttributeName as String),
          value: annotation,
          range: range
        )
      }
    }
    return result
  }

  private func makeFont(size: CGFloat, weight: UIFont.Weight) -> UIFont {
    if let family = fontFamily, !family.isEmpty {
      // "__system__" sentinel (SPEC-087 font picker): force the system font so
      // the tokenizer test can compare the script font vs the system font's
      // line metrics.
      if family == "__system__" {
        return UIFont.systemFont(ofSize: size, weight: weight)
      }
      if weight == .bold, let boldFont = UIFont(name: "\(family)-Bold", size: size) {
        return boldFont
      }
      if let font = UIFont(name: family, size: size) {
        return font
      }
    }
    return UIFont.systemFont(ofSize: size, weight: weight)
  }

  /** Readings follow the base font family (serif/sans-serif setting), falling
   *  back to the system font when no family is set. Missing glyphs (e.g. kana
   *  in Georgia) cascade through Core Text's font fallback. */
  private func makeReadingFont() -> UIFont {
    if let family = rubyFontFamily ?? fontFamily, !family.isEmpty {
      if family == "__system__" {
        return UIFont.systemFont(ofSize: CGFloat(readingSize), weight: .regular)
      }
      if let font = UIFont(name: family, size: CGFloat(readingSize)) {
        return font
      }
    }
    return UIFont.systemFont(ofSize: CGFloat(readingSize), weight: .regular)
  }
}

// ── Selection + gesture arbitration (SPEC-084 Task 1) ──────────────────────

extension RubyTextParagraphView: UITextViewDelegate {
  /// Report non-collapsed selections as { start, end } (UTF-16, base text).
  /// Fires continuously while selection handles are dragged; JS tracks the
  /// range (and dismisses a token popup) but no longer auto-opens the
  /// dictionary popup — the native edit menu is the tooltip.
  func textViewDidChangeSelection(_ textView: UITextView) {
    let sel = textView.selectedRange
    guard sel.length > 0 else {
      // Diagnostic: a collapse is exactly how a selection is lost. Log what it
      // collapsed from and how long it had been stable so the next "the
      // selection went away" report is attributable (tap elsewhere, a
      // clearSelection nonce, or a native gesture) without guessing. Only the
      // live→collapsed transition is logged: every later tap keeps the range
      // collapsed and must not repeat the line.
      if hadLiveSelection {
        hadLiveSelection = false
        lastSelectionCollapseTime = CACurrentMediaTime()
        Self.log("selection collapsed from \(lastLiveSelection.location)..<\(NSMaxRange(lastLiveSelection)) after \(Int((lastSelectionCollapseTime - lastSelectionChangeTime) * 1000))ms")
      }
      return
    }
    // Stamp only NON-collapsed changes: this is what marks the current touch
    // as a selection gesture so its release is not also read as a token tap
    // (see selectionEstablishedDuringCurrentTouch).
    lastSelectionChangeTime = CACurrentMediaTime()
    lastLiveSelection = sel
    hadLiveSelection = true
    onSelection(["start": sel.location, "end": sel.location + sel.length])
  }

  /// iOS 16+: build the selection context menu with exactly Copy / Read
  /// Aloud / Look Up. Copy is the system action (system-localized label);
  /// Read Aloud / Look Up use the JS-provided labels and emit events.
  @available(iOS 16.0, *)
  func textView(
    _ textView: UITextView,
    editMenuForTextIn range: NSRange,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    let labels = selectionActionLabels ?? [:]
    let copy = UIAction(
      title: labels["copy"] ?? "Copy",
      image: UIImage(systemName: "doc.on.doc")
    ) { [weak self] _ in
      self?.textView.copy(nil)
    }
    let read = UIAction(
      title: labels["readAloud"] ?? "Read Aloud",
      image: UIImage(systemName: "speaker.wave.2")
    ) { [weak self] _ in
      self?.emitSelectionAction("readAloud")
    }
    let lookUp = UIAction(
      title: labels["lookUp"] ?? "Look Up",
      image: UIImage(systemName: "book")
    ) { [weak self] _ in
      self?.emitSelectionAction("lookUp")
    }
    var actions: [UIMenuElement] = [copy, read]
    if let title = labels["readFromHere"] {
      actions.append(UIAction(title: title, image: UIImage(systemName: "play.fill")) { [weak self] _ in
        self?.emitSelectionAction("readFromHere")
      })
    }
    actions.append(lookUp)
    return UIMenu(children: actions)
  }
}

extension RubyTextParagraphView: UIGestureRecognizerDelegate {
  /// Let the textView's own selection gestures recognize alongside our tap
  /// recognizer: single taps still map to the tapped token, while
  /// long-press / drag drives native selection.
  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }
}
