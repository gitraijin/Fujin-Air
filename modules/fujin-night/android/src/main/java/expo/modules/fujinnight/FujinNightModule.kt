package expo.modules.fujinnight

import android.app.Activity
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inspector.WindowInspector
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * Red night mode: every window of the app (also dialogs) is drawn through a
 * color matrix that leaves only the red channel, so the green and blue
 * subpixels stay off, pictures and emojis included. `level` dims through the
 * pixel values; `hold` keeps the panel at full brightness meanwhile, because
 * OLED panels dim by switching on and off (PWM), most of all at low levels.
 *
 * Not reached: other apps' windows (keyboard, system bars) and SurfaceViews.
 */
class FujinNightModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var on = false
  private var level = 1f
  private var hold = false
  private var activityRef = WeakReference<Activity>(null)

  /** Roots that carry the filter, with their focus listener. */
  private val roots = WeakHashMap<View, ViewTreeObserver.OnWindowFocusChangeListener>()

  override fun definition() = ModuleDefinition {
    Name("FujinNight")

    Function("apply") { enabled: Boolean, brightness: Double, holdPanel: Boolean ->
      main.post {
        on = enabled
        level = brightness.toFloat().coerceIn(0.05f, 1f)
        hold = holdPanel
        refresh()
      }
    }

    OnActivityEntersForeground { main.post { if (on) refresh() } }

    OnDestroy {
      main.post {
        on = false
        refresh()
      }
    }
  }

  private fun refresh() {
    val activity = appContext.currentActivity ?: activityRef.get() ?: return
    activityRef = WeakReference(activity)
    activity.window.let { w ->
      val wanted = if (on && hold) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
      if (w.attributes.screenBrightness != wanted) w.attributes = w.attributes.apply { screenBrightness = wanted }
    }
    if (on) filterAll() else clearAll()
  }

  private fun windows(): List<View> {
    val decor = activityRef.get()?.window?.decorView
    val all = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WindowInspector.getGlobalWindowViews() else emptyList()
    return if (decor == null || decor in all) all else all + decor
  }

  private fun filterAll() {
    val paint = Paint().apply { colorFilter = ColorMatrixColorFilter(matrix(level)) }
    for (root in windows()) {
      root.setLayerType(View.LAYER_TYPE_HARDWARE, paint)
      if (!isMainWindow(root)) statusBar(root, false)
      if (root in roots) continue
      // A dialog that opens takes the focus from the window below: look for new windows then.
      val listener = ViewTreeObserver.OnWindowFocusChangeListener { if (on) filterAll() }
      root.viewTreeObserver.addOnWindowFocusChangeListener(listener)
      roots[root] = listener
    }
  }

  private fun clearAll() {
    for ((root, listener) in roots.entries.map { it.key to it.value }) {
      root.setLayerType(View.LAYER_TYPE_NONE, null)
      if (!isMainWindow(root)) statusBar(root, true)
      if (root.viewTreeObserver.isAlive) root.viewTreeObserver.removeOnWindowFocusChangeListener(listener)
    }
    roots.clear()
  }

  private fun isMainWindow(root: View) = root === activityRef.get()?.window?.decorView

  /** A dialog brings the status bar back; the main window's bar is React Native's. */
  private fun statusBar(root: View, visible: Boolean) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val controller = root.windowInsetsController ?: return
    if (visible) controller.show(WindowInsets.Type.statusBars()) else controller.hide(WindowInsets.Type.statusBars())
  }

  /** Red out = mostly red in, plus some green and blue so nothing vanishes; green and blue out = 0. */
  private fun matrix(k: Float) = ColorMatrix(
    floatArrayOf(
      0.80f * k, 0.17f * k, 0.03f * k, 0f, 0f,
      0f, 0f, 0f, 0f, 0f,
      0f, 0f, 0f, 0f, 0f,
      0f, 0f, 0f, 1f, 0f,
    ),
  )
}
