package expo.modules.fujinbackground

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.IBinder

/**
 * Foreground service with the ongoing "relays connected" notification. It does
 * no work itself: being in the foreground keeps the app process (and with it
 * the relay connections in JavaScript) alive while the app is in the
 * background, and puts the Fujin icon in the status bar.
 */
class KeepAliveService : Service() {
  companion object {
    const val CHANNEL_ID = "fujin_connection"
    const val NOTIFICATION_ID = 7071
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_DETAILS = "details"

    @Volatile var running = false
      private set

    fun ensureChannel(context: Context, name: String) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      // Default importance (silent): low-importance icons are often hidden from the status bar.
      val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_DEFAULT).apply {
        setSound(null, null)
        enableVibration(false)
        enableLights(false)
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }

    /** `details`: the expanded view (one relay per line); empty for none. */
    fun build(context: Context, title: String, text: String, details: String = ""): Notification {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      val open = launch?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      }
      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL_ID) else Notification.Builder(context)
      builder
        .setSmallIcon(R.drawable.ic_stat_fujin)
        .setContentTitle(title)
        .setContentText(text)
        .setColor(Color.parseColor("#9B4DFF"))
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setCategory(Notification.CATEGORY_SERVICE)
      if (open != null) builder.setContentIntent(open)
      if (details.isNotBlank()) builder.setStyle(Notification.BigTextStyle().bigText(details).setSummaryText(text))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      return builder.build()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Fujin Air"
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: ""
    val details = intent?.getStringExtra(EXTRA_DETAILS) ?: ""
    val notification = build(this, title, text, details)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    running = true
    // Without the app's JavaScript there is nothing to keep alive: no restart after the process died.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }
}
