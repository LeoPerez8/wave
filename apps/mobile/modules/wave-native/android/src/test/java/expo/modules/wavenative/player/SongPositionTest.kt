package expo.modules.wavenative.player

import org.junit.Assert.assertEquals
import org.junit.Test

class SongPositionTest {
  /** What the player reports at [ms]: its position the last time its thread woke. */
  private fun reported(ms: Long, every: Long = 270) = ms / every * every

  @Test fun followsTheOutputBetweenReportsAndPastItsLastTimestamp() {
    val song = SongPosition()
    // The output opened 5 s into the song.
    fun at(ms: Long, output: Long?, every: Long) = song.at(reported(ms, every), output, ms, true).toDouble()
    for (ms in 5000L..58_000L step 1003) at(ms, ms - 5000, 270)
    for (ms in 58_000L..60_000L step 97) at(ms, ms - 5000, 270)
    for (ms in 60_000L..61_000L step 7) assertEquals(ms.toDouble(), at(ms, ms - 5000, 270), 10.0)
    // The last samples play out: no timestamps, and a report a second.
    for (ms in 61_000L..65_000L step 7) assertEquals(ms.toDouble(), at(ms, null, 1000), 10.0)
  }

  @Test fun forgetsATimestampGoneWrong() {
    val song = SongPosition()
    song.at(1000, 850, 1000, true)
    for (ms in 1100L..9000L step 97) song.at(reported(ms), ms, ms, true)
    assertEquals(9000.0, song.at(reported(9000), 9000, 9000, true).toDouble(), 20.0)
  }

  @Test fun startsAgainAfterASeekAndAtTheNextSong() {
    val song = SongPosition()
    for (ms in 0L..30_000L step 100) song.at(ms, ms, ms, true)
    // A seek back reopens the output.
    assertEquals(10_000L, song.at(10_000, 0, 30_100, true))
    assertEquals(12_000L, song.at(11_900, 2000, 32_100, true))
    // The next song plays on the same output.
    assertEquals(40L, song.at(40, 190_000, 220_100, true))
    assertEquals(1040L, song.at(900, 191_000, 221_100, true))
  }

  @Test fun withoutAnOutputClockItIsThePlayersReport() {
    val song = SongPosition()
    assertEquals(500L, song.at(500, null, 500, true))
    assertEquals(700L, song.at(700, 200, 700, true))
    // Paused and reset by the player's owner, asked again only once it plays on.
    song.reset()
    assertEquals(710L, song.at(710, null, 9000, true))
    // The song's last samples play out with no timestamps: real time from there.
    assertEquals(910L, song.at(710, null, 9200, true))
    assertEquals(1000L, song.at(1000, 150, 9300, true))
    assertEquals(1100L, song.at(1000, 250, 9400, true))
  }
}
