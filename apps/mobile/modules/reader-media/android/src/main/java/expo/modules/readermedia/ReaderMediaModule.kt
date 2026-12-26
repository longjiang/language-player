package expo.modules.readermedia

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** Foreground-only native media session. Playback stays in the existing
 *  reader speech/audio engine. No foreground service, notification player,
 *  microphone or independent queue is started here. */
class ReaderMediaModule : Module() {
  private var owner: String? = null
  private var session: MediaSession? = null
  private val main = Handler(Looper.getMainLooper())
  private var cachedTitle: String? = null
  private var cachedCover: String? = null

  override fun definition() = ModuleDefinition {
    Name("ReaderMedia")
    Events("onCommand")
    AsyncFunction("acquire") { token: String, title: String, cover: String?, playing: Boolean ->
      acquire(token, title, cover, playing)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("update") { token: String, title: String, cover: String?, playing: Boolean ->
      if (owner == token) publish(title, cover, playing)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("release") { token: String -> release(token) }.runOnQueue(Queues.MAIN)
    OnActivityEntersBackground {
      main.post {
        owner?.let { token -> emit(token, "interrupt"); release(token) }
      }
    }
    OnDestroy { main.post { owner?.let { release(it) } } }
  }

  private fun acquire(token: String, title: String, cover: String?, playing: Boolean) {
    if (owner == token && session != null) {
      publish(title, cover, playing)
      return
    }
    owner?.let { release(it) }
    val context = appContext.reactContext ?: return
    owner = token
    val created = MediaSession(context, "Language Player Reader")
    session = created
    created.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
    created.setCallback(object : MediaSession.Callback() {
      override fun onPlay() = emit(token, "play")
      override fun onPause() = emit(token, "pause")
      override fun onSkipToPrevious() = emit(token, "previous")
      override fun onSkipToNext() = emit(token, "next")
      override fun onStop() = emit(token, "stop")
    }, main)
    publish(title, cover, playing)
    created.isActive = true
  }

  private fun emit(token: String, action: String) {
    if (owner != token) return
    sendEvent("onCommand", mapOf("token" to token, "action" to action))
  }

  private fun publish(title: String, cover: String?, playing: Boolean) {
    val active = session ?: return
    if (cachedTitle != title || cachedCover != cover) {
      cachedTitle = title
      cachedCover = cover
      val metadata = MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
        .putString(MediaMetadata.METADATA_KEY_ARTIST, "Language Player")
      localCover(cover)?.let { metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it) }
      active.setMetadata(metadata.build())
    }
    val actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
      PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_PREVIOUS or
      PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_STOP
    active.setPlaybackState(PlaybackState.Builder()
      .setActions(actions)
      .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
        PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (playing) 1f else 0f)
      .build())
  }

  private fun localCover(uri: String?): Bitmap? {
    try {
      val context = appContext.reactContext ?: return null
      val parsed = Uri.parse(uri ?: return null)
      if (parsed.scheme != "file") return null
      val file = File(parsed.path ?: return null).canonicalFile
      val home = File(context.applicationInfo.dataDir).canonicalPath
      if (!file.path.startsWith(home + File.separator) || !file.isFile || file.length() > 8L * 1024 * 1024) return null
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      var sample = 1
      while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 512) sample *= 2
      return BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
    } catch (_: Exception) { return null }
  }

  private fun release(token: String) {
    if (owner != token) return
    owner = null
    session?.isActive = false
    session?.release()
    session = null
    cachedTitle = null
    cachedCover = null
  }
}
