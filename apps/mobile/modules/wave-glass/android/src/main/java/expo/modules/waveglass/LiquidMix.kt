package expo.modules.waveglass

import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * The cover's turn over a crossfade: it gathers at the edge, creeps in on each beat, then crosses
 * the rest and ends on a beat. The owner's approved study at 2 s ("Junta e vira na batida"): a
 * longer mix still takes 2 s, a shorter one fits its own length. Times are ms since the mix began.
 */
internal class LiquidMix private constructor(
  spanMs: Double,
  private val lateMs: Double,
  beatInMs: Double?,
  periodMs: Double?,
) {
  private val pace = spanMs / SPAN_MS
  private val crossMs = CROSS_MS * pace

  /** When the next cover is whole. */
  val endMs: Double

  /** Where the crossing begins, and each push before it: the start, then the beats. */
  private val goMs: Double
  private val pushes: List<Double>
  private val periodMs: Double
  private val gathered: Double

  init {
    val soonest = lateMs + crossMs
    val wanted = max(TURN * spanMs, soonest)
    fun landing(first: Double, period: Double): Double {
      val at = first + ((wanted - first) / period).roundToInt() * period
      return if (at < soonest) at + period else at
    }
    val measured = if (beatInMs != null && periodMs != null && periodMs > 0)
      landing(beatInMs, periodMs).takeIf { it <= spanMs } else null
    val first = if (measured == null) 0.0 else beatInMs!!
    this.periodMs = if (measured == null) STUDY_BEAT_MS * pace else periodMs!!
    endMs = measured ?: landing(first, this.periodMs)
    goMs = endMs - crossMs
    val beats = generateSequence(floor((lateMs - first) / this.periodMs) + 1) { it + 1 }
      .map { first + it * this.periodMs }
      .takeWhile { it < goMs }
    pushes = listOf(lateMs) + beats
    gathered = steps(goMs)
  }

  /** How much of the next cover shows, from 0 to 1. */
  fun amountAt(ms: Double): Float = when {
    ms <= lateMs -> 0f
    ms >= endMs -> 1f
    ms < goMs -> (EDGE * (steps(ms) / gathered).pow(CREEP)).toFloat()
    else -> (EDGE + (1 - EDGE) * ease((ms - goMs) / crossMs)).toFloat()
  }

  /** The speed the liquid's shape shows. */
  fun speedAt(ms: Double): Float {
    if (ms >= endMs) return 0f
    if (ms < goMs) return push(ms).toFloat()
    val k = (ms - goMs) / crossMs
    return ((1 - k) * (push(goMs) + 6 * k * (1 - EDGE))).toFloat()
  }

  private fun steps(ms: Double) = pushes.sumOf { ease((ms - it) / (STEP * periodMs)) }

  private fun push(ms: Double) = REST + BEAT_PUSH * pushes.maxOf {
    val x = (ms - it) / (PULSE_MS * pace)
    if (x <= 0) 0.0 else x * exp(1 - x)
  }

  companion object {
    private const val SPAN_MS = 2000.0
    private const val CROSS_MS = 550.0

    /** Where in the mix the beat it ends on is looked for. */
    private const val TURN = .64

    /** The study's 120 BPM, for a mix with no beat known. */
    private const val STUDY_BEAT_MS = 500.0

    /** How far it creeps before crossing, the curve it creeps on, and the part of a beat each step takes. */
    private const val EDGE = .34
    private const val CREEP = .6
    private const val STEP = .6

    private const val REST = .35
    private const val BEAT_PUSH = 1.7
    private const val PULSE_MS = 90.0

    /**
     * The turn for a mix of [lengthMs] first drawn [lateMs] into it. [beatInMs] is when a beat falls
     * and [periodMs] how far apart they are, null when none is known. Null leaves the change to the
     * ordinary liquid: a mix shorter than [ordinaryMs], or one already half gone.
     */
    fun of(lengthMs: Double, lateMs: Double, beatInMs: Double?, periodMs: Double?, ordinaryMs: Int): LiquidMix? {
      val span = min(lengthMs, SPAN_MS)
      val late = max(0.0, lateMs)
      if (span < ordinaryMs || late > span / 2) return null
      return LiquidMix(span, late, beatInMs, periodMs)
    }

    private fun ease(x: Double): Double {
      val t = x.coerceIn(0.0, 1.0)
      return t * t * (3 - 2 * t)
    }
  }
}
