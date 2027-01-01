package expo.modules.fujingallery

import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.graphics.BitmapFactory
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

private const val ALBUM = "Fujin Air"

/**
 * Saves pictures and videos to the gallery through MediaStore. An app may add its own
 * files there without any permission (Android 10+), so Fujin Air never
 * asks for access to the user's photos.
 */
class FujinGalleryModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FujinGallery")

    AsyncFunction("saveImage") { uri: String, name: String ->
      val source = File(Uri.parse(uri).path ?: throw CodedException("ERR_FILE", "Not a file: $uri", null))
      val type = imageType(source)
      val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: type.substringAfter('/')
      val fileName = "$name.$ext"
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveToMediaStore(source, fileName, type, video = false)
      else saveToPublicFolder(source, fileName, type, Environment.DIRECTORY_PICTURES)
    }

    AsyncFunction("saveVideo") { uri: String, fileName: String, type: String ->
      val source = File(Uri.parse(uri).path ?: throw CodedException("ERR_FILE", "Not a file: $uri", null))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveToMediaStore(source, fileName, type, video = true)
      else saveToPublicFolder(source, fileName, type, Environment.DIRECTORY_MOVIES)
    }

    // The phone's own download service: a whole film goes on with the app
    // closed, survives a lost connection and shows its progress as a notification.
    AsyncFunction("startVideoDownload") { url: String, fileName: String ->
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(fileName)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_MOVIES, "$ALBUM/$fileName")
      @Suppress("DEPRECATION")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) request.allowScanningByMediaScanner()
      downloads().enqueue(request).toString()
    }

    AsyncFunction("videoDownloadState") { id: String ->
      downloadState(id.toLong())
    }

    // Stops a running download; also deletes what is there of the file.
    AsyncFunction("removeVideoDownload") { id: String ->
      removeDownload(id.toLong())
    }
  }

  private fun downloads(): DownloadManager =
    context.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager ?: throw CodedException("ERR_DOWNLOADS", "No download service", null)

  /**
   * The service deletes the file itself, but a download stopped in its first
   * seconds may still create it again right after (empty, in full size). So
   * this looks for a moment whether it comes back.
   */
  private fun removeDownload(id: Long) {
    val file = downloads().query(DownloadManager.Query().setFilterById(id))?.use { c ->
      if (c.moveToFirst()) c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)) else null
    }?.let { Uri.parse(it).path }?.let { File(it) }
    downloads().remove(id)
    if (file == null) return
    repeat(8) {
      Thread.sleep(250)
      if (file.exists()) file.delete()
    }
  }

  /** "gone" once the user has cancelled it in the notification. */
  private fun downloadState(id: Long): Map<String, Any> {
    downloads().query(DownloadManager.Query().setFilterById(id))?.use { c ->
      if (!c.moveToFirst()) return@use
      val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
      return mapOf(
        "state" to when (status) {
          DownloadManager.STATUS_SUCCESSFUL -> "done"
          DownloadManager.STATUS_FAILED -> "failed"
          else -> "running"
        },
        "bytes" to c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)).toDouble(),
        "total" to c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)).toDouble(),
        "type" to (c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_MEDIA_TYPE)) ?: ""),
      )
    }
    return mapOf("state" to "gone", "bytes" to 0.0, "total" to -1.0, "type" to "")
  }

  /** The type from the bytes: links often have a wrong extension or none, and a server may answer with an error page. */
  private fun imageType(file: File): String {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    return options.outMimeType ?: throw CodedException("ERR_NOT_AN_IMAGE", "The file is not a picture", null)
  }

  private fun saveToMediaStore(source: File, fileName: String, type: String, video: Boolean) {
    val resolver = context.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
      put(MediaStore.MediaColumns.MIME_TYPE, type)
      put(MediaStore.MediaColumns.RELATIVE_PATH, "${if (video) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES}/$ALBUM")
      // Hidden from other apps until all bytes are there.
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val collection = if (video) MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      else MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val target = resolver.insert(collection, values) ?: throw IOException("The gallery did not accept the file")
    try {
      val out = resolver.openOutputStream(target) ?: throw IOException("The gallery did not open the file")
      out.use { o -> source.inputStream().use { it.copyTo(o) } }
      resolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(target, null, null)
      throw e
    }
  }

  /** Android 7 to 9: a plain file in Pictures or Movies, then the gallery is told about it. */
  @Suppress("DEPRECATION")
  private fun saveToPublicFolder(source: File, fileName: String, type: String, folder: String) {
    val dir = File(Environment.getExternalStoragePublicDirectory(folder), ALBUM)
    if (!dir.isDirectory && !dir.mkdirs()) throw IOException("Cannot create ${dir.path}")
    val base = fileName.substringBeforeLast('.')
    val ext = fileName.substringAfterLast('.')
    var target = File(dir, fileName)
    var n = 1
    while (target.exists()) target = File(dir, "$base (${n++}).$ext")
    try {
      source.copyTo(target)
    } catch (e: Exception) {
      target.delete()
      throw e
    }
    MediaScannerConnection.scanFile(context, arrayOf(target.path), arrayOf(type), null)
  }
}
