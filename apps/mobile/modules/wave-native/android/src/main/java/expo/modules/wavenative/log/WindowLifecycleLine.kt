package expo.modules.wavenative.log

/** A privacy-safe snapshot of the Activity window's outermost view at a lifecycle boundary. */
internal data class WindowLifecycleState(
  val decorAttached: Boolean,
  val decorVisible: Boolean,
  val decorWidth: Int,
  val decorHeight: Int,
  val contentAttached: Boolean,
  val contentVisible: Boolean,
  val contentWidth: Int,
  val contentHeight: Int,
  val contentChildren: Int,
  val hasWindowFocus: Boolean,
)

/** Kept small and free of route, intent, and content so it can safely be written to the app log. */
internal fun windowLifecycleLine(event: String, state: WindowLifecycleState): String =
  "$event decor(attached=${state.decorAttached}, visible=${state.decorVisible}, " +
    "size=${state.decorWidth}x${state.decorHeight}) content(attached=${state.contentAttached}, " +
    "visible=${state.contentVisible}, size=${state.contentWidth}x${state.contentHeight}, " +
    "children=${state.contentChildren}) focus=${state.hasWindowFocus}"
