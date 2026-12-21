package expo.modules.wavenative.player

import expo.modules.wavenative.normalize.BeatEdge
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/** Library identity survives queue edits, Android Auto and cold resumption. */
data class DiscTrack(val albumId: Int, val discNumber: Int?, val trackNumber: Int?)

/** Start on the outgoing timeline, source position and the two equal-power ramps. */
data class TransitionPlan(
  val rule: String,
  val sameDisc: Boolean,
  val startAtMs: Long,
  val startFromMs: Long,
  val fadeInMs: Long,
  val fadeOutMs: Long,
  val pauseMs: Long,
  val audibleAtMs: Long,
  val endMs: Long,
  val onBeat: Boolean,
  val trimMs: Long,
  val tailEndMs: Long,
  val offset: Int,
) {
  fun timed(duration: Long) = onBeat || trimMs > 0 || tailEndMs < duration

  /** No further phase correction after losing the clock. Open at the trim
   * itself and let the existing decks make a plain join. */
  fun plain(reason: String): TransitionPlan {
    val fade = min(tailEndMs / 2, max(0L, -offset * 500L))
    val pause = max(0L, offset * 500L)
    val at = tailEndMs - fade + pause
    val signed = if (offset >= 0) "+$offset" else offset.toString()
    return copy(rule = "plain: $reason (0.5 s per beat, $signed)", onBeat = false,
      startAtMs = at, startFromMs = trimMs, audibleAtMs = at, endMs = tailEndMs,
      fadeInMs = fade, fadeOutMs = fade, pauseMs = pause)
  }
}

private const val MAX_TEMPO_DIFFERENCE = .15

private fun compatible(a: Double, b: Double): Boolean {
  val ratio = max(a, b) / min(a, b)
  return ratio <= 1 + MAX_TEMPO_DIFFERENCE || max(2 / ratio, ratio / 2) <= 1 + MAX_TEMPO_DIFFERENCE
}

private fun BeatEdge.clear() = confidence >= .75 && periodMs != null && periodMs in 250.0..1000.0 &&
  beatMs != null && beatMs.isFinite() && beatMs >= 0

/** Mirrors Core's smartTransition. Both times from BeatMeter are already in player time. */
internal fun smartTransition(
  a: DiscTrack?, b: DiscTrack?, durationMs: Long, beats: Int,
  tail: BeatEdge? = null, head: BeatEdge? = null,
): TransitionPlan {
  val sameDisc = a != null && b != null && a.albumId == b.albumId &&
    (a.discNumber ?: 1) == (b.discNumber ?: 1) &&
    a.trackNumber != null && a.trackNumber > 0 && b.trackNumber == a.trackNumber + 1
  val offset = if (sameDisc) 0 else beats.coerceIn(-3, 3)
  val duration = durationMs.toDouble()
  val end = if (sameDisc) duration else (tail?.trimMs ?: duration).coerceIn(0.0, duration)
  val pulses = tail != null && head != null && tail.clear() && head.clear() &&
    tail.beatMs!! <= end && head.beatMs!! >= (head.trimMs ?: 0.0)
  val beat = !sameDisc && pulses && compatible(tail!!.periodMs!!, head!!.periodMs!!)
  val period = if (beat) tail!!.periodMs!! else 500.0
  val anchor = if (beat) tail!!.beatMs!! + period else end
  val distance = (period * offset).roundToLong()
  val overlap = (-distance).coerceIn(0L, anchor.toLong() / 2)
  val pause = distance.coerceAtLeast(0L)
  val target = anchor.roundToLong() - overlap + pause
  val trim = if (sameDisc) 0L else head?.trimMs?.roundToLong() ?: 0L
  val source = if (beat) head!!.beatMs!!.roundToLong() else trim
  val from = maxOf(0L, trim - 2000L, source - target)
  val signed = if (offset >= 0) "+$offset" else offset.toString()
  val rule = when {
    sameDisc -> "gapless: same disc"
    beat -> String.format(Locale.ROOT, "beat join (%s, %.0f\u2192%.0f BPM, conf %.2f)",
      signed, 60000 / period, 60000 / head!!.periodMs!!, min(tail!!.confidence, head.confidence))
    else -> {
      val reason = when {
        tail == null || head == null -> "analysis not ready"
        !pulses -> "no clear beat"
        else -> "tempos too far apart"
      }
      "plain: $reason (0.5 s per beat, $signed)"
    }
  }
  return TransitionPlan(rule, sameDisc, target - (source - from), from, overlap, overlap, pause,
    target, min(anchor, end).roundToLong(), beat, trim, end.roundToLong(), offset)
}
