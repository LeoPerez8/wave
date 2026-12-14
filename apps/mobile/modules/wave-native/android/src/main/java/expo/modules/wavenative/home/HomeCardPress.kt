package expo.modules.wavenative.home

import expo.modules.wavenative.playlists.PlaylistHold

internal enum class HomePressAction { TAP, HOLD }

/** Both timer and finger-up compete for the same revision-bound press. */
internal class HomeCardPress(private val slop: Int) {
  private val hold = PlaylistHold()
  private var canHold = false
  private var x = 0f
  private var y = 0f

  fun down(revision: Long, at: Long, delay: Long?, x: Float, y: Float) {
    this.x = x
    this.y = y
    canHold = delay != null
    hold.start(revision, at, delay ?: 0L)
  }

  fun move(toX: Float, toY: Float): Boolean {
    val dx = toX - x
    val dy = toY - y
    if (dx * dx + dy * dy <= slop * slop) return true
    cancel()
    return false
  }

  fun cancel() = hold.cancel()

  fun timeout(revision: Long, now: Long): HomePressAction? =
    if (canHold && hold.expire(revision, now) != null) HomePressAction.HOLD else null

  fun up(revision: Long, at: Long): HomePressAction? =
    timeout(revision, at) ?: if (hold.release(revision)) HomePressAction.TAP else null
}
