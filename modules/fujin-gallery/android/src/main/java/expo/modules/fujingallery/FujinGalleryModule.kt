package expo.modules.fujingallery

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
 * Saves pictures to the gallery through MediaStore. An app may add its own
 * pictures there without any permission (Android 10+), so Fujin Air never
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
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveToMediaStore(source, fileName, type)
      else saveToPictures(source, fileName, type)
    }
  }

  /** The type from the bytes: links often have a wrong extension or none, and a server may answer with an error page. */
  private fun imageType(file: File): String {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    return options.outMimeType ?: throw CodedException("ERR_NOT_AN_IMAGE", "The file is not a picture", null)
  }

  private fun saveToMediaStore(source: File, fileName: String, type: String) {
    val resolver = context.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
      put(MediaStore.Images.Media.MIME_TYPE, type)
      put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$ALBUM")
      // Hidden from other apps until all bytes are there.
      put(MediaStore.Images.Media.IS_PENDING, 1)
    }
    val target = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
      ?: throw IOException("The gallery did not accept the picture")
    try {
      val out = resolver.openOutputStream(target) ?: throw IOException("The gallery did not open the picture")
      out.use { o -> source.inputStream().use { it.copyTo(o) } }
      resolver.update(target, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(target, null, null)
      throw e
    }
  }

  /** Android 7 to 9: a plain file in Pictures, then the gallery is told about it. */
  @Suppress("DEPRECATION")
  private fun saveToPictures(source: File, fileName: String, type: String) {
    val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM)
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
