package expo.modules.waveglass

import kotlin.math.max
import kotlin.math.pow

/**
 * What a press looks like: the sink and dim JS drew with Reanimated before #1610, unchanged.
 * A press eases towards its target over [DURATION_MS] (Wave's `TAP_ANIMATION_MS`) on
 * Reanimated's `Easing.out(Easing.exp)`, starting from wherever it is.
 */
object PressLook {
  const val DURATION_MS = 140L

  /** How much a full press dims: opacity 1 − 0.35. */
  private const val DIM = 0.35f

  /** `Easing.out(Easing.exp)`: 1 − 2^(−10 t), landing on exactly 1 as `withTiming` does. */
  fun ease(t: Float): Float =
    when {
      t <= 0f -> 0f
      t >= 1f -> 1f
      else -> 1f - 2f.pow(-10f * t)
    }

  /** A value [progress] of the way through its ease from [from] to [to]. */
  fun at(from: Float, to: Float, progress: Float): Float =
    if (progress >= 1f) to else from + (to - from) * ease(progress)

  /** Pressed and highlighted look the same: the deeper of the two shows. */
  fun amount(pressed: Float, lit: Float): Float = max(pressed, lit)

  fun scale(amount: Float, depth: Float, reduceMotion: Boolean): Float =
    if (reduceMotion) 1f else 1f - amount * depth

  fun alpha(amount: Float): Float = 1f - amount * DIM
}
