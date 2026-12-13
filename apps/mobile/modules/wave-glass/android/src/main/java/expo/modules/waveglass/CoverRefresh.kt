package expo.modules.waveglass

/** The first cover or glass pre-draw in a frame checks visibility for all of them. */
internal class CoverRefresh(private val refresh: () -> Unit) {
  private var lastFrameMs = Long.MIN_VALUE

  fun beforeDraw(frameTimeMs: Long) {
    if (frameTimeMs == lastFrameMs) return
    lastFrameMs = frameTimeMs
    refresh()
  }
}
