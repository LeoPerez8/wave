package expo.modules.wavenative.player

import expo.modules.wavenative.normalize.BeatEdge
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class CrossfadeTest {
  @Test fun plainJoinsUseTheChosenOffset() {
    for ((index, start) in listOf(5000L,6000L,7000L,8000L,9000L,10000L,11000L).withIndex()) {
      val plan = smartTransition(10000, index - 3)
      assertEquals(start, plan.startAtMs)
      assertEquals(0L, plan.startFromMs)
      assertEquals((10000L - start).coerceAtLeast(0), plan.fadeInMs)
      assertEquals(plan.fadeInMs, plan.fadeOutMs)
      assertEquals((start - 10000L).coerceAtLeast(0), plan.pauseMs)
    }
  }

  private class Deck : CrossfadeDeck {
    override var positionMs = 0L
    override var ended = false
    override var ready = true
    override var buffering = false

    // Plain fields under other names: a `var volume` would clash with setVolume on the JVM.
    var sounding = true
    var level = 1f
    var wanted = true
    override var output: OutputStamp? = OutputStamp(1, 0)
    var rate = 1f
    override fun adjustSpeed(speed: Float) { rate = speed }

    override val isPlaying get() = sounding && wanted

    override fun setVolume(volume: Float) {
      level = volume
    }

    override fun setPlaying(playing: Boolean) {
      wanted = playing
    }
  }

  /** The playback service: a 3-minute song playing, with another one after it. */
  private class Service : CrossfadeHost {
    /** The session's player; [promote] makes the second player it. */
    override var main = Deck().apply { positionMs = 100_000 }
    override var mainDurationMs: Long? = 180_000
    override var mainWantsToPlay = true
    override var mainPlayWhenReady = true
    override var mainPausedForSearch = false
    override var movesOnNaturally = true
    override var currentKey: String? = "a"
    override var nextKey: String? = "b"
    override var nextLoaded: Any? = 0
    override var pauseAtEnd = false

    /** Whether a second player opened on the next song is ready to sound at once. */
    var nextReady = true

    /** The clock (elapsed real time); it stands still unless a test moves it. */
    override var nowMs = 0L

    /** The second player: the next song's before the handoff, the outgoing song's after it. */
    var second: Deck? = null
    val opened = mutableListOf<String?>()
    var promoted = 0

    /** Whether the outgoing player was still told to stop at its end at the handoff. */
    var stopsAtEnd = false
    /** The entries whose fade ended, in order. */
    val fadesEnded = mutableListOf<String?>()
    var prefetches = 0
    var beatRequests = 0
    override fun prepareBeats() {
      beatRequests++
    }

    var tail: BeatEdge? = null
    var head: BeatEdge? = null
    override fun transition(duration: Long, beats: Int) =
      smartTransition(duration, beats, tail, head)
    override fun openNext(fromMs: Long): CrossfadeDeck {
      opened += nextKey
      return Deck().apply {
        positionMs = fromMs
        ready = nextReady
        wanted = false
      }.also { second = it }
    }

    /** Whether a handoff can be made; not while the service stops. */
    var promotable = true

    override fun promote(): CrossfadeDeck? {
      if (!promotable) return null
      promoted++
      stopsAtEnd = pauseAtEnd
      val outgoing = main
      main = second!!
      second = outgoing
      currentKey = nextKey
      nextKey = "c"
      return outgoing
    }

    override fun closeSecond() {
      second = null
    }

    /** Each join: its overlap, the entry it moved to and its beat. */
    val joins = mutableListOf<List<Any?>>()

    override fun songsJoined(overlapMs: Long, beatInMs: Double?, periodMs: Double?) {
      joins += listOf(overlapMs, currentKey, beatInMs, periodMs)
    }

    override fun fadeEnded(key: String?) {
      fadesEnded += key
    }

    override fun prefetchNext() {
      prefetches++
    }

    override var nextSearching = false

    /** Playing again. */
    fun resume() {
      mainPlayWhenReady = true
      mainWantsToPlay = true
    }

    /** Pause pressed. */
    fun pause() {
      mainPlayWhenReady = false
      mainWantsToPlay = false
    }

    /** What the app log heard of each song change. */
    val outcomes = mutableListOf<CrossfadeOutcome>()

    override fun outcome(outcome: CrossfadeOutcome) {
      outcomes += outcome
    }
  }

  @Test fun onlySmartRequestsTheResolvedPairInThePrefetchWindow() {
    val ordinary = Service()
    crossfade(ordinary).playTo(ordinary, 179_000)
    assertEquals(0, ordinary.beatRequests)
    for (offset in listOf(-1, 0, 2)) {
      val service = Service()
      val fade = crossfade(service).apply { smartBeats = offset }
      fade.moved("a")
      fade.playTo(service, 100_000)
      assertEquals(0, service.beatRequests)
      service.nextSearching = true
      fade.playTo(service, 160_000)
      assertEquals(0, service.beatRequests)
      service.nextSearching = false
      fade.playTo(service, 161_000)
      fade.playTo(service, 162_000)
      assertEquals(1, service.beatRequests)
    }
  }

  @Test fun smartJoinsPrepareBeatsAndUseTheEqualPowerFade() {
    val service = Service()
    val fade = crossfade(service).apply { smartBeats = -1 }
    fade.moved("a")
    fade.playTo(service, 170_000)
    assertEquals(1, service.beatRequests)
    val incoming = service.second!!
    val outgoing = service.main
    fade.playTo(service, 177_000)
    assertSame(incoming, service.main)
    incoming.positionMs = 1500
    outgoing.positionMs = 178_500
    fade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, incoming.level, 0.01f)
  }

  @Test fun aSongThatFailsWhileFadingInGivesItsFadeToTheNextAndTheOutgoingOneSoundsOn() {
    val service = Service()
    val fade = crossfade(service)
    fade.moved("a")
    fade.playTo(service, 170_000)
    fade.playTo(service, 180_000 - fade.overlapMs)
    assertTrue(fade.fadingOut)
    val outgoing = service.second!!
    // The song fading in sounds for a second, then its file breaks.
    service.main.positionMs = 1_000
    outgoing.positionMs += 1_000
    fade.tick()
    val level = outgoing.level
    fade.passedOver("c")
    service.main.positionMs = 0
    fade.moved("c", cause = CrossfadeCause.PassedOver)
    fade.tick()
    assertSame(outgoing, service.second)
    assertEquals(level, outgoing.level, 0.01f)
    assertEquals(0f, service.main.level, 0.01f)
    assertTrue(fade.fadePlaying)
    service.mainWantsToPlay = false
    assertFalse(fade.fadePlaying)
    service.mainWantsToPlay = true
    // Another song picked still cuts it.
    fade.moved("d")
    assertNull(service.second)
    assertFalse(fade.fadingOut)
    assertEquals(1f, service.main.level)
  }

  @Test fun aWaitingNextSongLoadedAgainIsOpenedAgain() {
    for (beats in listOf(null, -2)) {
      val service = Service()
      val fade = crossfade(service).apply { smartBeats = beats }
      fade.moved("a")
      fade.playTo(service, 170_000)
      val stale = service.second!!
      service.nextLoaded = 1
      service.nextReady = false
      fade.playTo(service, 170_500)
      assertEquals(listOf<String?>("b", "b"), service.opened)
      assertFalse(service.second === stale)
      fade.playTo(service, 179_000)
      assertEquals(0, service.promoted)
    }
  }

  @Test fun pauseStartsAtTheEndAndNeverResumesAfterAnInterruption() {
    for (cancel in listOf(false, true)) {
      val service = Service()
      val fade = crossfade(service).apply { smartBeats = 3 }
      fade.moved("a")
      fade.playTo(service, 179_000)
      assertTrue(service.pauseAtEnd)
      assertNull(service.second)
      service.main.wanted = false
      service.pause()
      fade.pausedAtEnd()
      assertFalse(service.pauseAtEnd)
      service.nowMs = 999
      assertEquals(1L, fade.tick())
      assertFalse(service.main.wanted)
      if (cancel) fade.interrupt(CrossfadeEnd.Seek)
      service.nowMs = 1000
      fade.tick()
      assertEquals(!cancel, service.main.wanted)
    }
  }

  @Test fun aSongEndingOnItsOwnIsAJoinHoweverLittleTheyOverlap() {
    // Back to back in Smart Crossfade, and an overlap missed: the playlist moves on by itself.
    for (beats in listOf(2, null)) {
      val service = Service()
      val fade = crossfade(service).apply { smartBeats = beats }
      fade.moved("a")
      service.nextReady = false
      fade.playTo(service, 179_900)
      service.currentKey = "b"
      service.main.positionMs = 0
      fade.moved("b", cause = CrossfadeCause.SongEnded)
      assertEquals(listOf(listOf<Any?>(0L, "b", null, null)), service.joins)
      // A skip isn't one.
      fade.moved("c", cause = CrossfadeCause.fromApp("next"))
      assertEquals(1, service.joins.size)
    }
    val off = Service()
    val fade = crossfade(off).apply { overlapMs = 0 }
    fade.moved("a")
    fade.moved("b", cause = CrossfadeCause.SongEnded)
    assertEquals(0, off.joins.size)
  }

  @Test fun aBeatJoinWithNothingToFadeStillTellsItsBeat() {
    val service = Service().apply {
      tail = BeatEdge(180_000.0, 179_500.0, 500.0, .9)
      head = BeatEdge(0.0, 0.0, 500.0, .9)
    }
    val fade = crossfade(service).apply { smartBeats = 0 }
    fade.moved("a")
    fade.playTo(service, 170_000)
    fade.playTo(service, 180_000)
    assertEquals(1, service.joins.size)
    assertEquals(listOf<Any?>(0L, "b", 0.0, 500.0), service.joins.single())
  }

  @Test fun anOverlapTellsItsLengthOnceItMoved() {
    val service = Service()
    val fade = crossfade(service)
    fade.moved("a")
    fade.playTo(service, 170_000)
    assertEquals(0, service.joins.size)
    fade.playTo(service, 180_000 - fade.overlapMs)
    fade.tick()
    assertEquals(listOf(listOf<Any?>(fade.overlapMs, "b", null, null)), service.joins)
  }

  @Test fun theMixTellsWhenTheIncomingSongsNextBeatFalls() {
    val clear = BeatEdge(0.0, 100.0, 400.0, .9)
    val head = smartTransition(180_000, 0, null, clear).mixBeat!!
    assertEquals(100.0, head.inMs(0), .001)
    assertEquals(350.0, head.inMs(150), .001)
    // Known only for the song ending: its beats, seen from the one coming in at 178 s.
    val tail = smartTransition(180_000, 0, BeatEdge(180_000.0, 179_500.0, 500.0, .9), null).mixBeat!!
    assertEquals(0.0, tail.inMs(0), .001)
    assertEquals(400.0, tail.inMs(100), .001)
    assertNull(smartTransition(180_000, 0, null, clear.copy(confidence = .5)).mixBeat)
  }

  private fun measured() = Service().apply {
    tail = BeatEdge(179600.0, 179000.0, 400.0, .89)
    head = BeatEdge(2400.0, 2450.0, 410.0, .82)
  }

  @Test fun measuredJoinPrerollsMutedCorrectsOnlyRecoverablePhaseAndFadesFromTheAttack() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = -2 }
    fade.moved("a")
    fade.playTo(service, 160000)
    val second = service.second!!
    assertEquals(400L, second.positionMs)
    fade.playTo(service, 176550)
    assertTrue(second.wanted)
    assertEquals(0f, second.level)
    second.output = OutputStamp(1, 470)
    fade.playTo(service, 177050)
    assertEquals(1.02f, second.rate, .0001f)
    second.output = OutputStamp(1, 1995)
    second.positionMs = 2395
    fade.playTo(service, 178550)
    assertEquals(1f, second.rate)
    assertSame(second, service.main)
    second.positionMs = 2820
    service.second!!.positionMs = 178975
    fade.tick()
    assertEquals(.707f, second.level, .01f)
    second.positionMs = 3245
    service.second!!.positionMs = 179400
    fade.tick()
    assertNull(service.second)
    val line = CrossfadeLog.line(service.outcomes.single(), null, null)
    assertTrue(line, line.contains("beat join (-2") && line.contains("start error +5 ms"))
    assertFalse(line, line.contains("short"))
  }

  @Test fun unreliableOrVeryLateStartsTryTheSameBeatAgainThenPlayPlainly() {
    for (stamp in listOf(null, OutputStamp(1, 250), OutputStamp(2, 510))) {
      val service = measured()
      val fade = crossfade(service).apply { smartBeats = -2 }
      fade.moved("a")
      fade.playTo(service, 160000)
      val first = service.second!!
      fade.playTo(service, 176550)
      first.output = stamp
      fade.playTo(service, 177050)
      assertEquals(1f, first.rate)
      assertTrue(first !== service.second)
      // The same beat at 178550, over the muted run left once the song is open again.
      val again = service.second!!
      assertEquals(1500L, again.positionMs)
      fade.playTo(service, 177640)
      assertFalse(again.wanted)
      fade.playTo(service, 177660)
      assertTrue(again.wanted)
      again.output = stamp
      fade.playTo(service, 178170)
      // Missed again: no third try. It overlaps at its first sound instead.
      assertEquals(2400L, service.second!!.positionMs)
      assertEquals(0, service.promoted)
      fade.tick()
      assertEquals(1, service.promoted)
    }
  }

  @Test fun aSecondTryOnTheSameBeatKeepsTheWholeOverlap() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = -2 }
    fade.moved("a")
    fade.playTo(service, 160000)
    fade.playTo(service, 176550)
    fade.playTo(service, 177050)
    val again = service.second!!
    fade.playTo(service, 177650)
    again.output = OutputStamp(1, 900)
    again.positionMs = 2400
    fade.playTo(service, 178550)
    assertSame(again, service.main)
    again.positionMs = 3250
    service.second!!.positionMs = 179400
    fade.tick()
    assertNull(service.second)
    val line = CrossfadeLog.line(service.outcomes.single(), null, null)
    assertTrue(line, line.contains("second try, start error +0 ms"))
  }

  @Test fun aSongOpenedAgainAtTheEndIsWaitedForInsteadOfPlayedFromItsSilence() {
    for (opens in listOf(true, false)) {
      val service = Service().apply {
        tail = BeatEdge(180000.0, 179400.0, 600.0, .9)
        head = BeatEdge(500.0, 500.0, 600.0, .9)
      }
      val fade = crossfade(service).apply { smartBeats = 0 }
      fade.moved("a")
      fade.playTo(service, 160000)
      fade.playTo(service, 179500)
      service.nextReady = false
      fade.playTo(service, 179800)
      val again = service.second!!
      assertFalse(again.ready)
      // Armed before the song is ready, or the playlist would move on alone.
      fade.tick()
      assertTrue(service.pauseAtEnd)
      service.nowMs = 200
      service.pause()
      service.main.wanted = false
      fade.pausedAtEnd()
      service.nowMs = 750
      fade.tick()
      assertSame(again, service.second)
      if (opens) {
        // Its beat is gone with the song: it starts at its first sound.
        again.ready = true
        service.nowMs = 760
        fade.tick()
        assertSame(again, service.main)
        assertEquals(500L, again.positionMs)
      } else {
        // Never ready: the ordinary playlist takes over.
        service.nowMs = 800
        fade.tick()
        assertNull(service.second)
        assertTrue(service.main.wanted)
        // Playing its last instant again, it opens nothing more and does not stop there again.
        service.resume()
        fade.tick()
        assertNull(service.second)
        assertFalse(service.pauseAtEnd)
      }
    }
  }

  @Test fun theOutgoingPlayerStopsAtItsEndFromTheMomentTheNextSongOpens() {
    // Overlaps on the beat, and one with nothing measured.
    for (service in listOf(measured(), Service())) {
      val fade = crossfade(service).apply { smartBeats = -2 }
      fade.moved("a")
      fade.playTo(service, 160000)
      assertTrue(service.second != null && service.pauseAtEnd)
      service.second!!.output = OutputStamp(1, 1995)
      for (at in 176000L..179000L step 10) if (service.promoted == 0) {
        service.second!!.output = OutputStamp(1, at - 176550)
        fade.playTo(service, at)
      }
      assertEquals(1, service.promoted)
      assertTrue(service.stopsAtEnd)
      // Not the incoming one, which moves on by itself.
      assertFalse(service.pauseAtEnd)
    }
  }

  @Test fun aJoinCalledOffAfterTheSongEndedLetsThePlaylistGoOn() {
    for (change in listOf<Service.() -> Unit>({ nextKey = "c" }, { nextSearching = true }, { movesOnNaturally = false })) {
      val service = measured()
      val fade = crossfade(service).apply { smartBeats = 3 }
      fade.moved("a")
      fade.playTo(service, 160000)
      fade.playTo(service, 179950)
      service.pause()
      service.main.wanted = false
      fade.pausedAtEnd()
      service.change()
      service.nowMs = 20
      fade.tick()
      assertNull(service.second)
      assertTrue(service.main.wanted)
      service.resume()
      fade.tick()
      assertNull(service.second)
      assertFalse(service.pauseAtEnd)
    }
  }

  @Test fun theSecondsSliderNeverStopsTheSongAtItsEnd() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = -2 }
    fade.moved("a")
    fade.playTo(service, 160000)
    assertTrue(service.pauseAtEnd)
    fade.smartBeats = null
    fade.playTo(service, 170000)
    assertTrue(service.second != null)
    assertFalse(service.pauseAtEnd)
  }

  @Test fun aCancelledPauseKeepsTheJoinItWaitsFor() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = 1 }
    fade.moved("a")
    fade.playTo(service, 160000)
    fade.cancelPause()
    assertFalse(service.pauseAtEnd)
    fade.playTo(service, 161000)
    assertTrue(service.pauseAtEnd)
  }

  @Test fun aNextSongNotReadyAtTheEndLetsThePlaylistMoveOnAtOnce() {
    val service = Service().apply { nextReady = false }
    val fade = crossfade(service).apply { smartBeats = 0 }
    fade.moved("a")
    fade.playTo(service, 160000)
    fade.playTo(service, 179950)
    service.pause()
    service.main.wanted = false
    fade.pausedAtEnd()
    service.nowMs = 1
    fade.tick()
    assertNull(service.second)
    assertFalse(service.pauseAtEnd)
    assertTrue(service.main.wanted)
  }

  @Test fun positiveJoinSilencesBothPlayersUntilThePlannedBeatEvenPastFileEnd() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = 2 }
    fade.moved("a")
    fade.playTo(service, 160000)
    val second = service.second!!
    fade.playTo(service, 178150)
    second.output = OutputStamp(1, 1250)
    fade.playTo(service, 179400)
    assertEquals(0f, service.main.level)
    assertEquals(0f, second.level)
    assertTrue(service.pauseAtEnd)
    service.pause()
    fade.pausedAtEnd()
    service.nowMs = 150
    second.output = OutputStamp(1, 2000)
    second.positionMs = 2400
    fade.tick()
    assertSame(second, service.main)
    assertEquals(1f, second.level)
    assertNull(service.second)
    assertFalse(service.pauseAtEnd)
  }

  @Test fun aNewOffsetOrLateAnalysisCannotStrandTheQueueInAnAutomaticPause() {
    for (late in listOf(false, true)) {
      val service = measured().apply { head = if (late) null else BeatEdge(0.0, 0.0, 410.0, .82) }
      val fade = crossfade(service).apply { smartBeats = if (late) 3 else 2 }
      fade.moved("a")
      fade.playTo(service, 160000)
      fade.playTo(service, 179950)
      assertTrue(service.pauseAtEnd)
      service.pause()
      service.main.wanted = false
      fade.pausedAtEnd()
      if (late) service.head = measured().head else fade.smartBeats = 1
      service.nowMs = 50
      fade.tick()
      assertTrue(fade.inPause)
      service.nowMs = if (late) 600 else 200
      fade.tick()
      assertEquals(1, service.promoted)
      assertTrue(service.main.wanted)
    }
  }

  @Test fun anOwnerPauseOrSkipStillCancelsTheCommittedJoin() {
    for (skip in listOf(false, true)) {
      val service = measured().apply { head = BeatEdge(0.0, 0.0, 410.0, .82) }
      val fade = crossfade(service).apply { smartBeats = 2 }
      fade.moved("a")
      fade.playTo(service, 160000)
      fade.playTo(service, 179950)
      service.pause()
      service.main.wanted = false
      fade.pausedAtEnd()
      fade.smartBeats = 1
      fade.cancelPause()
      if (skip) fade.moved("c")
      service.nowMs = 500
      fade.tick()
      assertFalse(fade.inPause)
      assertNull(service.second)
      assertFalse(service.main.wanted)
      assertEquals(0, service.promoted)
    }
  }

  @Test fun aShortPrerollAfterAutomaticPauseChecksTheLastPlayingRoute() {
    for (stamp in listOf(OutputStamp(1, 500), OutputStamp(2, 500), null, OutputStamp(1, 430))) {
      val service = Service().apply {
        tail = BeatEdge(180000.0, 179400.0, 600.0, .9)
        head = BeatEdge(500.0, 500.0, 600.0, .9)
      }
      val fade = crossfade(service).apply { smartBeats = 2 }
      fade.moved("a")
      fade.playTo(service, 160000)
      fade.playTo(service, 179950)
      val incoming = service.second!!
      assertTrue(service.pauseAtEnd)
      service.pause()
      service.main.wanted = false
      service.main.output = null // A paused AudioTrack cannot supply a presentation timestamp.
      fade.pausedAtEnd()
      service.nowMs = 700
      incoming.output = null
      fade.tick()
      assertTrue(incoming.wanted)
      assertEquals(0f, incoming.level)
      service.nowMs = 1200
      incoming.output = stamp
      incoming.positionMs = 500
      fade.tick()
      if (stamp == OutputStamp(1, 500)) {
        assertSame(incoming, service.main)
        assertEquals(1f, incoming.level)
        assertTrue(CrossfadeLog.line(service.outcomes.single(), null, null).contains("start error +0 ms"))
      } else {
        assertEquals(0, service.promoted)
        assertTrue(incoming !== service.second)
        // Two 600 ms beats later, on the same clock past the end of the file.
        val again = service.second!!
        assertEquals(0L, again.positionMs)
        service.nowMs = 1900
        fade.tick()
        assertTrue(again.wanted)
        again.output = OutputStamp(1, 500)
        service.nowMs = 2400
        fade.tick()
        assertSame(again, service.main)
        assertTrue(CrossfadeLog.line(service.outcomes.single(), null, null).contains("second try 2 beats later, start error +0 ms"))
      }
    }
  }

  @Test fun directStartReportsTheFirstPresentationTimeInsteadOfThePlayCommand() {
    val service = measured().apply { head = BeatEdge(0.0, 0.0, 410.0, .82) }
    val fade = crossfade(service).apply { smartBeats = 0 }
    fade.moved("a")
    fade.playTo(service, 160000)
    val incoming = service.second!!
    incoming.output = null
    fade.playTo(service, 179400)
    assertSame(incoming, service.main)
    assertEquals(1f, incoming.level)
    assertTrue(service.outcomes.isEmpty())
    service.nowMs = 100
    incoming.output = OutputStamp(1, 86)
    fade.tick()
    assertTrue(CrossfadeLog.line(service.outcomes.single(), null, null).contains("start error +14 ms"))
  }

  @Test fun lateWakeAfterMutedPrerollNeverOpensOnAnAlreadyMissedAttack() {
    val service = measured()
    val fade = crossfade(service).apply { smartBeats = 0 }
    fade.moved("a")
    fade.playTo(service, 160000)
    fade.playTo(service, 177350)
    val incoming = service.second!!
    incoming.output = OutputStamp(1, 2160)
    fade.playTo(service, 179510)
    assertTrue(incoming !== service.second)
    assertEquals(0, service.promoted)
  }

  private fun crossfade(service: Service, overlapMs: Long = 5000) =
    Crossfade(service).apply { this.overlapMs = overlapMs }

  /** Plays up to [mainMs] of the song on the session's player, and ticks. */
  private fun Crossfade.playTo(service: Service, mainMs: Long) {
    service.main.positionMs = mainMs
    tick()
  }

  @Test
  fun atTheHandoffTheNextSongPlaysOnThePlayerThatStartedItWhichBecomesTheSessionsPlayer() {
    // The next song opens on the second player well ahead, silent and paused at its start.
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 10_000)
    val outgoing = service.main
    crossfade.playTo(service, 137_000)
    val incoming = service.second!!
    assertEquals(listOf<String?>("b"), service.opened)
    assertFalse(incoming.wanted)
    assertEquals(0f, incoming.level)

    // At the handoff it starts playing from where it is, and the session moves to it: no seek.
    crossfade.playTo(service, 170_000)
    assertEquals(1, service.promoted)
    assertSame(incoming, service.main)
    assertSame(outgoing, service.second)
    assertTrue(incoming.wanted)
    assertEquals(0L, incoming.positionMs)
    assertEquals(1f, outgoing.level)
    assertEquals(0f, incoming.level)

    incoming.positionMs = 5000
    outgoing.positionMs = 175_000
    crossfade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, incoming.level, 0.01f)

    incoming.positionMs = 10_000
    outgoing.positionMs = 180_000
    outgoing.ended = true
    crossfade.tick()
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, incoming.level)
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Done(overlapMs = 10_000, lateMs = 0)), service.outcomes)
  }

  /** Plays the outgoing song to its handoff at 2:55 (a 5 s overlap), the next song opened at 2:22. */
  private fun Crossfade.handOff(service: Service): Deck {
    playTo(service, 142_000)
    playTo(service, 175_000)
    return service.second!!
  }

  @Test
  fun atZeroPlaybackStaysGapless() {
    val service = Service().apply { main.positionMs = 177_000 }
    val crossfade = crossfade(service, overlapMs = 0)
    assertNull(crossfade.tick())
    assertTrue(service.opened.isEmpty())
    assertEquals(0, service.promoted)
  }

  @Test
  fun atFifteenSecondsTheOverlapRunsItsWholeLength() {
    // #407's longest setting, on a 3-minute song: the next song asked for and opened at 2:12
    // (30 s before the pre-roll, Core's crossfadePrefetchAt), the handoff at 2:45.
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 15_000)
    crossfade.playTo(service, 131_900)
    assertEquals(0, service.prefetches)
    assertNull(service.second)
    crossfade.playTo(service, 132_000)
    assertEquals(1, service.prefetches)
    val incoming = service.second!!
    crossfade.playTo(service, 164_900)
    assertEquals(0, service.promoted)

    val outgoing = service.main
    crossfade.playTo(service, 165_000)
    assertSame(incoming, service.main)
    incoming.positionMs = 7500
    outgoing.positionMs = 172_500
    crossfade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, incoming.level, 0.01f)
    incoming.positionMs = 15_000
    outgoing.positionMs = 180_000
    outgoing.ended = true
    crossfade.tick()
    assertNull(service.second)
    assertEquals(1f, incoming.level)
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Done(overlapMs = 15_000, lateMs = 0)), service.outcomes)
  }

  @Test
  fun aHandoffTheServiceCantMakeLeavesTheSongGapless() {
    val service = Service().apply { promotable = false }
    val crossfade = crossfade(service)
    crossfade.moved("a")
    val outgoing = service.main
    crossfade.playTo(service, 142_000)
    crossfade.playTo(service, 175_000)
    assertNull(service.second)
    assertSame(outgoing, service.main)
    assertEquals(1f, outgoing.level)
    crossfade.moved("b")
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeEnd.Stopped)), service.outcomes)
  }

  @Test
  fun aSongThatDoesNotMoveOnNaturallyDoesNotFade() {
    // Repeat one, or the last song.
    val service = Service().apply { movesOnNaturally = false }
    val crossfade = crossfade(service)
    crossfade.playTo(service, 142_000)
    crossfade.playTo(service, 175_000)
    assertTrue(service.opened.isEmpty())
    assertEquals(0, service.promoted)
  }

  @Test
  fun repeatOneSetWhileTheNextSongWaitsCancelsTheOverlap() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.playTo(service, 142_000)
    service.movesOnNaturally = false
    crossfade.playTo(service, 175_000)
    assertNull(service.second)
    assertEquals(0, service.promoted)
  }

  @Test
  fun aManualChangeDuringTheFadeSwitchesAtOnce() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.handOff(service)
    crossfade.interrupt(CrossfadeEnd.Moved)
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, service.main.level)
  }

  @Test
  fun anOutgoingSongThatStallsOrFailsIsDroppedSoonAfterTheOverlap() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)
    // It stops moving 1 s into the fade (an error, or a stream that stalls), never ending.
    outgoing.positionMs = 176_000
    outgoing.sounding = false

    service.main.positionMs = 5000
    crossfade.tick()
    assertTrue(service.fadesEnded.isEmpty())

    service.main.positionMs = 7000
    crossfade.tick()
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, service.main.level)
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Cut(CrossfadeEnd.Stalled, elapsedMs = 0, overlapMs = 5000)), service.outcomes)

    // The next song ending on its own fades as usual.
    crossfade.handOff(service)
    assertEquals(2, service.promoted)
  }

  @Test
  fun aManualChangeBeforeTheOverlapClosesTheWaitingNextSong() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.playTo(service, 172_000)
    crossfade.interrupt(CrossfadeEnd.Moved)
    assertNull(service.second)
    assertTrue(service.fadesEnded.isEmpty())
    assertEquals(0, service.promoted)
  }

  @Test
  fun pausingDuringTheFadePausesBothSongs() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)

    service.mainWantsToPlay = false
    crossfade.onPlayingChanged()
    assertFalse(outgoing.wanted)
    assertNull(crossfade.tick())

    service.mainWantsToPlay = true
    crossfade.onPlayingChanged()
    assertTrue(outgoing.wanted)
  }

  @Test
  fun aPauseBeforeTheHandoffKeepsTheNextSongWaiting() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.playTo(service, 172_000)
    val incoming = service.second!!

    service.mainWantsToPlay = false
    crossfade.onPlayingChanged()
    crossfade.playTo(service, 175_000)
    assertNull(crossfade.tick())
    assertSame(incoming, service.second)
    assertFalse(incoming.wanted)
    assertEquals(0, service.promoted)

    service.mainWantsToPlay = true
    crossfade.onPlayingChanged()
    crossfade.tick()
    assertSame(incoming, service.main)
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aShortSongFadesOverHalfItsLength() {
    val service = Service().apply { mainDurationMs = 6000 }
    val crossfade = crossfade(service, overlapMs = 10_000)
    crossfade.playTo(service, 1000)
    crossfade.playTo(service, 3000)
    assertEquals(1, service.promoted)
  }

  @Test
  fun aSongOfUnknownLengthPlaysThrough() {
    val service = Service().apply { mainDurationMs = null }
    val crossfade = crossfade(service)
    crossfade.playTo(service, 179_000)
    assertTrue(service.opened.isEmpty())
  }

  @Test
  fun theNextSongIsMadeReadyWellBeforeTheOverlap() {
    // 3 minutes, a 10 s overlap: 30 s before the pre-roll (Core's crossfadePrefetchAt).
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 10_000)
    crossfade.playTo(service, 136_900)
    assertEquals(0, service.prefetches)
    assertTrue(service.opened.isEmpty())
    crossfade.playTo(service, 137_000)
    assertEquals(1, service.prefetches)
    assertEquals(listOf<String?>("b"), service.opened)
    crossfade.playTo(service, 150_000)
    assertEquals(1, service.prefetches)
    assertEquals(listOf<String?>("b"), service.opened)
  }

  @Test
  fun aQueueSyncReportingTheSameSongAgainDoesntAskForTheNextOneAgain() {
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 10_000)
    assertTrue(crossfade.moved("a"))
    crossfade.playTo(service, 137_000)
    assertEquals(1, service.prefetches)
    val incoming = service.second
    // JS syncs the queue: the player reports the song it's on again.
    assertFalse(crossfade.moved("a"))
    crossfade.playTo(service, 140_000)
    assertEquals(1, service.prefetches)
    assertSame(incoming, service.second)
    // Another song: its next one is asked for in its turn.
    assertTrue(crossfade.moved("c"))
    crossfade.playTo(service, 137_000)
    assertEquals(2, service.prefetches)
  }

  @Test
  fun onlyAMoveToAnotherSongCountsAsTheSongChanging() {
    // The service turns the next song's preload off again only when the song changes.
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 172_000)
    assertFalse(crossfade.moved("a"))
    crossfade.playTo(service, 175_000)
    assertEquals(1, service.promoted)
    // A queue sync on the new session's player reports the song faded into.
    assertFalse(crossfade.moved("b"))
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aLateNextSongKeepsTheOutgoingOneAtFullVolumeThenOverlapsForWhatIsLeft() {
    val service = Service().apply { nextReady = false }
    val crossfade = crossfade(service, overlapMs = 10_000)
    val outgoing = service.main
    crossfade.playTo(service, 167_000)
    val incoming = service.second!!

    // The overlap should begin at 2:50, but the next song isn't buffered.
    crossfade.playTo(service, 170_000)
    crossfade.playTo(service, 172_000)
    assertEquals(0, service.promoted)
    assertEquals(1f, outgoing.level)
    assertTrue(service.fadesEnded.isEmpty())

    // Buffered 4 s late: the two overlap for the 6 s left.
    incoming.ready = true
    crossfade.playTo(service, 174_000)
    assertSame(incoming, service.main)
    assertEquals(1f, outgoing.level)

    incoming.positionMs = 3000
    outgoing.positionMs = 177_000
    crossfade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, incoming.level, 0.01f)
    assertTrue(service.outcomes.isEmpty())
    incoming.positionMs = 6000
    outgoing.positionMs = 180_000
    outgoing.ended = true
    crossfade.tick()
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Done(overlapMs = 6000, lateMs = 4000)), service.outcomes)
  }

  @Test
  fun aNextSongNeverReadyBeforeTheEndPlaysGaplessWithNoFadeOut() {
    val service = Service().apply { nextReady = false }
    val crossfade = crossfade(service, overlapMs = 10_000)
    crossfade.moved("a")
    crossfade.playTo(service, 167_000)
    crossfade.playTo(service, 175_000)
    crossfade.playTo(service, 179_100)
    assertNull(service.second)
    assertEquals(0, service.promoted)
    assertEquals(1f, service.main.level)
    crossfade.moved("b")
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeSkip.NotReady, lateMs = 9100)), service.outcomes)
  }

  @Test
  fun aNextSongThatStallsRightAfterTheHandoffWaitsWithTheOutgoingOneAtFullVolume() {
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 10_000)
    val outgoing = service.main
    crossfade.playTo(service, 167_000)
    crossfade.playTo(service, 170_000)
    val incoming = service.main

    // The incoming song, ready a moment ago, doesn't sound yet.
    incoming.sounding = false
    outgoing.positionMs = 172_000
    crossfade.tick()
    assertEquals(1f, outgoing.level)
    assertEquals(0f, incoming.level)

    // It sounds 4 s late: the overlap is the 6 s left, both fading together.
    incoming.sounding = true
    outgoing.positionMs = 174_000
    crossfade.tick()
    assertEquals(1f, outgoing.level, 0.01f)
    incoming.positionMs = 3000
    outgoing.positionMs = 177_000
    crossfade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, incoming.level, 0.01f)
    assertTrue(service.outcomes.isEmpty())
    incoming.positionMs = 6000
    outgoing.positionMs = 180_000
    outgoing.ended = true
    crossfade.tick()
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Done(overlapMs = 6000, lateMs = 4000)), service.outcomes)
  }

  @Test
  fun aNextSongThatSoundsOnlyAfterTheOutgoingOneEndedStartsAtFullVolume() {
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 10_000)
    val outgoing = service.main
    crossfade.playTo(service, 167_000)
    crossfade.playTo(service, 170_000)
    val incoming = service.main
    incoming.sounding = false
    outgoing.positionMs = 179_000
    crossfade.tick()
    assertEquals(1f, outgoing.level)

    outgoing.positionMs = 180_000
    outgoing.ended = true
    crossfade.tick()
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, incoming.level)
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeSkip.NotReady, lateMs = 10_000)), service.outcomes)
  }

  @Test
  fun theQueueSyncAfterTheHandoffKeepsTheOverlapGoing() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)

    // The session's player reports the song being faded into, again and again.
    crossfade.moved("b")
    crossfade.moved("b")
    service.main.positionMs = 2500
    outgoing.positionMs = 177_500
    crossfade.tick()
    assertSame(outgoing, service.second)
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertTrue(service.fadesEnded.isEmpty())
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aMoveToAnotherSongDuringTheOverlapEndsItAndSaysWhy() {
    // A skip, picking a song, or the song being faded into replaced.
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.handOff(service)
    crossfade.moved("c")
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, service.main.level)
    assertEquals(
      listOf(
        CrossfadeOutcome.Cut(CrossfadeEnd.Moved, elapsedMs = 0, overlapMs = null),
        CrossfadeOutcome.Skipped(CrossfadeSkip.Early),
      ),
      service.outcomes,
    )
  }

  @Test
  fun theNextSongReplacedWhileItWaitsOpensTheNewOneAndFadesIntoIt() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 172_000)

    // A queue sync mid-way: the next song gone for a moment, then another in its place.
    service.movesOnNaturally = false
    crossfade.playTo(service, 172_500)
    assertNull(service.second)
    service.movesOnNaturally = true
    service.nextKey = "d"
    crossfade.moved("a")
    crossfade.playTo(service, 173_000)
    assertEquals(listOf<String?>("b", "d"), service.opened)
    val incoming = service.second!!

    // Replaced again, without a gap.
    service.nextKey = "e"
    crossfade.playTo(service, 173_500)
    assertEquals(listOf<String?>("b", "d", "e"), service.opened)
    assertTrue(incoming !== service.second)

    crossfade.playTo(service, 175_000)
    assertEquals(1, service.promoted)
    assertFalse(crossfade.moved("e"))
    assertEquals(1, service.promoted)
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aRebufferOfTheSessionsPlayerAtTheHandoffWaitsForIt() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.playTo(service, 172_000)
    val incoming = service.second!!

    service.main.sounding = false
    crossfade.playTo(service, 175_000)
    assertSame(incoming, service.second)
    assertEquals(0, service.promoted)

    service.main.sounding = true
    crossfade.playTo(service, 175_000)
    assertSame(incoming, service.main)
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aNextSongStillBeingSearchedOpensNothingUntilTheSearchEnds() {
    val service = Service().apply { nextSearching = true }
    val crossfade = crossfade(service)
    crossfade.playTo(service, 142_000)
    assertTrue(service.opened.isEmpty())
    // Found: the player's next song is the one searched for.
    service.nextSearching = false
    service.nextKey = "found"
    crossfade.playTo(service, 143_000)
    assertEquals(listOf<String?>("found"), service.opened)

    // A search starting again while it waits closes it.
    service.nextSearching = true
    crossfade.playTo(service, 144_000)
    assertNull(service.second)
  }

  @Test
  fun aStallOfTheMainThreadDuringTheOverlapLandsTheFadesWhereTheyShouldBe() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)
    service.main.positionMs = 500
    outgoing.positionMs = 175_500
    crossfade.tick()

    // No tick for 2 s; both players kept going.
    service.main.positionMs = 2500
    outgoing.positionMs = 177_500
    crossfade.tick()
    assertSame(outgoing, service.second)
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, service.main.level, 0.01f)
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun aStallOfTheMainThreadAcrossTheHandoffStillOverlapsForWhatIsLeft() {
    val service = Service()
    val crossfade = crossfade(service, overlapMs = 4000)
    val outgoing = service.main
    crossfade.playTo(service, 173_000)
    // The next tick comes 3 s late, 2.1 s past the handoff.
    crossfade.playTo(service, 178_100)
    assertEquals(1, service.promoted)
    service.main.positionMs = 950
    outgoing.positionMs = 179_050
    crossfade.tick()
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(0.707f, service.main.level, 0.01f)
  }

  @Test
  fun aSeekOrAPlayerErrorDuringTheOverlapEndsItAndSaysWhy() {
    for (why in listOf(CrossfadeEnd.Seek, CrossfadeEnd.Error)) {
      val service = Service()
      val crossfade = crossfade(service)
      crossfade.handOff(service)
      crossfade.interrupt(why)
      assertNull(service.second)
      assertEquals(1f, service.main.level)
      assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Cut(why, elapsedMs = 0, overlapMs = null)), service.outcomes)
    }
  }

  @Test
  fun aBriefRebufferOfTheIncomingSongDuringTheOverlapKeepsBothGoing() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)
    service.main.positionMs = 1000
    outgoing.positionMs = 176_000
    crossfade.tick()

    // The incoming song rebuffers for 1 s; the outgoing one fades on.
    service.main.sounding = false
    outgoing.positionMs = 177_000
    crossfade.tick()
    assertSame(outgoing, service.second)
    assertEquals(gainAt(0.6f), outgoing.level, 0.01f)

    service.main.sounding = true
    service.main.positionMs = 1500
    outgoing.positionMs = 177_500
    crossfade.tick()
    assertSame(outgoing, service.second)
    assertEquals(0.707f, outgoing.level, 0.01f)
    assertEquals(gainAt(0.3f), service.main.level, 0.01f)
    assertTrue(service.outcomes.isEmpty())
  }

  @Test
  fun anOverlapEndsByTheClockEvenIfTheMainPlayersPositionStopsAdvancing() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)
    service.main.positionMs = 1000
    outgoing.positionMs = 176_000
    service.nowMs = 1000
    crossfade.tick()

    // Neither position moves again, though both report playing.
    service.nowMs = 6900
    crossfade.tick()
    assertSame(outgoing, service.second)
    service.nowMs = 7000
    crossfade.tick()
    assertNull(service.second)
    assertEquals(listOf<String?>("a"), service.fadesEnded)
    assertEquals(1f, service.main.level)
  }

  @Test
  fun aPauseDuringTheOverlapDoesntCountAgainstItsClock() {
    val service = Service()
    val crossfade = crossfade(service)
    val outgoing = crossfade.handOff(service)
    service.main.positionMs = 1000
    outgoing.positionMs = 176_000
    crossfade.tick()

    service.nowMs = 1000
    service.mainWantsToPlay = false
    crossfade.onPlayingChanged()
    crossfade.tick()
    service.nowMs = 60_000
    service.mainWantsToPlay = true
    crossfade.onPlayingChanged()
    crossfade.tick()
    assertSame(outgoing, service.second)
    service.nowMs = 65_000
    crossfade.tick()
    assertNull(service.second)
  }

  /** Plays song "a" from [fromMs] to [toMs] in [stepMs] steps with ticks, then the player moves to [to]. */
  private fun Crossfade.songChange(service: Service, fromMs: Long, toMs: Long, to: String = "b", stepMs: Long = 1000) {
    moved("a")
    var at = fromMs
    while (at <= toMs) {
      playTo(service, at)
      at += stepMs
    }
    // Back to "a": repeat one starting it again.
    moved(to, restarted = to == "a")
  }

  @Test
  fun everySongChangeWithoutAnOverlapLogsTheRuleThatSkippedIt() {
    fun skipped(why: CrossfadeReason, lateMs: Long = 0) = listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(why, lateMs))

    Service().let { service ->
      crossfade(service, overlapMs = 0).songChange(service, 170_000, 179_000)
      assertEquals(skipped(CrossfadeSkip.Off), service.outcomes)
    }
    Service().let { service ->
      service.main.sounding = false
      crossfade(service).songChange(service, 170_000, 179_000)
      assertEquals(skipped(CrossfadeSkip.NotPlaying), service.outcomes)
    }
    Service().let { service ->
      service.mainDurationMs = null
      crossfade(service).songChange(service, 170_000, 179_000)
      assertEquals(skipped(CrossfadeSkip.UnknownLength), service.outcomes)
    }
    Service().let { service ->
      // Picked up 1 s before the end: too late to wait for the next song.
      crossfade(service).songChange(service, 179_000, 179_000)
      assertEquals(skipped(CrossfadeSkip.PastHandoff), service.outcomes)
    }
    Service().let { service ->
      service.movesOnNaturally = false
      crossfade(service).songChange(service, 170_000, 179_000, to = "a")
      assertEquals(skipped(CrossfadeSkip.NoNext), service.outcomes)
    }
    Service().let { service ->
      // A skip mid-song.
      crossfade(service).songChange(service, 100_000, 100_000, to = "c")
      assertEquals(skipped(CrossfadeSkip.Early), service.outcomes)
    }
    Service().let { service ->
      service.nextReady = false
      crossfade(service).songChange(service, 170_000, 179_500, stepMs = 500)
      assertEquals(skipped(CrossfadeSkip.NotReady, lateMs = 4500), service.outcomes)
    }
    Service().let { service ->
      service.nextSearching = true
      crossfade(service).songChange(service, 170_000, 179_500, stepMs = 500)
      assertEquals(skipped(CrossfadeSkip.Searching), service.outcomes)
    }
    Service().let { service ->
      // A skip while the next song waits.
      crossfade(service).songChange(service, 172_000, 173_000, to = "c")
      assertEquals(skipped(CrossfadeSkip.WhileWaiting), service.outcomes)
    }
  }

  @Test
  fun anOverlapCutShortLogsHowLongItRanThenTheSkipLogsItsOwnChange() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.handOff(service)
    crossfade.tick()
    service.nowMs = 2000
    crossfade.moved("c")
    assertEquals(
      listOf(
        CrossfadeOutcome.Cut(CrossfadeEnd.Moved, elapsedMs = 2000, overlapMs = 5000),
        CrossfadeOutcome.Skipped(CrossfadeSkip.Early),
      ),
      service.outcomes,
    )
  }

  @Test
  fun aSkipNamesWhatChangedTheSong() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 100_000)
    crossfade.moved("c", cause = NEXT)
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeSkip.Early, cause = NEXT)), service.outcomes)
  }

  @Test
  fun aMoveThatCutsTheOverlapNamesWhatMovedThePlayerOnBothLines() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.handOff(service)
    crossfade.moved("c", cause = NEXT)
    assertEquals(
      listOf(
        CrossfadeOutcome.Cut(CrossfadeEnd.Moved, elapsedMs = 0, overlapMs = null, cause = NEXT),
        CrossfadeOutcome.Skipped(CrossfadeSkip.Early, cause = NEXT),
      ),
      service.outcomes,
    )
  }

  @Test
  fun aSeekThatCutsTheOverlapNamesWhereItCameFrom() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.handOff(service)
    crossfade.interrupt(CrossfadeEnd.Seek, SCRUBBER)
    assertEquals(
      listOf<CrossfadeOutcome>(CrossfadeOutcome.Cut(CrossfadeEnd.Seek, elapsedMs = 0, overlapMs = null, cause = SCRUBBER)),
      service.outcomes,
    )
  }

  @Test
  fun aSeekPastTheHandoffBeforeTheNextSongOpensNamesWhereItCameFrom() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 100_000)
    // Scrubbed to 3 s before the end, before the next song opened.
    crossfade.interrupt(CrossfadeEnd.Seek, SCRUBBER)
    crossfade.playTo(service, 177_000)
    crossfade.moved("b", cause = CrossfadeCause.SongEnded)
    assertEquals(
      listOf<CrossfadeOutcome>(
        CrossfadeOutcome.Skipped(CrossfadeSkip.PastHandoff, cause = CrossfadeCause.SongEnded, seekFrom = SCRUBBER),
      ),
      service.outcomes,
    )
  }

  @Test
  fun aSeekThatLandedBeforeTheHandoffIsntNamedWhenTheSongPassesItLater() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 100_000)
    crossfade.interrupt(CrossfadeEnd.Seek, SCRUBBER)
    crossfade.playTo(service, 120_000)
    // The next song is searched until the song is past its handoff point.
    service.nextSearching = true
    crossfade.playTo(service, 172_000)
    crossfade.playTo(service, 176_000)
    service.nextSearching = false
    crossfade.playTo(service, 177_000)
    crossfade.moved("b", cause = CrossfadeCause.SongEnded)
    assertEquals(
      listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeSkip.PastHandoff, cause = CrossfadeCause.SongEnded)),
      service.outcomes,
    )
  }

  @Test
  fun previousTwiceWhileTheNextSongWaitsNamesTheRestartAndTheMove() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.playTo(service, 172_000)
    crossfade.interrupt(CrossfadeEnd.Seek, RESTART)
    crossfade.moved("z", cause = PREVIOUS)
    assertEquals(
      listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeEnd.Seek, cause = PREVIOUS, seekFrom = RESTART)),
      service.outcomes,
    )
  }

  @Test
  fun aSongChangeWhileTheSongWasntPlayingSaysWhy() {
    fun changeWhile(setUp: Service.() -> Unit): List<CrossfadeOutcome> {
      val service = Service().apply(setUp)
      crossfade(service).songChange(service, 100_000, 100_000, to = "c")
      return service.outcomes
    }
    fun skipped(why: CrossfadeReason) = listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(why))

    assertEquals(skipped(CrossfadeSkip.Buffering), changeWhile { main.sounding = false; main.buffering = true })
    assertEquals(skipped(CrossfadeSkip.Paused), changeWhile { main.sounding = false; pause() })
    assertEquals(
      skipped(CrossfadeSkip.PausedForSearch),
      changeWhile { main.sounding = false; pause(); mainPausedForSearch = true },
    )
    // A call, or another app, holding playback back.
    assertEquals(skipped(CrossfadeSkip.HeldBack), changeWhile { main.sounding = false; mainWantsToPlay = false })
    assertEquals(skipped(CrossfadeSkip.NotPlaying), changeWhile { main.sounding = false })
  }

  @Test
  fun aSongChangeWhileTheNextSongWaitsSaysSo() {
    val service = Service()
    crossfade(service).songChange(service, 172_000, 173_000, to = "c")
    assertEquals(listOf<CrossfadeOutcome>(CrossfadeOutcome.Skipped(CrossfadeSkip.WhileWaiting)), service.outcomes)
  }

  @Test
  fun aSyncReportingTheSameSongAgainLogsNoChange() {
    val service = Service()
    val crossfade = crossfade(service)
    crossfade.moved("a")
    crossfade.moved("a")
    crossfade.moved("a")
    assertTrue(service.outcomes.isEmpty())
  }

  private companion object {
    val NEXT = CrossfadeCause("Next")
    val PREVIOUS = CrossfadeCause("Previous")
    val RESTART = CrossfadeCause("Previous restarting the song")
    val SCRUBBER = CrossfadeCause("the scrubber")
  }

  /** Equal-power gain [fraction] of the way into a fade-in, worked out by hand: sin(fraction Ã— 90Â°). */
  private fun gainAt(fraction: Float): Float =
    when (fraction) {
      0.3f -> 0.454f
      0.6f -> 0.809f
      else -> error("no worked value for $fraction")
    }
}
