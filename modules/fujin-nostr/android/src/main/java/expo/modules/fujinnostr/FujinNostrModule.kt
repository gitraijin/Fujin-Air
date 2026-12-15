package expo.modules.fujinnostr

import android.app.Activity
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import fr.acinq.secp256k1.Secp256k1
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Native helpers for Nostr:
 *
 * - verifyEvent: event id (SHA-256) and BIP-340 signature checked with
 *   libsecp256k1. In JavaScript (Hermes) one check takes milliseconds and
 *   blocks the UI thread; here it takes microseconds.
 * - NIP-55: a signer app on this phone (Kinko, Amber …). Requests go first to
 *   its content provider (answered in the background when the user allowed
 *   it); otherwise the signer's approval screen opens with an intent.
 */
class FujinNostrModule : Module() {
  private val waiting = ConcurrentHashMap<Int, Promise>()
  private val nextCode = AtomicInteger(0x5500)

  override fun definition() = ModuleDefinition {
    Name("FujinNostr")

    // Synchronous: the relay pool calls it for every new event.
    Function("verifyEvent") { serialized: String, id: String, pubkey: String, sig: String ->
      try {
        val hash = MessageDigest.getInstance("SHA-256").digest(serialized.toByteArray(Charsets.UTF_8))
        if (hash.toHex() != id.lowercase()) return@Function false
        Secp256k1.verifySchnorr(sig.hexToBytes(), hash, pubkey.hexToBytes())
      } catch (e: Exception) {
        false
      }
    }

    // Installed signer apps: [{ package, label }].
    Function("signerApps") {
      val ctx = appContext.reactContext ?: return@Function emptyList<Map<String, String>>()
      val pm = ctx.packageManager
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("nostrsigner:"))
      pm.queryIntentActivities(intent, 0)
        .map { it.activityInfo.packageName }
        .distinct()
        .map { pkg ->
          val label = try { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { pkg }
          mapOf("package" to pkg, "label" to label)
        }
    }

    // Whether a signer app offers a request type at all (its content provider exists),
    // e.g. pay_invoice, which only Kinko knows. Old versions and other signers: false.
    Function("signerSupports") { pkg: String, type: String ->
      val ctx = appContext.reactContext ?: return@Function false
      try { ctx.packageManager.resolveContentProvider("$pkg.${type.uppercase()}", 0) != null } catch (e: Exception) { false }
    }

    // Background request through the signer's content provider. Null: the user must decide first (use signerIntent).
    AsyncFunction("signerQuery") { pkg: String, type: String, content: String, pubkey: String?, currentUser: String? ->
      val ctx = appContext.reactContext ?: return@AsyncFunction null
      val uri = Uri.parse("content://$pkg.${type.uppercase()}")
      val cursor = try {
        ctx.contentResolver.query(uri, arrayOf(content, pubkey ?: "", currentUser ?: ""), null, null, null)
      } catch (e: Exception) {
        null
      } ?: return@AsyncFunction null
      cursor.use { c ->
        if (c.getColumnIndex("rejected") >= 0) return@AsyncFunction mapOf("rejected" to true)
        if (!c.moveToFirst()) return@AsyncFunction null
        val out = mutableMapOf<String, Any>()
        for (name in listOf("result", "signature", "event")) {
          val i = c.getColumnIndex(name)
          if (i >= 0) c.getString(i)?.let { out[name] = it }
        }
        if (out.isEmpty()) null else out
      }
    }

    // The signer's approval screen (also the login: type get_public_key).
    AsyncFunction("signerIntent") { pkg: String, type: String, content: String, extras: Map<String, String>, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.reject("ERR_ACTIVITY", "No activity", null)
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("nostrsigner:$content"))
      if (pkg.isNotEmpty()) intent.`package` = pkg
      intent.putExtra("type", type)
      for ((k, v) in extras) intent.putExtra(k, v)
      intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      val code = nextCode.getAndIncrement() and 0xFFFF
      waiting[code] = promise
      try {
        activity.startActivityForResult(intent, code)
      } catch (e: Exception) {
        waiting.remove(code)
        promise.reject("ERR_SIGNER", e.message ?: "Signer app not found", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      val promise = waiting.remove(payload.requestCode) ?: return@OnActivityResult
      val data = payload.data
      if (payload.resultCode != Activity.RESULT_OK || data == null) {
        promise.resolve(mapOf("rejected" to true))
        return@OnActivityResult
      }
      if (data.getBooleanExtra("rejected", false)) {
        promise.resolve(mapOf("rejected" to true))
        return@OnActivityResult
      }
      val out = mutableMapOf<String, Any>()
      for (name in listOf("result", "signature", "event", "package")) {
        data.getStringExtra(name)?.let { out[name] = it }
      }
      promise.resolve(out)
    }
  }
}

private fun ByteArray.toHex(): String {
  val chars = "0123456789abcdef"
  val out = StringBuilder(size * 2)
  for (b in this) {
    val v = b.toInt() and 0xFF
    out.append(chars[v ushr 4]).append(chars[v and 0x0F])
  }
  return out.toString()
}

private fun String.hexToBytes(): ByteArray {
  require(length % 2 == 0) { "odd hex" }
  return ByteArray(length / 2) { i -> ((Character.digit(this[i * 2], 16) shl 4) + Character.digit(this[i * 2 + 1], 16)).toByte() }
}
