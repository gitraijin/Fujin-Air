package expo.modules.fujinbackground

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.graphics.Color
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val KEEP_ALIVE_TASK = "FujinKeepAlive"

/**
 * Keeps Fujin Air connected in the background: a foreground service with an
 * ongoing notification (and the status bar icon), plus an endless headless JS
 * task, because React Native pauses all JavaScript timers (pings, reconnects,
 * the relay count) once the app is in the background unless a task runs.
 */
class FujinBackgroundModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context unavailable", null)

  @Volatile private var taskId: Int? = null

  private fun startKeepAliveTask() {
    val react = appContext.reactContext as? ReactContext ?: return
    UiThreadUtil.runOnUiThread {
      val tasks = HeadlessJsTaskContext.getInstance(react)
      val current = taskId
      if (current != null && tasks.isTaskRunning(current)) return@runOnUiThread
      taskId = try {
        tasks.startTask(HeadlessJsTaskConfig(KEEP_ALIVE_TASK, Arguments.createMap(), 0, true))
      } catch (e: Exception) {
        null
      }
    }
  }

  private fun stopKeepAliveTask() {
    val react = appContext.reactContext as? ReactContext ?: return
    val current = taskId ?: return
    taskId = null
    UiThreadUtil.runOnUiThread {
      val tasks = HeadlessJsTaskContext.getInstance(react)
      if (tasks.isTaskRunning(current)) tasks.finishTask(current)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FujinBackground")

    /** Starts (or refreshes) the service. Must be called while the app is in the foreground. */
    Function("start") { title: String, text: String, details: String, channelName: String ->
      val ctx = context
      KeepAliveService.ensureChannel(ctx, channelName)
      val intent = Intent(ctx, KeepAliveService::class.java)
        .putExtra(KeepAliveService.EXTRA_TITLE, title)
        .putExtra(KeepAliveService.EXTRA_TEXT, text)
        .putExtra(KeepAliveService.EXTRA_DETAILS, details)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(intent) else ctx.startService(intent)
      } catch (e: Exception) {
        throw CodedException("ERR_START", e.message ?: "Could not start the background service", e)
      }
      startKeepAliveTask()
      true
    }

    /** New text for the ongoing notification (no-op when the service is not running). */
    Function("update") { title: String, text: String, details: String ->
      if (!KeepAliveService.running) return@Function false
      val ctx = context
      ctx.getSystemService(NotificationManager::class.java)
        .notify(KeepAliveService.NOTIFICATION_ID, KeepAliveService.build(ctx, title, text, details))
      true
    }

    Function("stop") {
      val ctx = context
      ctx.stopService(Intent(ctx, KeepAliveService::class.java))
      stopKeepAliveTask()
    }

    Function("isRunning") { KeepAliveService.running }

    /**
     * A notification for one event (a private message, a reply, a zap): its own
     * channel per kind of event, so each can be silenced in the system settings
     * too. A tap opens `url` (a fujin:// link to the chat or note).
     */
    Function("notify") { id: Int, channelId: String, channelName: String, title: String, text: String, url: String ->
      val ctx = context
      val manager = ctx.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(channelId) == null) {
        manager.createNotificationChannel(NotificationChannel(channelId, channelName, NotificationManager.IMPORTANCE_HIGH))
      }
      val open = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        .setPackage(ctx.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      val pending = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(ctx, channelId) else Notification.Builder(ctx)
      builder
        .setSmallIcon(R.drawable.ic_stat_fujin)
        .setColor(Color.parseColor("#9B4DFF"))
        .setContentTitle(title)
        .setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text))
        .setAutoCancel(true)
        .setContentIntent(pending)
        .setCategory(if (channelId.startsWith("fujin_dm")) Notification.CATEGORY_MESSAGE else Notification.CATEGORY_SOCIAL)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
      manager.notify(id, builder.build())
      true
    }

    Function("cancel") { id: Int ->
      context.getSystemService(NotificationManager::class.java).cancel(id)
    }

    Function("notificationsEnabled") {
      context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    }

    Function("isIgnoringBatteryOptimizations") {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      power.isIgnoringBatteryOptimizations(context.packageName)
    }

    /** Asks the system to let Fujin Air stay connected (battery optimization off). */
    @SuppressLint("BatteryLife")
    Function("requestIgnoreBatteryOptimizations") {
      val ctx = context
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        ctx.startActivity(intent)
      } catch (e: Exception) {
        // Some systems lack the dialog: open the list instead.
        ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }
}
