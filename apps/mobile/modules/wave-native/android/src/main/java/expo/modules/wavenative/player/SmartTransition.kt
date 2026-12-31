package expo.modules.wavenative.player

import expo.modules.wavenative.normalize.BeatEdge
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/** Library identity survives queue edits, Android Auto and cold resumption. */
data class DiscTrack(val albumId: Int, val discNumber: Int?, val trackNumber: Int?)

/** A beat in the incoming song's own time, and how far apart its beats are. */
data class MixBeat(val atMs: Double, val periodMs: Double) {
  /** How long after [positionMs] of the incoming song the next beat falls. */
  fun inMs(positionMs: Long): Double = (atMs - positionMs).mod(periodMs)
}

/** Start on the outgoing timeline, source position and the two equal-power ramps. */
data class TransitionPlan(
  val rule: String,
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
  /** The outgoing song's beat; 0 without a beat join. */
  val beatMs: Double = 0.0,
  /** The beat heard through the overlap, for the cover: joined on it or not. */
  val mixBeat: MixBeat? = null,
) {
  fun timed(duration: Long) = onBeat || trimMs > 0 || tailEndMs < duration

  /** The same join started from [atMs] on: on the same beat over a shorter muted run, or else as
   * few whole beats later as it takes. Null once the outgoing song is over before its overlap. */
  fun laterFrom(atMs: Long): TransitionPlan? {
    val runway = audibleAtMs - startAtMs
    val beats = ceil((atMs + min(runway, MIN_RUNWAY_MS) - audibleAtMs) / beatMs).toInt().coerceAtLeast(0)
    val shift = (beats * beatMs).roundToLong()
    val audible = audibleAtMs + shift
    val start = max(atMs, audible - runway)
    val end = min(endMs + shift, tailEndMs)
    // Only a join with a pause of its own may leave a silence.
    if (beats > 0 && pauseMs == 0L && (audible > tailEndMs || fadeOutMs > 0 && end <= audible)) return null
    val fade = min(fadeOutMs, max(0L, end - audible))
    return copy(rule = rule + if (beats == 0) ", second try" else ", second try $beats beat${if (beats > 1) "s" else ""} later",
      startAtMs = start, startFromMs = startFromMs + runway - (audible - start),
      audibleAtMs = audible, endMs = end, fadeInMs = fade, fadeOutMs = fade)
  }

  /** No further phase correction after losing the clock. Open at the trim
   * itself and let the existing decks make a plain join. */
  fun plain(reason: String): TransitionPlan {
    val distance = plainJoinMs(offset)
    val fade = min(tailEndMs / 2, max(0L, -distance))
    val pause = max(0L, distance)
    val at = tailEndMs - fade + pause
    return copy(rule = plainRule(reason, offset), onBeat = false,
      startAtMs = at, startFromMs = trimMs, audibleAtMs = at, endMs = tailEndMs,
      fadeInMs = fade, fadeOutMs = fade, pauseMs = pause)
  }
}

/** Core's plainJoinMs: without a shared beat, the slider moves a two-second overlap by whole seconds. */
internal fun plainJoinMs(offset: Int) = offset * 1000L - 2000L

private fun plainRule(reason: String, offset: Int): String {
  val distance = plainJoinMs(offset)
  val join = when {
    distance < 0 -> "${-distance / 1000} s overlap"
    distance > 0 -> "${distance / 1000} s pause"
    else -> "back to back"
  }
  return "plain: $reason ($join, ${if (offset >= 0) "+$offset" else offset})"
}

/** The shortest silence worth running muted: a player's first timing comes 100 to 200 ms after it starts. */
private const val MIN_RUNWAY_MS = 400L

private const val MAX_TEMPO_DIFFERENCE = .15

private fun compatible(a: Double, b: Double): Boolean {
  val ratio = max(a, b) / min(a, b)
  return ratio <= 1 + MAX_TEMPO_DIFFERENCE || max(2 / ratio, ratio / 2) <= 1 + MAX_TEMPO_DIFFERENCE
}

private fun BeatEdge.clear() = confidence >= .75 && periodMs != null && periodMs in 250.0..1000.0 &&
  beatMs != null && beatMs.isFinite() && beatMs >= 0

/** Mirrors Core's smartTransition. Both times from BeatMeter are already in player time. */
internal fun smartTransition(
  durationMs: Long, beats: Int,
  tail: BeatEdge? = null, head: BeatEdge? = null,
): TransitionPlan {
  val offset = beats.coerceIn(-3, 3)
  val duration = durationMs.toDouble()
  val end = (tail?.trimMs ?: duration).coerceIn(0.0, duration)
  val pulses = tail != null && head != null && tail.clear() && head.clear() &&
    tail.beatMs!! <= end && head.beatMs!! >= (head.trimMs ?: 0.0)
  val beat = pulses && compatible(tail.periodMs!!, head.periodMs!!)
  val anchor = if (beat) tail.beatMs + tail.periodMs else end
  // What sounds before the first beat (a pickup) is heard, over the outgoing song's last beat.
  val pickup = if (beat) head.beatMs - (head.trimMs ?: head.beatMs) else 0.0
  val distance = when {
    beat -> (tail.periodMs * offset - pickup).roundToLong()
    else -> plainJoinMs(offset)
  }
  val overlap = (-distance).coerceIn(0L, anchor.toLong() / 2)
  val pause = distance.coerceAtLeast(0L)
  val target = anchor.roundToLong() - overlap + pause
  val trim = head?.trimMs?.roundToLong() ?: 0L
  // Known silence runs muted before a beat join, to line the players up. Too little gives no
  // reading in time, and a plain join needs none.
  val from = if (beat && trim >= MIN_RUNWAY_MS) maxOf(0L, trim - 2000L, trim - target) else trim
  // Next to the join, so inside the seconds the beat was measured over.
  val mixBeat = when {
    head != null && head.clear() -> MixBeat(head.beatMs!!, head.periodMs!!)
    tail != null && tail.clear() -> MixBeat(tail.beatMs!! - target + trim, tail.periodMs!!)
    else -> null
  }
  val signed = if (offset >= 0) "+$offset" else offset.toString()
  val rule = when {
    beat -> String.format(Locale.ROOT, "beat join (%s, %.0f\u2192%.0f BPM, conf %.2f)",
      signed, 60000 / tail.periodMs, 60000 / head.periodMs, min(tail.confidence, head.confidence))
    else -> {
      val reason = when {
        tail == null || head == null -> "analysis not ready"
        !pulses -> "no clear beat"
        else -> "tempos too far apart"
      }
      plainRule(reason, offset)
    }
  }
  return TransitionPlan(rule, target - (trim - from), from, overlap, overlap, pause,
    target, min(anchor, end).roundToLong(), beat, trim, end.roundToLong(), offset, if (beat) tail.periodMs else 0.0, mixBeat)
}
