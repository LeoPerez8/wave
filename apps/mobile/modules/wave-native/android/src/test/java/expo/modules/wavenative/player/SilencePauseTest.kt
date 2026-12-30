package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SilencePauseTest {
  /** A phone whose clock runs the scheduled checks, and whose player reports back as the service does. */
  private class Phone : SilencePauseHost {
    override var nowMs = 0L
    override var playing = false
    override var key: String? = "a"
    override var silent = false
    override var outputs = emptySet<Int>()
    override var otherAudio = false
    var gaveUp = 0
    private var dueAtMs: Long? = null
    val rule = SilencePause(this)

    override fun pause() {
      playing = false
      rule.check()
    }

    override fun resume() = play()

    override fun schedule(delayMs: Long?) {
      dueAtMs = delayMs?.let { nowMs + it }
    }

    override fun gaveUp() {
      gaveUp++
    }

    fun play() {
      playing = true
      rule.played()
    }

    fun ownerPlays() {
      rule.ownerCommand()
      play()
    }

    fun volume(level: Int) {
      silent = level == 0
      rule.check()
    }

    fun pass(ms: Long) {
      val end = nowMs + ms
      while (true) {
        val due = dueAtMs?.takeIf { it <= end } ?: break
        nowMs = due
        dueAtMs = null
        rule.check()
      }
      nowMs = end
    }
  }

  private fun playing() = Phone().apply { ownerPlays() }

  private fun pausedByVolume() = playing().apply {
    volume(0)
    pass(1_000)
    assertFalse(playing)
    assertTrue(rule.waiting)
  }

  @Test fun aSecondAtZeroPauses() {
    val phone = playing()
    phone.volume(0)
    phone.pass(999)
    assertTrue(phone.playing)
    phone.pass(1)
    assertFalse(phone.playing)
  }

  @Test fun passingThroughZeroPlaysOn() {
    val phone = playing()
    phone.volume(0)
    phone.pass(900)
    phone.volume(1)
    phone.pass(60_000)
    assertTrue(phone.playing)
  }

  @Test fun theVolumeRisingWithinTenMinutesPlaysOn() {
    val phone = pausedByVolume()
    phone.pass(599_999)
    phone.volume(1)
    assertTrue(phone.playing)
    assertFalse(phone.rule.waiting)
    phone.volume(0)
    phone.pass(1_000)
    assertFalse(phone.playing)
  }

  @Test fun afterTenMinutesItStaysPaused() {
    val phone = pausedByVolume()
    phone.pass(600_000)
    assertEquals(1, phone.gaveUp)
    phone.volume(5)
    assertFalse(phone.playing)
  }

  @Test fun aDeadlineMissedInDeepSleepStillCounts() {
    val phone = pausedByVolume()
    phone.nowMs += 700_000
    phone.volume(5)
    assertFalse(phone.playing)
    assertEquals(1, phone.gaveUp)
  }

  @Test fun playPressedAtZeroPlaysUntilTheVolumeRisesAndDropsAgain() {
    val phone = pausedByVolume()
    phone.ownerPlays()
    phone.pass(60_000)
    phone.key = "b"
    phone.rule.check()
    phone.pass(60_000)
    assertTrue(phone.playing)
    phone.volume(3)
    phone.volume(0)
    phone.pass(1_000)
    assertFalse(phone.playing)
  }

  @Test fun theServiceGoingOnByItselfDoesNotAllowTheSilence() {
    val phone = playing()
    phone.rule.goingOnByItself()
    phone.playing = false
    phone.volume(0)
    phone.pass(5_000)
    phone.play()
    assertFalse(phone.playing)
    assertTrue(phone.rule.waiting)
  }

  @Test fun aSongFoundAfterASearchDoesNotAllowTheSilence() {
    val phone = playing()
    phone.rule.ownerCommand()
    phone.rule.paused(forSearch = true)
    phone.playing = false
    phone.volume(0)
    phone.pass(5_000)
    phone.ownerPlays()
    assertFalse(phone.playing)
    assertTrue(phone.rule.waiting)
  }

  @Test fun aPauseByHandDuringASearchMakesTheNextPlayTheOwners() {
    val phone = playing()
    phone.rule.paused(forSearch = true)
    phone.playing = false
    phone.volume(0)
    phone.rule.paused(forSearch = false)
    phone.ownerPlays()
    phone.pass(5_000)
    assertTrue(phone.playing)
  }

  @Test fun aCrossfadesHandoffAtZeroStillPauses() {
    val phone = playing()
    phone.playing = false
    phone.volume(0)
    phone.pass(5_000)
    phone.playing = true
    phone.key = "b"
    phone.rule.handedOver()
    phone.pass(0)
    assertFalse(phone.playing)
    phone.volume(5)
    assertTrue(phone.playing)
  }

  @Test fun theQueueMovingOnAsThePauseLandsKeepsTheWait() {
    val phone = pausedByVolume()
    phone.key = "b"
    phone.rule.movedOn()
    phone.rule.check()
    phone.volume(5)
    assertTrue(phone.playing)
  }

  @Test fun theCarConnectingEndsTheWait() {
    val phone = pausedByVolume()
    phone.rule.outputChanged()
    phone.volume(5)
    assertFalse(phone.playing)
    assertEquals(1, phone.gaveUp)
  }

  @Test fun anOwnerCommandEndsTheWait() {
    val phone = pausedByVolume()
    phone.rule.ownerCommand()
    phone.volume(5)
    assertFalse(phone.playing)
    assertEquals(0, phone.gaveUp)
  }

  @Test fun anotherSongEndsTheWait() {
    val phone = pausedByVolume()
    phone.key = "b"
    phone.volume(5)
    assertFalse(phone.playing)
    assertEquals(0, phone.gaveUp)
  }

  @Test fun anOutputConnectingOrDisconnectingEndsTheWait() {
    val phone = pausedByVolume()
    phone.outputs = setOf(7)
    phone.volume(5)
    assertFalse(phone.playing)
    assertFalse(phone.rule.waiting)
    assertEquals(1, phone.gaveUp)
  }

  @Test fun anotherAppsMusicKeepsTheAudio() {
    val phone = pausedByVolume()
    phone.otherAudio = true
    phone.volume(5)
    assertFalse(phone.playing)
    assertEquals(1, phone.gaveUp)
    phone.otherAudio = false
    phone.volume(6)
    assertFalse(phone.playing)
  }

  @Test fun aPauseByHandAtZeroNeverWaits() {
    val phone = playing()
    phone.volume(0)
    phone.pass(500)
    phone.rule.ownerCommand()
    phone.playing = false
    phone.rule.check()
    phone.pass(5_000)
    phone.volume(5)
    assertFalse(phone.playing)
  }
}
