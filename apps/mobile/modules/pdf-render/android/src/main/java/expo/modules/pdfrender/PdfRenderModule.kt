package expo.modules.pdfrender

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Point
import android.graphics.RectF
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.PdfRendererPreV
import android.graphics.pdf.content.PdfPageTextContent
import android.graphics.pdf.models.PageMatchBounds
import android.graphics.pdf.models.selection.PageSelection
import android.graphics.pdf.models.selection.SelectionBoundary
import android.icu.text.BreakIterator
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.ext.SdkExtensions
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.text.Normalizer
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Native PDF page renderer, Android half of apps/mobile/modules/pdf-render
 * (ADR-0061). Uses the framework `PdfRenderer`; there is no pdf.js and no
 * WebView anywhere in this path.
 *
 * Every raster is written to the cache directory and returned as a file URI: a
 * page image is 1-3 MB and passing that through the JS bridge as base64 is
 * exactly the cost this module exists to avoid.
 *
 * Threading: `PdfRenderer` must be used from a single thread, and only one page
 * may be open at a time, so every operation runs on one dedicated worker.
 */
private const val TAG = "LP Mobile"

class PdfRenderException(code: String, message: String, cause: Throwable? = null) :
  CodedException(code, message, cause)

private class OpenPdf(
  val descriptor: ParcelFileDescriptor,
  val renderer: PdfRenderer
)

class PdfRenderModule : Module() {
  private val docs = mutableMapOf<String, OpenPdf>()
  private val extensionDocs = mutableMapOf<String, AutoCloseable>()
  private val rendered = mutableMapOf<String, Map<String, Any?>>()
  /** Single thread: PdfRenderer's documented usage requirement. */
  private val worker = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "pdf-render")
  }

  override fun definition() = ModuleDefinition {
    Name("PdfRender")

    /** Page count, metadata title and the bookmark outline (0-based pages). */
    AsyncFunction("open") { uri: String, promise: Promise ->
      worker.execute {
        try {
          val started = System.currentTimeMillis()
          val doc = openDocument(uri)
          promise.resolve(
            mapOf(
              "pageCount" to doc.renderer.pageCount,
              // PdfRenderer exposes no metadata; iOS/PDFKit supplies the title.
              "title" to null,
              // ADR-0061 task item 2: the OS has no document-outline API, so the
              // outline comes from PdfBox in a follow-up. Until then the TOC
              // button is absent, which is web's behaviour for an outline-less PDF.
              "outline" to emptyList<Any>(),
            )
          )
          Log.i(TAG, "[pdf-render] open pages=${doc.renderer.pageCount} outline=0 ms=${System.currentTimeMillis() - started}")
        } catch (e: Throwable) {
          reject(promise, e)
        }
      }
    }

    /** Render one page (0-based) to a JPEG/PNG file in the cache directory. */
    AsyncFunction("render") { uri: String, page: Int, options: Map<String, Any>?, promise: Promise ->
      worker.execute {
        try {
          val started = System.currentTimeMillis()
          val handle = openDocument(uri)
          val pageCount = handle.renderer.pageCount
          if (page < 0 || page >= pageCount) {
            throw PdfRenderException(
              "ERR_PDF_PAGE",
              "Page $page is outside 0..${pageCount - 1}"
            )
          }

          val scale = (options?.get("scale") as? Number)?.toDouble() ?: 1.0
          val maxDimension = (options?.get("maxDimension") as? Number)?.toDouble() ?: 0.0
          val format = ((options?.get("format") as? String) ?: "jpeg").lowercase()
          val quality = ((options?.get("quality") as? Number)?.toInt() ?: 80).coerceIn(1, 100)
          val isPng = format == "png"

          val key = "$uri|$page|$scale|$maxDimension|$format|$quality"
          rendered[key]?.let {
            promise.resolve(it)
            return@execute
          }

          val dir = File(cacheDir(), "pdf-render").apply { mkdirs() }
          val nativePage = handle.renderer.openPage(page)
          val bitmap: Bitmap
          try {
            val widthPt = max(1, nativePage.width)
            val heightPt = max(1, nativePage.height)
            val longest = max(widthPt, heightPt).toDouble()
            // maxDimension wins over scale: it is the OCR payload control.
            val targetLongest = if (maxDimension > 0) maxDimension else longest * scale
            val effective = targetLongest / longest
            val widthPx = max(1, (widthPt * effective).roundToInt())
            val heightPx = max(1, (heightPt * effective).roundToInt())

            bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(Color.WHITE)
            val matrix = Matrix().apply {
              setScale(widthPx.toFloat() / widthPt, heightPx.toFloat() / heightPt)
            }
            nativePage.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          } finally {
            nativePage.close()
          }

          try {
            val file = File(dir, "${UUID.randomUUID()}.${if (isPng) "png" else "jpg"}")
            FileOutputStream(file).use { out ->
              val ok = bitmap.compress(
                if (isPng) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG,
                quality,
                out
              )
              if (!ok) throw PdfRenderException("ERR_PDF_ENCODE", "Could not encode page $page")
            }
            val result = mapOf(
              "uri" to Uri.fromFile(file).toString(),
              "width" to bitmap.width,
              "height" to bitmap.height,
            )
            rendered[key] = result
            Log.i(
              TAG,
              "[pdf-render] render page=$page ${bitmap.width}x${bitmap.height} "
                + "bytes=${file.length()} ms=${System.currentTimeMillis() - started}"
            )
            promise.resolve(result)
          } finally {
            bitmap.recycle()
          }
        } catch (e: Throwable) {
          reject(promise, e)
        }
      }
    }

    Constant("supportsTextRange") { supportsEmbeddedText() }

    Constant("supportsWordMarks") { supportsEmbeddedText() }

    AsyncFunction("markablePageText") { uri: String, page: Int, promise: Promise ->
      worker.execute {
        try {
          promise.resolve(withTextPage(uri, page) { _, _, _, contents, _ ->
            pageText(contents)
          })
        } catch (error: Exception) {
          reject(promise, error)
        }
      }
    }

    AsyncFunction("textSpanBounds") { uri: String, page: Int, spans: List<Map<String, Int>>, promise: Promise ->
      worker.execute {
        try {
          promise.resolve(withTextPage(uri, page) { width, height, select, contents, search ->
            resolveSavedSpans(width, height, pageText(contents), spans, select, search)
          } ?: emptyList<Map<String, Double>>())
        } catch (error: Exception) {
          reject(promise, error)
        }
      }
    }

    AsyncFunction("rangeAtPoints") { uri: String, page: Int, x1: Double, y1: Double, x2: Double, y2: Double, promise: Promise ->
      worker.execute {
        try {
          val result = if (listOf(x1, y1, x2, y2).any { it !in 0.0..1.0 }) null else
            withTextPage(uri, page) { width, height, select, contents, _ ->
              resolveRange(width, height, x1, y1, x2, y2, select, contents)
            }
          promise.resolve(result)
        } catch (error: Exception) {
          reject(promise, error)
        }
      }
    }

    /** Embedded-text hit, in normalized coordinates matching the rendered page. */
    AsyncFunction("wordAtPoint") { uri: String, page: Int, x: Double, y: Double, promise: Promise ->
      worker.execute {
        try {
          val hit = if (x !in 0.0..1.0 || y !in 0.0..1.0) null else withTextPage(uri, page) { width, height, select, contents, _ ->
            resolveWord(width, height, x, y, select, contents)
          }
          promise.resolve(hit)
        } catch (error: Exception) {
          reject(promise, error)
        }
      }
    }

    /** Release the document and delete everything rendered for it. */
    AsyncFunction("close") { uri: String, promise: Promise ->
      worker.execute {
        try {
          extensionDocs.remove(uri)?.let { runCatching { it.close() } }
          docs.remove(uri)?.let { doc ->
            try {
              doc.renderer.close()
            } catch (_: Throwable) {
            }
            try {
              doc.descriptor.close()
            } catch (_: Throwable) {
            }
          }
          val prefix = "$uri|"
          for (key in rendered.keys.filter { it.startsWith(prefix) }) {
            val fileUri = rendered.remove(key)?.get("uri") as? String
            if (fileUri != null) runCatching { File(Uri.parse(fileUri).path ?: return@runCatching).delete() }
          }
          promise.resolve(null)
        } catch (e: Throwable) {
          reject(promise, e)
        }
      }
    }

    OnDestroy {
      worker.shutdownNow()
      for (doc in extensionDocs.values) runCatching { doc.close() }
      extensionDocs.clear()
      for (doc in docs.values) {
        runCatching { doc.renderer.close() }
        runCatching { doc.descriptor.close() }
      }
      docs.clear()
      rendered.clear()
    }
  }

  private fun supportsEmbeddedText(): Boolean =
    Build.VERSION.SDK_INT >= 35 ||
      (Build.VERSION.SDK_INT >= 31 && SdkExtensions.getExtensionVersion(31) >= 13)

  private fun <T> withTextPage(
    uri: String,
    page: Int,
    resolve: (
      Int, Int, (SelectionBoundary, SelectionBoundary) -> PageSelection?,
      () -> List<PdfPageTextContent>, (String) -> List<PageMatchBounds>,
    ) -> T?,
  ): T? = when {
    page < 0 -> null
    Build.VERSION.SDK_INT >= 35 -> {
      val renderer = openDocument(uri).renderer
      if (page >= renderer.pageCount) null else renderer.openPage(page).use { pdf ->
        resolve(pdf.width, pdf.height, pdf::selectContent, pdf::getTextContents, pdf::searchText)
      }
    }
    Build.VERSION.SDK_INT >= 31 && SdkExtensions.getExtensionVersion(31) >= 13 -> {
      val renderer = (extensionDocs[uri] ?: run {
        val descriptor = ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY)
        try {
          PdfRendererPreV(descriptor).also { extensionDocs[uri] = it }
        } catch (error: Throwable) {
          runCatching { descriptor.close() }
          throw error
        }
      }) as PdfRendererPreV
      if (page >= renderer.pageCount) null else renderer.openPage(page).use { pdf ->
        resolve(pdf.width, pdf.height, pdf::selectContent, pdf::getTextContents, pdf::searchText)
      }
    }
    else -> null
  }

  private fun pageText(contents: () -> List<PdfPageTextContent>): String =
    contents().joinToString("\n") { it.text }

  private fun resolveSavedSpans(
    width: Int,
    height: Int,
    text: String,
    spans: List<Map<String, Int>>,
    select: (SelectionBoundary, SelectionBoundary) -> PageSelection?,
    search: (String) -> List<PageMatchBounds>,
  ): List<Map<String, Double>> {
    if (width <= 0 || height <= 0 || text.isBlank()) return emptyList()
    val whitespace = Regex("[\\s\\p{Z}]+")
    fun collapse(value: String): String = value.replace(whitespace, " ").trim()
    val searchCache = mutableMapOf<String, List<PageMatchBounds>>()
    return spans.flatMap { span ->
      val start = span["start"] ?: return@flatMap emptyList()
      val stop = span["end"] ?: return@flatMap emptyList()
      if (start < 0 || stop <= start || stop > text.length) return@flatMap emptyList()
      val expected = collapse(text.substring(start, stop))
      if (expected.isEmpty()) return@flatMap emptyList()
      val selection = runCatching { select(SelectionBoundary(start), SelectionBoundary(stop)) }.getOrNull()
      val selected = selection?.selectedTextContents.orEmpty()
      val exact = selection?.start?.index == start && (
        collapse(selected.joinToString("") { it.text }) == expected ||
          collapse(selected.joinToString(" ") { it.text }) == expected
        )
      val rectangles = (if (exact) selected.flatMap { it.bounds } else emptyList())
        .ifEmpty {
          // Search may return substrings or different occurrences. Only accept
          // the occurrence already matched as a whole token/range in the page text.
          searchCache.getOrPut(expected) { runCatching { search(expected) }.getOrDefault(emptyList()) }
            .firstOrNull { it.textStartIndex == start }?.bounds.orEmpty()
        }
      rectangles.mapNotNull { rectangle ->
        val box = RectF(rectangle)
        if (!box.intersect(0f, 0f, width.toFloat(), height.toFloat()) || box.isEmpty) null else mapOf(
          "x" to box.left.toDouble() / width, "y" to box.top.toDouble() / height,
          "width" to box.width().toDouble() / width, "height" to box.height().toDouble() / height,
        )
      }
    }.distinct()
  }

  private fun resolveRange(
    width: Int, height: Int, x1: Double, y1: Double, x2: Double, y2: Double,
    select: (SelectionBoundary, SelectionBoundary) -> PageSelection?,
    contents: () -> List<PdfPageTextContent>,
  ): Map<String, Any>? {
    if (width <= 0 || height <= 0) return null
    fun endpoint(x: Double, y: Double): PageSelection? {
      val px = (x * width).toFloat()
      val py = (y * height).toFloat()
      val point = SelectionBoundary(Point(px.roundToInt(), py.roundToInt()))
      val hit = select(point, point) ?: return null
      return hit.takeIf { it.selectedTextContents.any { part -> part.bounds.any { b -> b.contains(px, py) } } }
    }
    val first = endpoint(x1, y1) ?: return null
    val second = endpoint(x2, y2) ?: return null
    val a = first.start.index
    val b = second.start.index
    if (a < 0 || b < 0) return null
    val lower = if (a <= b) first else second
    val upper = if (a <= b) second else first
    val hit = if (a == b) lower else select(lower.start, upper.stop) ?: return null
    val segments = hit.selectedTextContents
    val phrase = segments.joinToString(" ") { it.text.trim() }.trim()
    if (phrase.isEmpty()) return null
    val text = contents().joinToString("\n") { it.text }
    val offset = minOf(a, b)
    val boxes = segments.flatMap { it.bounds }.mapNotNull { rectangle ->
      val box = RectF(rectangle)
      if (!box.intersect(0f, 0f, width.toFloat(), height.toFloat()) || box.isEmpty) null else mapOf(
        "x" to box.left.toDouble() / width, "y" to box.top.toDouble() / height,
        "width" to box.width().toDouble() / width, "height" to box.height().toDouble() / height,
      )
    }
    if (boxes.isEmpty()) return null
    return mapOf("phrase" to phrase, "text" to text,
      "offset" to offset, "bounds" to boxes)
  }

  private fun resolveWord(
    width: Int,
    height: Int,
    x: Double,
    y: Double,
    select: (SelectionBoundary, SelectionBoundary) -> PageSelection?,
    contents: () -> List<PdfPageTextContent>,
  ): Map<String, Any>? {
    if (width <= 0 || height <= 0) return null
    val px = (x * width).toFloat()
    val py = (y * height).toFloat()
    val point = SelectionBoundary(Point(px.roundToInt(), py.roundToInt()))
    val hit = select(point, point) ?: return null
    val parts = hit.selectedTextContents
    val raw = parts.joinToString("") { it.text }
    var word = raw.trim().trim { it.isWhitespace() || it.isPdfPunctuation() }
    if (word.isEmpty() || word.any { it.isWhitespace() }) return null

    val boxes = parts.flatMap { it.bounds }.filter { !it.isEmpty }
    if (boxes.none { it.contains(px, py) }) return null
    val box = RectF(boxes.first()).apply { boxes.drop(1).forEach { union(it) } }
    if (!box.intersect(0f, 0f, width.toFloat(), height.toFloat())) return null

    val text = contents().joinToString("\n") { it.text }
    val guess = hit.start.index + raw.indexOf(word)
    val unique = text.indexOf(word).takeIf { it >= 0 && it == text.lastIndexOf(word) }
    var offset = if (guess >= 0 && text.regionMatches(guess, word, 0, word.length)) guess else unique
    val rawOffset = offset
    if (rawOffset != null && text.any { it in '\u2F00'..'\u2FD5' }) {
      val iterator = BreakIterator.getWordInstance(Locale.CHINESE)
      iterator.setText(buildString(text.length) {
        text.forEach { glyph ->
          if (glyph in '\u2F00'..'\u2FD5') append(Normalizer.normalize(glyph.toString(), Normalizer.Form.NFKC))
          else append(glyph)
        }
      })
      val start = if (iterator.isBoundary(rawOffset)) rawOffset else iterator.preceding(rawOffset)
      val end = iterator.following(rawOffset)
      if (start >= 0 && end >= rawOffset + word.length && (start != rawOffset || end != rawOffset + word.length)) {
        val sourceWord = text.substring(start, end)
        if (sourceWord.any { it in '\u2F00'..'\u2FD5' }) {
          val repaired = runCatching { select(SelectionBoundary(start), SelectionBoundary(end)) }.getOrNull()
          val repairedParts = repaired?.selectedTextContents.orEmpty()
          val repairedBoxes = repairedParts.flatMap { it.bounds }.filter { !it.isEmpty }
          if (repaired?.start?.index == start && repairedParts.joinToString("") { it.text } == sourceWord &&
            repairedBoxes.any { it.contains(px, py) }) {
            val repairedBox = RectF(repairedBoxes.first()).apply { repairedBoxes.drop(1).forEach { union(it) } }
            if (repairedBox.intersect(0f, 0f, width.toFloat(), height.toFloat())) {
              word = sourceWord
              offset = start
              box.set(repairedBox)
            }
          }
        }
      }
    }
    return mapOf(
      "word" to word,
      "text" to if (offset != null) text else "",
      "offset" to (offset ?: 0),
      "bounds" to mapOf(
        "x" to box.left.toDouble() / width,
        "y" to box.top.toDouble() / height,
        "width" to box.width().toDouble() / width,
        "height" to box.height().toDouble() / height,
      ),
    )
  }

  private fun Char.isPdfPunctuation(): Boolean = when (category) {
    CharCategory.CONNECTOR_PUNCTUATION, CharCategory.DASH_PUNCTUATION,
    CharCategory.START_PUNCTUATION, CharCategory.END_PUNCTUATION,
    CharCategory.INITIAL_QUOTE_PUNCTUATION, CharCategory.FINAL_QUOTE_PUNCTUATION,
    CharCategory.OTHER_PUNCTUATION -> true
    else -> false
  }

  private fun openDocument(uri: String): OpenPdf {
    docs[uri]?.let { return it }
    val file = fileFor(uri)
    val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = try {
      PdfRenderer(descriptor)
    } catch (e: Throwable) {
      runCatching { descriptor.close() }
      throw PdfRenderException("ERR_PDF_OPEN", e.message ?: "Unreadable PDF: $uri", e)
    }
    return OpenPdf(descriptor, renderer).also { docs[uri] = it }
  }

  /** `file://` URI or a plain path; percent-decoded either way. */
  private fun fileFor(uri: String): File {
    val path = if (uri.startsWith("file://")) Uri.parse(uri).path ?: uri else uri
    val decoded = Uri.decode(path)
    val file = File(decoded)
    if (!file.exists()) {
      throw PdfRenderException("ERR_PDF_NOT_FOUND", "No file at $decoded")
    }
    return file
  }

  private fun cacheDir(): File {
    val context = appContext.reactContext
      ?: throw PdfRenderException("ERR_PDF_NO_CONTEXT", "React context is unavailable")
    return context.cacheDir
  }

  private fun reject(promise: Promise, error: Throwable) {
    Log.i(TAG, "[pdf-render] failed: ${error.message}")
    promise.reject(
      error as? CodedException
        ?: PdfRenderException("ERR_PDF", error.message ?: "PDF operation failed", error)
    )
  }
}
