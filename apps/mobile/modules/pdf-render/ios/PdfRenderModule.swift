import ExpoModulesCore
import PDFKit
import NaturalLanguage
import UIKit

/**
 * Native PDF page renderer, iOS half of apps/mobile/modules/pdf-render
 * (ADR-0061). PDFKit supplies the document, the bookmark outline and the page
 * draws; there is no pdf.js and no WebView anywhere in this path.
 *
 * Every raster is written to the temporary directory and returned as a file
 * URI: a page image is 1-3 MB, and passing that through the JS bridge as base64
 * is exactly the cost this module exists to avoid.
 */
public final class PdfRenderModule: Module {
  /// Open documents keyed by their resolved file URI. PDFKit documents are not
  /// thread-safe, so every access goes through this lock.
  private let lock = NSLock()
  private var docs: [String: PDFDocument] = [:]
  /// Rendered pages keyed by uri + page + render options, so re-scrolling a
  /// thumbnails rail does not redraw pages.
  private var rendered: [String: [String: Any]] = [:]

  public func definition() -> ModuleDefinition {
    Name("PdfRender")

    /// Page count, metadata title and the bookmark outline (0-based pages).
    AsyncFunction("open") { (uri: String) throws -> [String: Any] in
      let started = Date()
      let doc = try self.document(for: uri)
      if doc.isLocked {
        throw Exception(name: "ERR_PDF_LOCKED", description: "Encrypted PDFs are not supported")
      }
      let outline = self.outlineTree(doc.outlineRoot, doc: doc)
      self.log("[pdf-render] open pages=\(doc.pageCount) outline=\(outline.count) "
        + "ms=\(Int(Date().timeIntervalSince(started) * 1000))")
      return [
        "pageCount": doc.pageCount,
        "title": doc.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String ?? NSNull(),
        "author": doc.documentAttributes?[PDFDocumentAttribute.authorAttribute] as? String ?? NSNull(),
        "outline": outline,
      ]
    }

    /// Embedded text only. Coordinates are normalized to the rendered image (top left).
    AsyncFunction("wordAtPoint") { (uri: String, page: Int, x: Double, y: Double) throws -> [String: Any]? in
      // Single-word lookup uses the same verified PDFKit geometry on phones and tablets.
      // Only the separate multiword range-selection interface remains iPad-only.
      guard (0...1).contains(x), (0...1).contains(y) else { return nil }
      let doc = try self.document(for: uri)
      guard page >= 0, page < doc.pageCount, let pdfPage = doc.page(at: page) else { return nil }
      return Self.embeddedWord(on: pdfPage, at: CGPoint(x: x, y: y))
    }

    Constant("supportsTextRange") { UIDevice.current.userInterfaceIdiom == .pad }

    AsyncFunction("rangeAtPoints") { (uri: String, page: Int, x1: Double, y1: Double, x2: Double, y2: Double) throws -> [String: Any]? in
      guard [x1, y1, x2, y2].allSatisfy({ (0...1).contains($0) }),
            UIDevice.current.userInterfaceIdiom == .pad else { return nil }
      let doc = try self.document(for: uri)
      guard page >= 0, page < doc.pageCount, let pdfPage = doc.page(at: page) else { return nil }
      return Self.embeddedRange(on: pdfPage, from: CGPoint(x: x1, y: y1), to: CGPoint(x: x2, y: y2))
    }

    /// Read-only embedded text and verified range geometry in raster coordinates.
    AsyncFunction("markablePageText") { (uri: String, page: Int) throws -> String? in
      let document = try self.document(for: uri)
      guard page >= 0, page < document.pageCount else { return nil }
      return document.page(at: page)?.string
    }

    AsyncFunction("textSpanBounds") { (uri: String, page: Int, spans: [[String: Int]]) throws -> [[String: Double]] in
      let document = try self.document(for: uri)
      guard page >= 0, page < document.pageCount, let pdfPage = document.page(at: page),
            let text = pdfPage.string as NSString? else { return [] }
      let frame = Self.drawingBounds(for: pdfPage)
      guard !frame.isEmpty else { return [] }
      let transform = pdfPage.transform(for: .mediaBox)
      return spans.flatMap { span -> [[String: Double]] in
        guard let start = span["start"], let end = span["end"],
              start >= 0, end > start, end <= text.length else { return [] }
        let range = NSRange(location: start, length: end - start)
        guard let selection = pdfPage.selection(for: range),
              selection.string == text.substring(with: range) else { return [] }
        return selection.selectionsByLine().compactMap { line in
          let rect = line.bounds(for: pdfPage).applying(transform).standardized.intersection(frame)
          guard !rect.isEmpty else { return nil }
          return ["x": (rect.minX - frame.minX) / frame.width,
                  "y": (frame.maxY - rect.maxY) / frame.height,
                  "width": rect.width / frame.width, "height": rect.height / frame.height]
        }
      }
    }

    /// Render one page (0-based) to a JPEG/PNG file in the temporary directory.
    AsyncFunction("render") { (uri: String, page: Int, options: [String: Any]?) throws -> [String: Any] in
      let started = Date()
      let doc = try self.document(for: uri)
      guard page >= 0 && page < doc.pageCount, let pdfPage = doc.page(at: page) else {
        throw Exception(name: "ERR_PDF_PAGE", description: "Page \(page) is outside 0..\(doc.pageCount - 1)")
      }

      let scale = (options?["scale"] as? Double) ?? 1.0
      let maxDimension = (options?["maxDimension"] as? Double) ?? 0
      let format = ((options?["format"] as? String) ?? "jpeg").lowercased()
      let quality = (options?["quality"] as? Double) ?? 80

      let key = "\(uri)|\(page)|\(scale)|\(maxDimension)|\(format)|\(quality)"
      self.lock.lock()
      let cached = self.rendered[key]
      self.lock.unlock()
      if let cached {
        return cached
      }

      let bounds = Self.drawingBounds(for: pdfPage)
      let longest = max(bounds.width, bounds.height)
      guard longest > 0 else {
        throw Exception(name: "ERR_PDF_PAGE", description: "Page \(page) has an empty media box")
      }
      // maxDimension wins over scale: it is the OCR payload control, so the
      // caller asks for "long edge ≤ 1600" instead of guessing a scale per page size.
      let targetLongest = maxDimension > 0 ? CGFloat(maxDimension) : longest * CGFloat(scale)
      let effective = targetLongest / longest
      let size = CGSize(
        width: max(1, (bounds.width * effective).rounded()),
        height: max(1, (bounds.height * effective).rounded())
      )

      // Render at 1x so the output pixel size equals the size computed above.
      // UIGraphicsImageRenderer otherwise multiplies by the screen scale (2x on
      // iPad, 3x on iPhone), which silently made `maxDimension: 1600` produce a
      // 3200- or 4800-pixel image — 4-9x the /vision payload budget.
      let renderFormat = UIGraphicsImageRendererFormat.default()
      renderFormat.scale = 1
      renderFormat.opaque = true
      let renderer = UIGraphicsImageRenderer(size: size, format: renderFormat)
      let image = renderer.image { ctx in
        // White paper, like every PDF viewer; JPEG has no alpha channel.
        UIColor.white.setFill()
        ctx.fill(CGRect(origin: .zero, size: size))
        ctx.cgContext.saveGState()
        ctx.cgContext.translateBy(x: 0, y: size.height)
        ctx.cgContext.scaleBy(x: effective, y: -effective)
        ctx.cgContext.translateBy(x: -bounds.origin.x, y: -bounds.origin.y)
        pdfPage.draw(with: .mediaBox, to: ctx.cgContext)
        ctx.cgContext.restoreGState()
      }

      let isPng = format == "png"
      guard let data = isPng
        ? image.pngData()
        : image.jpegData(compressionQuality: CGFloat(min(max(quality, 1), 100)) / 100.0)
      else {
        throw Exception(name: "ERR_PDF_ENCODE", description: "Could not encode page \(page)")
      }

      let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pdf-render", isDirectory: true)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let file = dir.appendingPathComponent("\(UUID().uuidString).\(isPng ? "png" : "jpg")")
      try data.write(to: file, options: .atomic)

      let result: [String: Any] = [
        "uri": file.absoluteString,
        "width": Int(image.size.width * image.scale),
        "height": Int(image.size.height * image.scale),
      ]
      self.lock.lock()
      self.rendered[key] = result
      self.lock.unlock()
      self.log("[pdf-render] render page=\(page) \(result["width"] ?? 0)x\(result["height"] ?? 0) "
        + "bytes=\(data.count) ms=\(Int(Date().timeIntervalSince(started) * 1000))")
      return result
    }

    /// Release the document and delete everything rendered for it.
    AsyncFunction("close") { (uri: String) in
      self.lock.lock()
      self.docs.removeValue(forKey: uri)
      let prefix = "\(uri)|"
      let dead = self.rendered.keys.filter { $0.hasPrefix(prefix) }
      var uris: [String] = []
      for key in dead {
        if let file = self.rendered[key]?["uri"] as? String { uris.append(file) }
        self.rendered.removeValue(forKey: key)
      }
      self.lock.unlock()
      for file in uris {
        if let url = URL(string: file) { try? FileManager.default.removeItem(at: url) }
      }
    }
  }

  // MARK: - Helpers

  /// PDFPage.draw applies the media-box transform itself; fit the resulting raster.
  private static func drawingBounds(for page: PDFPage) -> CGRect {
    page.bounds(for: .mediaBox).applying(page.transform(for: .mediaBox)).standardized
  }

  private static func embeddedWord(on page: PDFPage, at point: CGPoint) -> [String: Any]? {
    let bounds = drawingBounds(for: page)
    guard !bounds.isEmpty, let pageText = page.string, !pageText.isEmpty else { return nil }
    let transform = page.transform(for: .mediaBox)
    let drawingPoint = CGPoint(x: bounds.minX + point.x * bounds.width,
                               y: bounds.maxY - point.y * bounds.height)
    let pagePoint = drawingPoint.applying(transform.inverted())
    let direct = page.selectionForWord(at: pagePoint)
    let selection: PDFSelection
    // PDFKit can split words at misencoded radicals. Expand only a
    // verified hit that includes one of those radicals.
    let folded = normalizedKangxiText(pageText)
    if folded != pageText,
       let repaired = embeddedWordFallback(on: page, at: pagePoint, text: pageText, tokenText: folded),
       let raw = repaired.string, normalizedKangxiText(raw) != raw {
      selection = repaired
    } else if let direct, direct.bounds(for: page).contains(pagePoint) {
      selection = direct
    } else if let fallback = embeddedWordFallback(on: page, at: pagePoint, text: pageText) {
      selection = fallback
    } else {
      return nil
    }
    guard let selected = selection.string else { return nil }
    let word = selected.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
    let rect = selection.bounds(for: page).applying(transform).standardized.intersection(bounds)
    // PDFKit may select a whole image attachment (U+FFFC) as a "word".
    // Reject non-lexical text and oversized boxes before crossing the bridge.
    guard !word.isEmpty, word.utf16.count <= 128,
          !word.contains("\u{FFFC}"), !word.contains("\u{FFFD}"),
          word.rangeOfCharacter(from: .newlines) == nil,
          normalizedKangxiText(word).rangeOfCharacter(from: .alphanumerics) != nil,
          !rect.isEmpty, rect.contains(drawingPoint),
          (rect.width / bounds.width) * (rect.height / bounds.height) < 0.15 else { return nil }
    // Use the same PDFKit selection for the text range and the bounds.
    // A second hit test (characterIndex(at:)) can return a neighboring
    // character, including punctuation belonging to the preceding sentence.
    var offset = -1
    let source = pageText as NSString
    if selection.numberOfTextRanges(on: page) == 1 {
      let span = selection.range(at: 0, on: page)
      if span.location <= source.length && span.length <= source.length - span.location {
        let selectedSource = source.substring(with: span) as NSString
        let wordSpan = selectedSource.range(of: word)
        if wordSpan.location != NSNotFound {
          offset = span.location + wordSpan.location
        }
      }
    }
    return [
      "word": word, "text": pageText, "offset": offset,
      "bounds": ["x": (rect.minX - bounds.minX) / bounds.width,
                 "y": (bounds.maxY - rect.maxY) / bounds.height,
                 "width": rect.width / bounds.width, "height": rect.height / bounds.height],
    ]
  }

  /// PDFKit may return an adjacent word and its point index can disagree
  /// with page.string indexes. Trust an index only after an exact text
  /// selection's string and geometry both verify it.
  private static func normalizedKangxiText(_ text: String) -> String {
    guard text.unicodeScalars.contains(where: { (0x2F00...0x2FD5).contains($0.value) }) else { return text }
    return text.unicodeScalars.map { scalar in
      let glyph = String(scalar)
      return (0x2F00...0x2FD5).contains(scalar.value) ? glyph.precomposedStringWithCompatibilityMapping : glyph
    }.joined()
  }

  private static func embeddedWordFallback(on page: PDFPage, at point: CGPoint, text: String, tokenText: String? = nil) -> PDFSelection? {
    let source = text as NSString
    let hint = page.characterIndex(at: point)
    guard hint >= 0, hint < source.length else { return nil }
    let tokenizer = NLTokenizer(unit: .word)
    let tokenText = tokenText ?? text
    tokenizer.string = tokenText
    let tokenSource = tokenText as NSString
    let maxDistance = 24
    for distance in 0...maxDistance {
      for index in distance == 0 ? [hint] : [hint - distance, hint + distance] {
        guard index >= 0, index < source.length else { continue }
        let character = source.rangeOfComposedCharacterSequence(at: index)
        let value = source.substring(with: character)
        guard tokenSource.substring(with: character).rangeOfCharacter(from: .alphanumerics) != nil,
              let exact = page.selection(for: character), exact.string == value,
              exact.bounds(for: page).contains(point),
              let start = Range(character, in: tokenText)?.lowerBound else { continue }
        let range = NSRange(tokenizer.tokenRange(at: start), in: tokenText)
        guard range.length > 0, NSLocationInRange(character.location, range),
              let word = page.selection(for: range), word.string == source.substring(with: range),
              word.bounds(for: page).contains(point) else { return nil }
        return word
      }
    }
    return nil
  }

  private static func embeddedRange(on page: PDFPage, from start: CGPoint, to end: CGPoint) -> [String: Any]? {
    guard let first = embeddedWord(on: page, at: start),
          let last = embeddedWord(on: page, at: end),
          let firstIndex = first["offset"] as? Int, firstIndex >= 0,
          let lastIndex = last["offset"] as? Int, lastIndex >= 0,
          let text = first["text"] as? String else { return nil }
    let lastWord = (firstIndex > lastIndex ? first : last)["word"] as? NSString
    let from = min(firstIndex, lastIndex)
    let through = max(firstIndex, lastIndex) + (lastWord?.length ?? 0)
    let source = text as NSString
    guard through > from, through <= source.length,
          let selection = page.selection(for: NSRange(location: from, length: through - from)) else { return nil }
    let frame = drawingBounds(for: page)
    guard !frame.isEmpty else { return nil }
    let transform = page.transform(for: .mediaBox)
    let rectangles = selection.selectionsByLine().compactMap { line -> [String: Double]? in
      let rect = line.bounds(for: page).applying(transform).standardized.intersection(frame)
      guard !rect.isEmpty else { return nil }
      return ["x": (rect.minX - frame.minX) / frame.width, "y": (frame.maxY - rect.maxY) / frame.height,
              "width": rect.width / frame.width, "height": rect.height / frame.height]
    }
    guard !rectangles.isEmpty else { return nil }
    let range = NSRange(location: from, length: through - from)
    return ["phrase": source.substring(with: range), "text": text, "offset": from, "bounds": rectangles]
  }

  private func document(for uri: String) throws -> PDFDocument {
    lock.lock()
    defer { lock.unlock() }
    if let doc = docs[uri] { return doc }
    let url = try fileURL(uri)
    guard let doc = PDFDocument(url: url) else {
      throw Exception(name: "ERR_PDF_OPEN", description: "Could not read \(uri)")
    }
    docs[uri] = doc
    return doc
  }

  /** `file://` URI or a plain path; percent-decoded either way. */
  private func fileURL(_ uri: String) throws -> URL {
    if uri.hasPrefix("file://"), let url = URL(string: uri) {
      return url
    }
    let decoded = uri.removingPercentEncoding ?? uri
    guard FileManager.default.fileExists(atPath: decoded) else {
      throw Exception(name: "ERR_PDF_NOT_FOUND", description: "No file at \(decoded)")
    }
    return URL(fileURLWithPath: decoded)
  }

  /** Flatten-free outline tree; each node carries a 0-based page index. */
  private func outlineTree(_ root: PDFOutline?, doc: PDFDocument) -> [[String: Any]] {
    guard let root else { return [] }
    var out: [[String: Any]] = []
    for index in 0..<root.numberOfChildren {
      guard let child = root.child(at: index) else { continue }
      var pageIndex = 0
      if let dest = child.destination, let target = dest.page {
        pageIndex = pageIndexOrZero(doc, target)
      } else if let goTo = child.action as? PDFActionGoTo,
                let target = goTo.destination.page {
        pageIndex = pageIndexOrZero(doc, target)
      }
      var node: [String: Any] = [
        "title": child.label ?? "",
        "page": pageIndex,
      ]
      let children = outlineTree(child, doc: doc)
      if !children.isEmpty { node["children"] = children }
      out.append(node)
    }
    return out
  }

  private func pageIndexOrZero(_ doc: PDFDocument, _ page: PDFPage) -> Int {
    let index = doc.index(for: page)
    return index == NSNotFound ? 0 : index
  }

  private func log(_ message: String) {
    // Info-level diagnostic: the spike needs timings from the device.
    NSLog("[LP Mobile] %@", message)
  }
}
