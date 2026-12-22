package expo.modules.fujinpull

import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.ScrollView
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs

/**
 * Takes over a touch once it clearly pulls down while the list inside is at
 * its top, and reports the distance. Everything else stays with the list.
 */
class FujinPullView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPull by EventDispatcher<Map<String, Any>>()
  private val onRelease by EventDispatcher<Map<String, Any>>()

  var active = true

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val density = context.resources.displayMetrics.density
  private var downX = 0f
  private var downY = 0f
  private var startY = 0f
  private var canPull = false
  private var pulling = false

  override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
    when (ev.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = ev.x
        downY = ev.y
        pulling = false
        canPull = active && list(this)?.canScrollVertically(-1) == false
      }
      // Two fingers: a zoom, not a pull.
      MotionEvent.ACTION_POINTER_DOWN -> canPull = false
      MotionEvent.ACTION_MOVE -> if (canPull) {
        val dx = ev.x - downX
        val dy = ev.y - downY
        if (dy < -slop || abs(dx) > slop && abs(dx) > abs(dy)) {
          canPull = false
        } else if (dy > slop) {
          pulling = true
          startY = ev.y
          // Presses in the list end here, so letting go opens nothing.
          NativeGestureUtil.notifyNativeGestureStarted(this, ev)
          parent?.requestDisallowInterceptTouchEvent(true)
          return true
        }
      }
    }
    return false
  }

  override fun onTouchEvent(ev: MotionEvent): Boolean {
    if (!pulling) return super.onTouchEvent(ev)
    when (ev.actionMasked) {
      MotionEvent.ACTION_MOVE -> onPull(mapOf("distance" to distance(ev)))
      MotionEvent.ACTION_UP -> end(ev, distance(ev))
      MotionEvent.ACTION_CANCEL -> end(ev, 0f)
    }
    return true
  }

  private fun distance(ev: MotionEvent): Float = maxOf(0f, ev.y - startY) / density

  private fun end(ev: MotionEvent, distance: Float) {
    pulling = false
    NativeGestureUtil.notifyNativeGestureEnded(this, ev)
    onRelease(mapOf("distance" to distance))
  }

  /** The list: the first vertical scroll view inside. */
  private fun list(group: ViewGroup): View? {
    for (i in 0 until group.childCount) {
      val child = group.getChildAt(i)
      if (child is ScrollView) return child
      if (child is ViewGroup) list(child)?.let { return it }
    }
    return null
  }
}
