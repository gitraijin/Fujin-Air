package expo.modules.fujinpull

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FujinPullModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FujinPull")

    View(FujinPullView::class) {
      Events("onPull", "onRelease")
      Prop("active") { view: FujinPullView, active: Boolean -> view.active = active }
      Prop("inverted") { view: FujinPullView, inverted: Boolean -> view.inverted = inverted }
    }
  }
}
