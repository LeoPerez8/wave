package expo.modules.wavenative.player

import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** A player as [Crossfade] drives it. */
interface CrossfadeDeck {
  val output: OutputStamp?
  fun adjustSpeed(speed: Float)
  val positionMs: Long
  val isPlaying: Boolean

  /** Whether it played its song to the end. */
  val ended: Boolean

  /** Whether it has its song's start buffered, ready to sound at once. */
  val ready: Boolean

  /** Whether it's loading more of its song before it can go on. */
  val buffering: Boolean

  fun setVolume(volume: Float)

  fun setPlaying(playing: Boolean)
}

/** What [Crossfade] needs from [PlaybackService]. */
interface CrossfadeHost {
  /** The session's player: the queue, the notification, Auto. [promote] changes which player it is. */
  val main: CrossfadeDeck

  /** The current song's length, or null while it isn't known. */
  val mainDurationMs: Long?

  /** Whether the session's player is to play: play pressed, and nothing (a call) holding it back. */
  val mainWantsToPlay: Boolean

  /** Whether play is pressed on the session's player, whatever holds it back. */
  val mainPlayWhenReady: Boolean

  /** Whether the app paused the session's player while the song it moves to is searched. */
  val mainPausedForSearch: Boolean

  /**
   * Whether the current song, ending on its own, moves on to another one: there
   * is a next song and repeat one isn't on.
   */
  val movesOnNaturally: Boolean

  /** The entry the session's player is on (its media id), or null. */
  val currentKey: String?

  /** The entry it moves to when the current song ends on its own, or null. */
  val nextKey: String?

  /** That entry as the player loaded it: another one when a queue sync loads the same entry again. */
  val nextLoaded: Any?
  var pauseAtEnd: Boolean

  /** Real time (elapsed-realtime ms), which bounds an overlap whatever the players' positions say. */
  val nowMs: Long

  /**
   * Starts making the next song ready on the session's player too (a streamed
   * song's address resolved and its start buffered), so a song change without
   * an overlap stays gapless. Asked once per song, at [CrossfadeTiming.prefetchAt].
   */
  fun prefetchNext()

  /** Request local beat windows once the imminent pair is known. Never wait for the result. */
  fun prepareBeats()

  /** Whether the next song is an unsearched one JS is still searching (Core's `searchingAfter`). */
  val nextSearching: Boolean

  /** What crossfade did at a song change, once per change. For the app log. */
  fun outcome(outcome: CrossfadeOutcome)

  /**
   * Opens a second player on the next song ([nextKey]) from its start, paused
   * and silent, loading it so it's [CrossfadeDeck.ready] by the overlap.
   */
  fun openNext(fromMs: Long): CrossfadeDeck
  fun transition(duration: Long, beats: Int): TransitionPlan

  /**
   * The handoff: the second player, playing the next song, becomes the
   * session's player ([main]: the queue, the notification, Auto, audio focus,
   * position reports), with no seek. The player it replaces is returned as the
   * second player, left with only the outgoing song, to fade out on; null when
   * no handoff could be made (the service stopping).
   */
  fun promote(): CrossfadeDeck?

  /** Releases the second player: the next song's before the handoff, the outgoing song's after it. */
  fun closeSecond()

  /**
   * A song ending on its own just gave way to the next with crossfade on, overlapping it for
   * [overlapMs], which may be 0. A beat falls [beatInMs] from now and every [periodMs] after it;
   * both null when none is known.
   */
  fun songsJoined(overlapMs: Long, beatInMs: Double?, periodMs: Double?)

  /** The song fading out, entry [key], went silent or was cut off. */
  fun fadeEnded(key: String?)
}

/** Why a song change had no overlap, or an overlap was cut, as the app log says it. */
interface CrossfadeReason {
  val reason: String
}

/**
 * What crossfade did at one song change: the app log gets exactly one per change.
 * A [CrossfadeCause] names what changed the song, or where a seek came from.
 */
sealed interface CrossfadeOutcome {
  /**
   * No overlap, for [why]; [lateMs] is how late the next song was, when that was why.
   * [cause] changed the song; [seekFrom] is where the seek came from, when one was why.
   */
  data class Skipped(
    val why: CrossfadeReason,
    val lateMs: Long = 0,
    val cause: CrossfadeCause? = null,
    val seekFrom: CrossfadeCause? = null,
  ) : CrossfadeOutcome

  /** The overlap ran to its end over [overlapMs], [lateMs] shorter than the song's whole one. */
  data class Done(val overlapMs: Long, val lateMs: Long, val rule: String? = null) : CrossfadeOutcome
  data class Natural(val rule: String) : CrossfadeOutcome

  /**
   * The overlap was cut for [why], [elapsedMs] into it (real time, from when the incoming song
   * sounded, or from the handoff while it hadn't: [overlapMs] null). [cause] moved the
   * player, or seeked it, when that was why.
   */
  data class Cut(
    val why: CrossfadeEnd,
    val elapsedMs: Long,
    val overlapMs: Long?,
    val cause: CrossfadeCause? = null,
  ) : CrossfadeOutcome
}

/** The rules that leave a song change without an overlap, besides a waiting next song called off ([CrossfadeEnd]). */
enum class CrossfadeSkip(override val reason: String) : CrossfadeReason {
  Off("crossfade is off"),
  Buffering("the song was buffering"),
  Paused("the song was paused"),
  PausedForSearch("the song was paused while the song to play was searched"),
  HeldBack("the song was held back (a call, or another app's audio)"),
  NotPlaying("the player was stopped or at its end"),
  UnknownLength("the song's length wasn't known"),
  PastHandoff("the song was already past the handoff point"),
  NoNext("no song plays next on its own"),
  NotReady("the next song wasn't ready"),
  Searching("the next song was still being searched"),
  Early("the song changed before its overlap was due"),

  /** A move while the next song was open on the second player, waiting for the handoff. */
  WhileWaiting("the song changed while the next song waited for its overlap"),
}

/** Why a waiting next song was called off or an overlap ended before its time, as the app log says it. */
enum class CrossfadeEnd(override val reason: String) : CrossfadeReason {
  /** A skip, previous, picking a song, or the song being faded into replaced in the queue. */
  Moved("the player moved to another song"),
  Seek("a seek"),
  Error("a player error"),
  Off("crossfade turned off"),
  Stalled("the outgoing song stalled"),
  Stopped("the playback service stopped"),
  Overdue("the overlap outlasted its length"),
}

/**
 * Crossfade (Settings › Playback): a song ending on its own overlaps the next
 * one for [overlapMs], the first fading out while the next fades in.
 *
 * Two players take turns. Well ahead of the overlap ([CrossfadeTiming.prefetchAt])
 * a second player opens on the next song, paused and silent at its start, and
 * loads it ([CrossfadeHost.openNext]). At the handoff it starts playing where it
 * is and becomes the session's player ([CrossfadeHost.promote]), so Now Playing,
 * the notification, the lock screen and Auto show it from then on, while the
 * player it replaces plays the outgoing song on to its end, fading out. Nothing
 * seeks at the handoff, so no audio is replayed or skipped, and nothing resets
 * the incoming song's audio output. A queue sync that replaces the next song
 * while it waits, or loads it again, opens the new one instead.
 *
 * A next song not ready when the overlap should begin is late: the outgoing
 * song plays on at full volume, and the overlap starts once it's ready, over
 * the time left ([CrossfadeTiming.lateOverlap]), or the song ends gapless.
 * After the handoff the overlap's clock only starts once the incoming song
 * sounds. The outgoing song never fades out alone.
 *
 * Once begun, the overlap runs to its end unless the song being faded into
 * changes ([moved]: a skip, previous, picking a song, the next song replaced
 * in the queue), the owner seeks, or the player fails ([interrupt]): those
 * switch at once. A queue sync that leaves the next song as it was doesn't.
 * Pausing pauses the outgoing song too. The overlap is bounded by real time as
 * well as by the players' positions: once it has run (paused time aside) its
 * length plus [OVERDUE_MS] since the incoming song sounded, it ends, whatever
 * the session's player's position says.
 *
 * Every song change gets exactly one outcome in the app log
 * ([CrossfadeHost.outcome]): skipped with the rule that skipped it, done with
 * the overlap it had, or cut with why and how long it ran.
 *
 * Main thread only. [tick] runs the timing; the service calls it again after
 * the delay it returns. The fades follow the two songs' positions, which go
 * on with elapsed time, so a tick that comes late (a stall on the main thread)
 * brings the volumes to where they should be by then.
 */
class Crossfade(private val host: CrossfadeHost) {
  /** The overlap chosen in Settings (Core's `crossfadeDuration`); 0 is off. */
  var overlapMs = 0L
  var smartBeats: Int? = null

  // A pause uses the session player's end boundary. Nothing opens or advances
  // on the second deck.
  private var natural: TransitionPlan? = null
  private var plannedNext: String? = null
  private var resumeAt: Long? = null
  private var resuming = false
  val inPause get() = resumeAt != null || (phase as? Waiting)?.endedAt != null

  fun pausedAtEnd() {
    if (!host.pauseAtEnd) return
    host.pauseAtEnd = false
    (phase as? Waiting)?.let {
      it.endedAt = host.nowMs
      return
    }
    val plan = natural ?: return
    if (plan.pauseMs > 0 && host.movesOnNaturally && host.nextKey == plannedNext) {
      resumeAt = host.nowMs + plan.pauseMs
    }
  }

  fun cancelPause() {
    if ((phase as? Waiting)?.endedAt != null) cancel()
    if (host.pauseAtEnd) host.pauseAtEnd = false
    forgetPause()
  }

  private fun forgetPause() {
    resumeAt = null
    resuming = false
    natural = null
    plannedNext = null
  }

  private fun plan(duration: Long) = smartBeats?.let {
    host.transition(duration, it)
  }

  private sealed interface Phase

  private data object Idle : Phase

  /**
   * The next song ([nextKey]) waits on the second player, paused and silent,
   * for the outgoing song (of [durationMs]) to reach [handoffAtMs].
   */
  private class Waiting(
    var next: CrossfadeDeck,
    val outgoingKey: String?,
    val nextKey: String?,
    val nextLoaded: Any?,
    val durationMs: Long,
    val handoffAtMs: Long,
    val overlapMs: Long,
    val plan: TransitionPlan?,
  ) : Phase {
    var started = false
    var endedAt: Long? = null
    var fallback: TransitionPlan? = null
    var retried = false
    /** When the next song was opened again after a miss; 0 before that. */
    var reopenedAt = 0L
    var speed = 1f
    var route: Int? = null
    var error: Long? = null
  }

  /**
   * The overlap: the outgoing song fades out on the second player until its
   * end at [endMs] while the session's player fades in. Its length is fixed
   * once the incoming song sounds ([overlapMs]; null until then), at most
   * [upToMs]; [fullMs] is the song's whole overlap, before any was lost to
   * lateness.
   */
  private class Fading(
    var outgoing: CrossfadeDeck?,
    val outgoingKey: String?,
    var incomingKey: String?,
    val endMs: Long,
    val upToMs: Long,
    val fullMs: Long,
    var rule: String?,
    var sourceMs: Long = 0L,
    /** How much of the outgoing song was left at the handoff: the longest it can sound on its own. */
    val leftMs: Long,
    startedAtMs: Long,
    playing: Boolean,
  ) : Phase {
    var overlapMs: Long? = null

    /** Real time the overlap has run since the handoff, paused time left out. */
    var runMs = 0L

    /** [runMs] when the incoming song began to sound, fixing [overlapMs]. */
    var soundedAtRunMs = 0L

    private var lastMs = startedAtMs
    private var lastPlaying = playing

    /** Adds the real time since the last step, if playback was meant to run through it. */
    fun step(nowMs: Long, playing: Boolean) {
      if (lastPlaying) runMs += (nowMs - lastMs).coerceAtLeast(0L)
      lastMs = nowMs
      lastPlaying = playing
    }

    /** Whether the overlap ran longer in real time than it can, plus [graceMs]. */
    fun outlasted(graceMs: Long): Boolean {
      val overlap = overlapMs
      return if (overlap == null) runMs >= leftMs + graceMs else runMs - soundedAtRunMs >= overlap + graceMs
    }
  }

  private var phase: Phase = Idle

  /** Whether the next song was asked for ([CrossfadeHost.prefetchNext]) while this one plays. */
  private var prefetched = false

  /** Why this song wouldn't overlap the next as things stand ([idle]'s rules); null while it's not due yet. */
  private var skipState: CrossfadeReason? = null

  /**
   * This song's overlap given up (a waiting next song called off, a late one): the line its song
   * change gets, with how late and where a seek came from, once the move that changes it is known.
   */
  private var givenUp: CrossfadeOutcome.Skipped? = null

  /** Where a seek made while nothing waited came from, while it may have put the song past its handoff point. */
  private var seekedBy: CrossfadeCause? = null

  /** Whether the overlap under way still owes its song change's outcome. */
  private var owed = false

  // A song that attacks at frame zero has no muted runway. Wait for an
  // actual output timestamp to report its error, never the play command.
  private data class DirectStart(val targetMs: Long, val route: Int?, val rule: String)
  private var direct: DirectStart? = null

  private fun reportDirect(interrupted: Boolean): Boolean {
    val start = direct ?: return false
    val since = host.nowMs - start.targetMs
    val output = if (interrupted) null else host.main.output?.takeIf { it.route == start.route }
    if (!interrupted && output == null && since < 300) return true
    direct = null
    val line = startLine(start.rule, output?.let { since - it.elapsedMs })
    val fading = phase as? Fading
    if (fading != null) fading.rule = line else host.outcome(CrossfadeOutcome.Natural(line))
    return false
  }

  private fun startLine(rule: String, error: Long?): String {
    val measured = error?.let { if (it >= 0) "+$it ms" else "$it ms" } ?: "unavailable"
    return "$rule, start error $measured"
  }

  /** Brings volumes and timing up to date; returns when to call again, or null to wait for playback. */
  fun tick(): Long? {
    val pending = reportDirect(false)
    if (pending && phase == Idle) return TICK_MS
    return when (val current = phase) {
      Idle -> idle()
      is Waiting -> waiting(current)
      is Fading -> fading(current)
    }
  }

  /** The entry the session's player last moved to ([moved]), or was handed over to. */
  private var movedTo: String? = null

  /**
   * The session's player moved to the entry [key], for any reason. A queue
   * sync reporting the song being faded into, or the song that plays, again
   * changes nothing (its next song stays asked for); any other move ends a
   * waiting next song or an overlap at once ([interrupt]): a skip, picking a
   * song, or the next song replaced. [restarted]: the same entry again from
   * its start (repeat). [cause] is what moved it, for the app log. Returns
   * whether the song changed, so the service only then turns the next song's
   * preload off again. The handoff itself is no move: the session's player
   * changes instead.
   */
  fun moved(key: String?, restarted: Boolean = false, cause: CrossfadeCause? = null): Boolean {
    val changed = key == null || key != movedTo || restarted
    val from = movedTo
    val joined = natural?.takeIf { key == plannedNext && cause == CrossfadeCause.SongEnded }
    movedTo = key
    val expected = when (val current = phase) {
      Idle -> null
      is Waiting -> current.outgoingKey
      is Fading -> current.incomingKey
    }
    if (phase == Idle) {
      if (changed) interrupt(CrossfadeEnd.Moved, cause)
    } else if (key == null || key != expected) {
      interrupt(CrossfadeEnd.Moved, cause)
    }
    if (changed && from != null && key != null) {
      val pending = givenUp
      host.outcome(
        when {
          joined != null -> CrossfadeOutcome.Natural(joined.rule)
          smartBeats == null && overlapMs <= 0 -> CrossfadeOutcome.Skipped(CrossfadeSkip.Off, cause = cause)
          pending != null -> pending.copy(cause = cause)
          else -> {
            val why = skipState ?: CrossfadeSkip.Early
            val seekFrom = if (why == CrossfadeSkip.PastHandoff) seekedBy else null
            CrossfadeOutcome.Skipped(why, cause = cause, seekFrom = seekFrom)
          }
        },
      )
    }
    // The playlist moved on by itself: a pause or no gap between the songs, or an overlap missed.
    if (changed && from != null && key != null && cause == CrossfadeCause.SongEnded && (smartBeats != null || overlapMs > 0)) {
      host.songsJoined(0L, joined?.mixBeat?.inMs(host.main.positionMs), joined?.mixBeat?.periodMs)
    }
    if (changed) forgetSkip()
    return changed
  }

  private fun forgetSkip() {
    skipState = null
    givenUp = null
    seekedBy = null
  }

  /** [seekFrom] is where the seek came from, when one was [why]. */
  private fun giveUp(why: CrossfadeReason, lateMs: Long = 0L, seekFrom: CrossfadeCause? = null) {
    givenUp = CrossfadeOutcome.Skipped(why, lateMs, seekFrom = if (why == CrossfadeEnd.Seek) seekFrom else null)
  }

  /**
   * The owner moved the session's player ([why]): no fade, the outgoing song
   * stops now. [cause] moved or seeked it, for the app log.
   */
  fun interrupt(why: CrossfadeEnd, cause: CrossfadeCause? = null) {
    prefetched = false
    reportDirect(true)
    val previous = phase
    cancelPause()
    if (previous is Waiting && phase == Idle) return
    when (val current = phase) {
      // A seek past the handoff point gives its song change's line (past the handoff) its source.
      Idle -> if (why == CrossfadeEnd.Seek) seekedBy = cause
      is Waiting -> {
        // A move gives its own song change's line: it changed while the next song waited.
        giveUp(if (why == CrossfadeEnd.Moved) CrossfadeSkip.WhileWaiting else why, seekFrom = cause)
        host.main.setVolume(1f)
        host.closeSecond()
      }
      is Fading -> {
        current.step(host.nowMs, host.mainWantsToPlay)
        if (current.outgoing != null) cut(current, why, cause)
        endOutgoing(current)
        host.main.setVolume(1f)
      }
    }
    phase = Idle
  }

  /** Whether an overlap's outgoing song still sounds. */
  val fadingOut: Boolean get() = (phase as? Fading)?.outgoing != null

  /** [fadingOut], with the player not paused. */
  val fadePlaying: Boolean get() = fadingOut && host.mainWantsToPlay

  /**
   * The song being faded into failed, and the session's player is about to move to [key]
   * instead: that one fades in from its start, while the outgoing song fades out as it was.
   */
  fun passedOver(key: String) {
    val current = phase as? Fading ?: return
    current.incomingKey = key
    current.sourceMs = 0L
    current.soundedAtRunMs = current.runMs
  }

  /** Play or pause on the session's player; the outgoing song follows. */
  fun onPlayingChanged() {
    if (!host.mainWantsToPlay) reportDirect(true)
    (phase as? Waiting)?.let {
      if (it.started && it.endedAt == null) it.next.setPlaying(host.mainWantsToPlay)
    }
    val current = phase as? Fading ?: return
    current.step(host.nowMs, host.mainWantsToPlay)
    current.outgoing?.setPlaying(host.mainWantsToPlay)
  }

  /** Whatever [open] leaves without a pause or a waiting song must not stop at its end. */
  private fun idle(): Long? = open().also {
    if (phase == Idle && natural == null && host.pauseAtEnd) host.pauseAtEnd = false
  }

  private fun open(): Long? {
    resumeAt?.let { at ->
      if (host.mainPlayWhenReady || !host.movesOnNaturally) {
        forgetPause()
      } else {
        val left = at - host.nowMs
        if (left > 0 && host.nextKey == plannedNext && smartBeats != null) return left
        resumeAt = null
        resuming = true
        host.main.setPlaying(true)
        return POLL_MS
      }
    }
    if (resuming) return POLL_MS
    if (smartBeats == null || !host.movesOnNaturally || host.nextSearching || host.nextKey != plannedNext) forgetPause()
    if (smartBeats == null && overlapMs <= 0) return skip(CrossfadeSkip.Off, null)
    if (!host.main.isPlaying) return skip(notPlaying(), null)
    val durationMs = host.mainDurationMs ?: return skip(CrossfadeSkip.UnknownLength, POLL_MS)
    val join = plan(durationMs)
    val overlap = join?.fadeOutMs ?: min(overlapMs, durationMs / 2)
    val handoffAt = join?.startAtMs ?: (durationMs - overlap)
    val positionMs = host.main.positionMs
    val openAt = CrossfadeTiming.prefetchAt(overlap, durationMs)
    skipState = null
    // A seek that landed before the handoff point didn't put the song past it.
    if (positionMs < handoffAt) seekedBy = null
    if (positionMs < openAt) return (openAt - positionMs).coerceIn(TICK_MS, POLL_MS)
    // It doesn't move on, or it's too late to wait for the next song: it ends gapless.
    if (!host.movesOnNaturally) return skip(CrossfadeSkip.NoNext, POLL_MS)
    if (!prefetched) {
      prefetched = true
      host.prefetchNext()
    }
    // The player's next song isn't the one JS is searching for: nothing to open yet.
    if (host.nextSearching) return skip(CrossfadeSkip.Searching, POLL_MS)
    if (join != null && host.nextKey != plannedNext) host.prepareBeats()
    if (join != null && overlap == 0L && !join.timed(durationMs)) {
      natural = join
      plannedNext = host.nextKey
      host.pauseAtEnd = join.pauseMs > 0
      return POLL_MS
    }
    forgetPause()
    if (positionMs >= (join?.audibleAtMs ?: handoffAt)) return skip(CrossfadeSkip.PastHandoff, POLL_MS)
    val nextKey = host.nextKey ?: return skip(CrossfadeSkip.NoNext, POLL_MS)
    givenUp = null
    val next = host.openNext(join?.startFromMs ?: 0L)
    next.setVolume(0f)
    next.setPlaying(false)
    // Stops the outgoing player reading ahead into its own copy of the next song, seconds before
    // the end: taking that copy away at the handoff would restart the sound of the outgoing song.
    host.pauseAtEnd = join != null
    phase = Waiting(next, host.currentKey, nextKey, host.nextLoaded, durationMs, handoffAt, overlap, join)
    return TICK_MS
  }

  /**
   * The next song waiting for the handoff. A next song replaced in the queue,
   * gone, or now being searched for again closes it and starts over ([idle]).
   * A pause or a rebuffer of the session's player waits. Once the overlap is
   * due, it starts if the next song is ready, over the time left
   * ([CrossfadeTiming.lateOverlap]); otherwise the outgoing song plays on at
   * full volume and this is asked again each tick, until the next song is
   * ready, or too little is left and the song ends gapless.
   */
  private fun waiting(current: Waiting): Long? {
    val main = host.main
    // Once A has paused itself, rebuilding from idle would wait forever for
    // A to play again. Finish this join on its original clock. Owner commands
    // still cancel the pause through cancelPause/interrupt.
    if (current.endedAt != null && host.movesOnNaturally && !host.nextSearching && stillNext(current)) {
      return timed(current, current.fallback ?: checkNotNull(current.plan))
    }
    if (current.endedAt != null) {
      // The join is off and the song is over: the playlist goes on as it now stands.
      giveUp(CrossfadeSkip.WhileWaiting)
      cancel()
      goOn()
      return POLL_MS
    }
    if (smartBeats == null && overlapMs <= 0) return callOff(CrossfadeEnd.Off)
    if (!host.movesOnNaturally || host.nextSearching || !stillNext(current) || plan(current.durationMs) != current.plan) {
      // Told to stop at its end until [idle] knows better: letting go and asking again restarts its sound.
      cancel(disarm = false)
      return tick()
    }
    if (current.plan != null) return timed(current, current.fallback ?: current.plan)
    if (!host.mainWantsToPlay) return null
    val positionMs = main.positionMs
    if (positionMs < current.handoffAtMs) return (current.handoffAtMs - positionMs).coerceIn(TICK_MS, POLL_MS)
    if (!main.isPlaying) return TICK_MS
    val leftMs = current.durationMs - positionMs
    val overlap = CrossfadeTiming.lateOverlap(current.overlapMs, leftMs)
    if (overlap <= 0) {
      giveUp(CrossfadeSkip.NotReady, lateMs = positionMs - current.handoffAtMs)
      cancel()
      return POLL_MS
    }
    if (!current.next.ready) return TICK_MS
    current.next.setPlaying(true)
    val outgoing = host.promote() ?: return callOff(CrossfadeEnd.Stopped)
    outgoing.setVolume(1f)
    host.main.setVolume(0f)
    movedTo = current.nextKey
    phase = Fading(
      outgoing,
      current.outgoingKey,
      current.nextKey,
      endMs = current.durationMs,
      upToMs = overlap,
      fullMs = current.overlapMs,
      rule = null,
      leftMs = leftMs,
      startedAtMs = host.nowMs,
      playing = host.mainWantsToPlay,
    )
    prefetched = false
    owed = true
    host.songsJoined(overlap, null, null)
    return TICK_MS
  }

  /** A's clock can run past the file boundary during a positive offset. The
   * player pauses itself there, so its ordinary playlist cannot start B too. */
  private fun timed(wait: Waiting, join: TransitionPlan): Long? {
    val main = host.main
    val ended = wait.endedAt
    if (ended == null && !host.mainWantsToPlay) return null
    if (ended == null && !main.isPlaying) {
      if (wait.started) wait.next.setPlaying(false)
      return TICK_MS
    }
    val position = if (ended == null) main.positionMs else wait.durationMs + host.nowMs - ended
    val untilStart = join.startAtMs - position
    val remaining = join.audibleAtMs - position
    val untilEnd = join.endMs - position
    val incoming = wait.next
    if (ended == null && !host.pauseAtEnd) host.pauseAtEnd = true
    // A's output gives no more readings once its last samples are written, seconds before the end.
    // Keep the route from the last one for comparison with B.
    val pastEnd = join.audibleAtMs >= wait.durationMs - TICK_MS
    if (ended == null && !wait.started) main.output?.let { wait.route = it.route }
    if (!incoming.ready) {
      // At the end it is waited for only while it opens again or before a pause.
      val patience = if (pastEnd || wait.reopenedAt > 0) REOPEN_MS else 0L
      if (ended != null && host.nowMs - maxOf(ended, wait.reopenedAt) >= patience) {
        cancel()
        goOn()
        giveUp(CrossfadeSkip.NotReady)
        return POLL_MS
      }
      return TICK_MS
    }
    if (untilEnd <= 0) main.setVolume(0f)
    if (untilStart > 0) {
      // Often enough on the way there to catch the player's position fresh ([SongPosition]).
      val look = when {
        untilStart > APPROACH_MS -> untilStart - APPROACH_MS
        untilStart > 20 -> min(untilStart / 2, 100L)
        else -> untilStart
      }
      return min(look, untilEnd.takeIf { it > 0 } ?: look).coerceIn(1L, POLL_MS)
    }
    if (!wait.started) {
      if (join.onBeat && -untilStart > 40) return missed(wait, join, position, "start ${-untilStart} ms late")
      wait.started = true
      if (remaining <= 0 && join.fadeInMs == 0L && join.startAtMs == join.audibleAtMs) incoming.setVolume(1f)
      incoming.setPlaying(true)
    } else if (!incoming.isPlaying) incoming.setPlaying(true)

    val preroll = join.audibleAtMs - join.startAtMs
    if (preroll > 0) {
      if (remaining < -40) return missed(wait, join, position, "late release")
      val stamp = incoming.output
      val route = main.output?.route ?: wait.route
      val reliable = stamp != null && route != null && route == stamp.route && (wait.route == null || wait.route == route)
      if (!reliable) {
        // AudioTrack needs a few buffers before its first presentation stamp.
        if (-untilStart < 200 && remaining > 0) return min(remaining, 10)
        return missed(wait, join, position, "unreliable timestamps")
      }
      wait.route = route
      val error = -untilStart - stamp.elapsedMs
      wait.error = error
      val magnitude = kotlin.math.abs(error)
      // Two percent over at most two seconds recovers at most 40 ms.
      if (magnitude > 40 || magnitude > 20 + max(0L, remaining) / 50)
        return missed(wait, join, position, "start outside recovery window")
      val speed = if (join.onBeat && remaining > 10 && magnitude > 10)
        1f + (error / 500f).coerceIn(-.02f, .02f) else 1f
      if (speed != wait.speed) {
        incoming.adjustSpeed(speed)
        wait.speed = speed
      }
      if (remaining > 0) return min(remaining, 10)
    }
    if (wait.speed != 1f) incoming.adjustSpeed(1f)
    val outgoing = host.promote() ?: return callOff(CrossfadeEnd.Stopped)
    // The incoming player's; the outgoing one still stops at its end.
    if (host.pauseAtEnd) host.pauseAtEnd = false
    movedTo = wait.nextKey
    prefetched = false
    if (preroll == 0L) direct = DirectStart(host.nowMs + remaining, wait.route, join.rule)
    val rule = startLine(join.rule, wait.error)
    val fade = min(join.fadeOutMs, untilEnd.coerceAtLeast(0L))
    // Its own position is fresh only after a few looks.
    val source = if (preroll > 0) join.startFromMs - untilStart else host.main.positionMs
    host.songsJoined(fade, join.mixBeat?.inMs(source), join.mixBeat?.periodMs)
    if (fade == 0L) {
      host.main.setVolume(1f)
      host.closeSecond()
      host.fadeEnded(wait.outgoingKey)
      phase = Idle
      if (direct == null) host.outcome(CrossfadeOutcome.Natural(rule))
      return TICK_MS
    }
    outgoing.setVolume(1f)
    host.main.setVolume(0f)
    // The last beat can end after the song's own sound: what is over by then was never to overlap.
    val full = min(join.fadeOutMs, join.endMs - join.audibleAtMs)
    phase = Fading(outgoing, wait.outgoingKey, wait.nextKey, join.endMs, fade, full, rule,
      source, untilEnd, host.nowMs, host.mainWantsToPlay)
    owed = true
    return TICK_MS
  }

  /** A beat join that missed its instant tries once more, on the same beat or a later one, before giving the beat up. */
  private fun missed(wait: Waiting, join: TransitionPlan, position: Long, why: String): Long {
    if (!join.onBeat || wait.retried) return plain(wait, join, why)
    wait.retried = true
    val reopens = wait.started || join.startAtMs < join.audibleAtMs
    val later = join.laterFrom(position + if (reopens) REOPEN_MS else TICK_MS) ?: return plain(wait, join, why)
    wait.fallback = later
    if (reopens) reopen(wait, later.startFromMs)
    return 1L
  }

  private fun reopen(wait: Waiting, fromMs: Long) {
    wait.started = false
    wait.reopenedAt = host.nowMs.coerceAtLeast(1L)
    wait.error = null
    wait.speed = 1f
    wait.next = host.openNext(fromMs)
    wait.next.setVolume(0f)
    wait.next.setPlaying(false)
  }

  /** Discard a muted start that could not be aligned; never stretch audible audio. */
  private fun plain(wait: Waiting, join: TransitionPlan, why: String): Long {
    val plain = join.plain(why)
    wait.fallback = plain
    reopen(wait, plain.startFromMs)
    return 1L
  }

  private fun fading(current: Fading): Long? {
    val main = host.main
    current.step(host.nowMs, host.mainWantsToPlay)
    val sounding = current.outgoing
    val elapsed = (main.positionMs - current.sourceMs).coerceAtLeast(0)
    // The overlap's clock starts once the incoming song sounds: until then
    // the outgoing song plays on at full volume.
    if (current.overlapMs == null && sounding != null && main.isPlaying) {
      val overlap = min(current.upToMs, current.endMs - sounding.positionMs + elapsed)
      current.overlapMs = overlap
      current.soundedAtRunMs = current.runMs
    }
    val overlap = current.overlapMs
    // Bounded by real time too: an overlap whose positions stop advancing still ends.
    if (current.outlasted(OVERDUE_MS)) {
      if (current.outgoing != null) cut(current, CrossfadeEnd.Overdue)
      endOutgoing(current)
      main.setVolume(1f)
      phase = Idle
      return tick()
    }
    current.outgoing?.let { outgoing ->
      val leftMs = current.endMs - outgoing.positionMs
      // An outgoing player that failed or stalled never gets there: the session's
      // player, as far into the next song as the overlap is long, says it should have.
      val overdue = overlap != null && elapsed >= overlap + OVERDUE_MS
      if (outgoing.ended || leftMs <= 0 || overdue) {
        // Over before the incoming song sounded: a gapless move after all.
        when {
          overlap == null -> report(CrossfadeOutcome.Skipped(CrossfadeSkip.NotReady, current.fullMs))
          !outgoing.ended && leftMs > 0 -> cut(current, CrossfadeEnd.Stalled)
          else -> report(CrossfadeOutcome.Done(overlap, current.fullMs - overlap, current.rule))
        }
        endOutgoing(current)
      } else {
        outgoing.setVolume(if (overlap == null) 1f else gain(leftMs.toFloat() / overlap))
      }
    }
    if (current.outgoing == null && (overlap == null || elapsed >= overlap)) {
      main.setVolume(1f)
      phase = Idle
      return tick()
    }
    main.setVolume(if (overlap == null) 0f else gain(elapsed.toFloat() / overlap))
    return if (host.mainWantsToPlay) TICK_MS else null
  }

  /** Reports the overlap's song change, once. */
  private fun report(outcome: CrossfadeOutcome) {
    if (!owed) return
    direct = null
    owed = false
    host.outcome(outcome)
  }

  private fun cut(current: Fading, why: CrossfadeEnd, cause: CrossfadeCause? = null) {
    val elapsedMs = if (current.overlapMs == null) current.runMs else current.runMs - current.soundedAtRunMs
    report(CrossfadeOutcome.Cut(why, elapsedMs, current.overlapMs, cause))
  }

  /** Why the session's player isn't playing, for the app log. */
  private fun notPlaying(): CrossfadeSkip =
    when {
      host.mainPausedForSearch && !host.mainPlayWhenReady -> CrossfadeSkip.PausedForSearch
      !host.mainPlayWhenReady -> CrossfadeSkip.Paused
      !host.mainWantsToPlay -> CrossfadeSkip.HeldBack
      host.main.buffering -> CrossfadeSkip.Buffering
      else -> CrossfadeSkip.NotPlaying
    }

  /** This song won't overlap the next for [why], as things stand; returns [delayMs]. */
  private fun skip(why: CrossfadeReason, delayMs: Long?): Long? {
    skipState = why
    return delayMs
  }

  private fun endOutgoing(current: Fading) {
    if (current.outgoing == null) return
    host.closeSecond()
    current.outgoing = null
    host.fadeEnded(current.outgoingKey)
  }

  /** The song is over with no join: the playlist moves on by itself, and nothing opens until it has. */
  private fun goOn() {
    resuming = true
    host.main.setPlaying(true)
  }

  private fun stillNext(wait: Waiting) = host.nextKey == wait.nextKey && host.nextLoaded == wait.nextLoaded

  /** Closes a waiting next song. */
  private fun cancel(disarm: Boolean = true) {
    if (disarm && host.pauseAtEnd) host.pauseAtEnd = false
    host.main.setVolume(1f)
    host.closeSecond()
    phase = Idle
  }

  /** Calls the waiting next song off for [why], and goes on as if there was none. */
  private fun callOff(why: CrossfadeEnd): Long? {
    giveUp(why)
    cancel()
    return tick()
  }

  private companion object {
    /** How often volumes and timing are brought up to date around an overlap. */
    const val TICK_MS = 50L

    /** How often a playing song is looked at while its overlap is far off. */
    const val POLL_MS = 1000L

    /** How long before its start a join watches the outgoing song closely. */
    const val APPROACH_MS = 8000L

    /** What opening the next song again takes before it can start. */
    const val REOPEN_MS = 600L

    /** How long past the overlap an outgoing song still not done is given before it's closed. */
    const val OVERDUE_MS = 1000L

    /** Equal-power fade: the two songs' loudness adds up to the same through the overlap. */
    fun gain(fraction: Float): Float = sin(fraction.coerceIn(0f, 1f) * PI.toFloat() / 2)
  }
}


/**
 * Core's crossfade timing (packages/core/src/crossfade.ts), which the service
 * runs without JS. Keep in step with Core.
 */
internal object CrossfadeTiming {
  /** Part of how far ahead of the overlap the next song opens (Core's `CROSSFADE_PRE_ROLL_MS`). */
  const val PREROLL_MS = 3000L

  /** How far ahead of the pre-roll the next song is made ready (Core's `CROSSFADE_PREFETCH_LEAD_MS`). */
  const val PREFETCH_LEAD_MS = 30_000L

  /** The shortest overlap a late next song still gets (Core's `MIN_LATE_CROSSFADE_MS`). */
  const val MIN_LATE_MS = 1000L

  /** Where in a song of [durationMs] the next one is made ready (Core's `crossfadePrefetchAt`). */
  fun prefetchAt(overlapMs: Long, durationMs: Long): Long =
    max(0L, durationMs - min(overlapMs, durationMs / 2) - PREROLL_MS - PREFETCH_LEAD_MS)

  /**
   * The overlap once a late next song is ready with [leftMs] of the outgoing
   * song to go; 0 is a gapless move (Core's `lateCrossfadeOverlap`).
   */
  fun lateOverlap(overlapMs: Long, leftMs: Long): Long = if (leftMs < MIN_LATE_MS) 0L else min(overlapMs, leftMs)
}
