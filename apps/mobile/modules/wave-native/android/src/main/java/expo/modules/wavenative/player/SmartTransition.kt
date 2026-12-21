package expo.modules.wavenative.player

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
)

/** Mirrors Core's smartTransition when no timing analysis is available. */
fun smartTransition(a: DiscTrack?, b: DiscTrack?, durationMs: Long, beats: Int): TransitionPlan {
  val sameDisc = a != null && b != null && a.albumId == b.albumId &&
    (a.discNumber ?: 1) == (b.discNumber ?: 1) &&
    a.trackNumber != null && a.trackNumber > 0 && b.trackNumber == a.trackNumber + 1
  val offset = if (sameDisc) 0 else beats.coerceIn(-3, 3)
  val overlap = (-500L * offset).coerceIn(0L, durationMs / 2)
  val pause = (500L * offset).coerceAtLeast(0L)
  val signed = if (offset >= 0) "+$offset" else offset.toString()
  val rule = if (sameDisc) "gapless: same disc" else "plain: no beat analysis (0.5 s per beat, $signed)"
  return TransitionPlan(rule, sameDisc, durationMs - overlap + pause, 0, overlap, overlap, pause)
}
