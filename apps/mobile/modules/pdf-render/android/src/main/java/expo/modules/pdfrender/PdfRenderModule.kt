package expo.modules.pdfrender

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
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

    /** Release the document and delete everything rendered for it. */
    AsyncFunction("close") { uri: String, promise: Promise ->
      worker.execute {
        try {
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
      for (doc in docs.values) {
        runCatching { doc.renderer.close() }
        runCatching { doc.descriptor.close() }
      }
      docs.clear()
      rendered.clear()
    }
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
