package expo.modules.wavenative.launch

import kotlin.math.PI
import kotlin.math.cos

/** The logo on the splash: its centre in the window, and one dp of its own (of 288 across), in px. */
internal data class SplashLogo(val centreX: Float, val centreY: Float, val dp: Float) {
  companion object {
    /** The splash icon's side, in its own dp (Core's `LAUNCH_LOGO.size`). */
    const val ICON_DP = 288f
    /** Android's icon view is 192 dp, or 160 on a background of its own; one this large isn't its. */
    private const val LARGEST_VIEW_DP = 240f

    /**
     * From the splash's icon view, in px. From Android 12 to 16 the splash draws the icon as an
     * adaptive icon's layer, [drawn] times as large as the view and masked by it, so the view's
     * size alone reads as a smaller logo. Null for a view that isn't Android's, whose scale isn't
     * known.
     */
    fun of(left: Int, top: Int, width: Int, height: Int, density: Float, drawn: Float): SplashLogo? {
      if (width <= 0 || width != height || width > LARGEST_VIEW_DP * density) return null
      return SplashLogo(left + width / 2f, top + height / 2f, width * drawn / ICON_DP)
    }
  }
}

/** The mini player's pill in the window, in px. */
internal data class PillBox(val left: Float, val top: Float, val width: Float, val height: Float)

/**
 * Where the lines are going: the pill's box, and the last one it had once it is gone. A view out of
 * the window answers 0, 0 for its place, and one React Native reuses answers for another.
 */
internal class LandingBox(private var last: PillBox) {
  fun follow(inSight: Boolean, read: () -> PillBox): PillBox {
    if (inSight) last = read()
    return last
  }
}

/**
 * The two lines at one moment, in px: each runs [half] either side of [centreX], [gap] above and
 * below [centreY], as a wave [amplitude] high slid [flow] logo units to the left.
 */
internal data class WaveLines(
  val centreX: Float,
  val centreY: Float,
  val half: Float,
  val gap: Float,
  val amplitude: Float,
  val flow: Float,
  val stroke: Float,
) {
  /** Both lines are one straight bar: drawn once, or its fade would show the overlap. */
  val joined: Boolean get() = gap == 0f && amplitude == 0f

  /** A line's height [along] it, -1 at its left end and 1 at its right. */
  fun y(top: Boolean, along: Float): Float {
    val crest = if (top) OpeningWave.CREST_TOP else OpeningWave.CREST_BOTTOM
    val turn = 2 * PI * (along - crest + flow) / OpeningWave.PERIOD
    return centreY + (if (top) -gap else gap) - amplitude * cos(turn).toFloat()
  }
}

/**
 * The opening's motion (#3325): the splash logo's two lines go down over Home, join, straighten and
 * thicken into the mini player. Everything is a function of its progress from 0 to 1, so a late
 * frame lands where it should be. `launchLogoExit.test.ts` keeps the logo's numbers in step with
 * Core's `LOGO_WAVES`.
 */
internal object OpeningWave {
  /** Core's `MOTION_MS.openingWave`. */
  const val DURATION_MS = 620L

  /** The logo's shape, in its own units, and how many splash dp one is. */
  const val STROKE = 0.2f
  const val AMPLITUDE = 0.18f
  const val PERIOD = 1.6f
  const val GAP = 0.25f
  const val CREST_TOP = -0.6f
  const val CREST_BOTTOM = -0.76f
  const val LOGO_SCALE = 67.31f
  /** The splash's sweep, one [PERIOD] long, and when Android 12 stops it on the still logo. */
  const val CYCLE_MS = 1_500L
  const val ANDROID_12_MOTION_MS = 10_000L

  /** The splash's ground is gone by here. */
  const val VEIL_ENDS = 0.4f
  /** The bar covers the pill whole from here on, so the pill can show under it unseen. */
  const val LANDS = 0.8f

  private const val THIN_STROKE_DP = 5f
  /** How far the lines flow on the way, in logo units. */
  private const val FLOWS = 1.1f

  fun veil(progress: Float): Float = 1 - part(progress, 0f, VEIL_ENDS)

  /** How far the lines' colours are on the way to the pill's. */
  fun tint(progress: Float): Float = part(progress, 0.5f, 0.68f)

  fun barAlpha(progress: Float): Float = 1 - part(progress, LANDS, 1f)

  fun lines(progress: Float, logo: SplashLogo, pill: PillBox, sweep: Float): WaveLines {
    val fall = part(progress, 0.04f, 0.72f).let { it * it * (3 - 2 * it) }
    val flat = eased(progress, 0.25f, 0.72f)
    val scale = LOGO_SCALE * logo.dp
    val thin = between(STROKE * scale, THIN_STROKE_DP * logo.dp, flat)
    return WaveLines(
      centreX = between(logo.centreX, pill.left + pill.width / 2, fall),
      centreY = between(logo.centreY, pill.top + pill.height / 2, fall),
      half = between(scale, (pill.width - pill.height) / 2, eased(progress, 0.3f, LANDS)),
      gap = GAP * scale * (1 - eased(progress, 0.35f, 0.74f)),
      amplitude = AMPLITUDE * scale * (1 - flat),
      flow = sweep * PERIOD + progress * FLOWS,
      stroke = between(thin, pill.height, eased(progress, 0.5f, LANDS)),
    )
  }

  /**
   * How far through its sweep the splash's logo is [elapsedMs] after it started moving. The sweep
   * follows Android's animator [scale], and stands still once Android 12 has stopped it.
   */
  fun sweep(elapsedMs: Long, scale: Float, stops: Boolean): Float {
    val cycle = CYCLE_MS * scale
    if (elapsedMs <= 0 || cycle <= 0 || (stops && elapsedMs >= ANDROID_12_MOTION_MS)) return 0f
    return elapsedMs % cycle / cycle
  }

  private fun between(from: Float, to: Float, at: Float): Float =
    if (at >= 1f) to else from + (to - from) * at

  private fun part(progress: Float, from: Float, to: Float): Float =
    ((progress - from) / (to - from)).coerceIn(0f, 1f)

  /** Cubic, eased in and out. */
  private fun eased(progress: Float, from: Float, to: Float): Float {
    val t = part(progress, from, to)
    if (t < 0.5f) return 4 * t * t * t
    val left = 2 - 2 * t
    return 1 - left * left * left / 2
  }
}
