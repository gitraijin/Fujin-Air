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
 * its top, and reports the distance. An inverted list (a chat) can also be
 * pulled up at its bottom, where the newest is; that distance is negative.
 * Everything else stays with the list.
 */
class FujinPullView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPull by EventDispatcher<Map<String, Any>>()
  private val onRelease by EventDispatcher<Map<String, Any>>()

  var active = true
  var inverted = false

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val density = context.resources.displayMetrics.density
  private var downX = 0f
  private var downY = 0f
  private var startY = 0f
  private var canPullDown = false
  private var canPullUp = false
  private var direction = 1
  private var pulling = false

  override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
    when (ev.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = ev.x
        downY = ev.y
        pulling = false
        val list = if (active) list(this) else null
        // React Native turns an inverted list upside down: its end is on top.
        canPullDown = list?.canScrollVertically(if (inverted) 1 else -1) == false
        canPullUp = inverted && list?.canScrollVertically(-1) == false
      }
      // Two fingers: a zoom, not a pull.
      MotionEvent.ACTION_POINTER_DOWN -> stay()
      MotionEvent.ACTION_MOVE -> if (canPullDown || canPullUp) {
        val dx = ev.x - downX
        val dy = ev.y - downY
        if (abs(dx) > slop && abs(dx) > abs(dy) || dy < -slop && !canPullUp || dy > slop && !canPullDown) {
          stay()
        } else if (abs(dy) > slop) {
          direction = if (dy > 0) 1 else -1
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

  /** This touch belongs to the list. */
  private fun stay() {
    canPullDown = false
    canPullUp = false
  }

  private fun distance(ev: MotionEvent): Float = direction * maxOf(0f, direction * (ev.y - startY)) / density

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
