package expo.modules.imagedrop

import android.content.Context
import android.net.Uri
import android.view.DragEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import kotlin.concurrent.thread

class ImageDropModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ImageDrop")
    View(ImageDropView::class) {
      Events("onHoverChange", "onImages")
    }
  }
}

class ImageDropView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onHoverChange by EventDispatcher<Map<String, Boolean>>()
  private val onImages by EventDispatcher<Map<String, Any>>()

  override fun onDragEvent(event: DragEvent): Boolean {
    when (event.action) {
      DragEvent.ACTION_DRAG_STARTED -> return event.clipDescription?.hasMimeType("image/*") == true
      DragEvent.ACTION_DRAG_ENTERED -> onHoverChange(mapOf("active" to true))
      DragEvent.ACTION_DRAG_EXITED, DragEvent.ACTION_DRAG_ENDED ->
        onHoverChange(mapOf("active" to false))
      DragEvent.ACTION_DROP -> {
        val clip = event.clipData ?: return false
        val grant = appContext.currentActivity?.requestDragAndDropPermissions(event)
        // DragEvent is recycled after dispatch. Keep the grant until all copies finish.
        thread(name = "ImageDrop") {
          val images = try {
            (0 until clip.itemCount).mapNotNull { index ->
              clip.getItemAt(index).uri?.let { copyImage(it) }
            }
          } finally {
            grant?.release()
          }
          android.os.Handler(android.os.Looper.getMainLooper()).post {
            if (isAttachedToWindow) {
              onImages(mapOf("images" to images, "failed" to clip.itemCount - images.size))
            } else {
              images.forEach { File(Uri.parse(it.getValue("uri")).path!!).delete() }
            }
          }
        }
      }
    }
    return true
  }

  private fun copyImage(uri: Uri): Map<String, String>? {
    if (uri.scheme != "content") return null
    val resolver = context.contentResolver
    var temp: File? = null
    return try {
      val mime = resolver.getType(uri)?.takeIf { it.startsWith("image/") } ?: return null
      val file = File.createTempFile("drop-", ".image", context.cacheDir)
      temp = file
      requireNotNull(resolver.openInputStream(uri)).use { input ->
        file.outputStream().use { input.copyTo(it) }
      }
      mapOf("uri" to Uri.fromFile(file).toString(), "fileName" to file.name, "mimeType" to mime)
    } catch (_: Exception) {
      temp?.delete()
      null
    }
  }
}
