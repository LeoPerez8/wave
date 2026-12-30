package expo.modules.wavenative

import kotlin.math.abs

/** A Look's card in the window, with its corner [radius]: where a reveal grows from and goes back to. */
internal data class RevealCard(
  val left: Float,
  val top: Float,
  val right: Float,
  val bottom: Float,
  val radius: Float,
) {
  val width get() = right - left
  val height get() = bottom - top

  fun scaled(by: Float) = RevealCard(left * by, top * by, right * by, bottom * by, radius * by)

  /** The card on its way to a window [windowWidth] by [windowHeight]: itself at 0, all of it at 1. */
  fun grown(at: Float, windowWidth: Float, windowHeight: Float): RevealCard {
    fun between(from: Float, to: Float) = from + (to - from) * at
    return RevealCard(
      between(left, 0f),
      between(top, 0f),
      between(right, windowWidth),
      between(bottom, windowHeight),
      between(radius, 0f),
    )
  }

  /** The same card, give or take the press that sinks it. */
  fun near(other: RevealCard, slop: Float) =
    abs(left - other.left) <= slop && abs(top - other.top) <= slop &&
      abs(right - other.right) <= slop && abs(bottom - other.bottom) <= slop

  companion object {
    private const val FADES_FROM = 0.35f
    private const val FADES_TO = 0.55f

    /** The card's own picture gives way to the app inside it on the way out, and comes back on the way home. */
    fun pictureAlpha(at: Float) = 1f - ((at - FADES_FROM) / (FADES_TO - FADES_FROM)).coerceIn(0f, 1f)
  }
}
