package expo.modules.wavenative

import android.app.Activity
import android.graphics.Bitmap
import android.os.Looper
import android.widget.FrameLayout
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class ListPictureTest {
  private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
  private val list = FrameLayout(activity).also {
    activity.setContentView(it)
    pass(50)
  }

  private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

  private fun standing(longestMs: Long = 6000, gone: () -> Unit = {}) =
    ListPicture.Standing(list, Bitmap.createBitmap(list.width, list.height, Bitmap.Config.ARGB_8888), longestMs) { gone() }

  @Test fun aStallNeverEndsTheFadeUnseen() {
    val fade = ListPictureFade(180.0)
    // The frame that mounts the rows is late, and so is the one that draws them.
    assertEquals(1f, fade.at(900.0))
    assertEquals(1f, fade.at(1800.0))
    val shown = generateSequence(2700.0) { it + 900 }.map(fade::at).takeWhile { it > 0f }.toList()
    assertTrue("$shown", shown.size >= 5)
    assertTrue("$shown", shown.first() > 0.8f)
    assertEquals(shown.sortedDescending(), shown)
  }

  @Test fun onTimeTheFadeTakesItsOwnLength() {
    val fade = ListPictureFade(180.0)
    val frames = generateSequence(0.0) { it + 16 }.map(fade::at).takeWhile { it > 0f }.count()
    assertEquals(180.0, (frames - 2) * 16.0, 16.0)
  }

  @Test fun thePictureStandsWholeUntilItsFadeAndThenGoes() {
    var gone = 0
    val picture = standing(gone = { gone++ })
    pass(3000)
    assertEquals(255, picture.alpha)
    assertFalse(picture.fading)
    var answered = 0
    picture.fade(180.0) { answered++ }
    assertEquals(0, answered)
    pass(1000)
    assertEquals(listOf(1, 1), listOf(gone, answered))
    picture.fade(180.0) { answered++ }
    assertEquals("asked again, it answers", 2, answered)
  }

  @Test fun aPictureNobodyEndsGoesByItself() {
    var gone = 0
    standing(longestMs = 6000, gone = { gone++ })
    pass(5000)
    assertEquals(0, gone)
    pass(1500)
    assertEquals(1, gone)
  }

  @Test fun anotherSizeOrAListTakenAwayEndsIt() {
    var gone = 0
    standing(gone = { gone++ })
    list.layout(0, 0, list.width, list.height - 10)
    pass(50)
    assertEquals(1, gone)
    standing(gone = { gone++ })
    activity.setContentView(FrameLayout(activity))
    assertEquals(2, gone)
  }

  @Test fun everyCallAnswers() {
    val away = FrameLayout(activity)
    var covered: Boolean? = null
    ListPicture.cover(activity, away) { covered = it }
    assertEquals(false, covered)
    // Asked for its end while it is copied, a picture never comes after it.
    covered = null
    ListPicture.cover(activity, list) { covered = it }
    assertNull(covered)
    var gone = false
    ListPicture.uncover(180.0) { gone = true }
    assertTrue(gone)
    assertEquals(false, covered)
  }
}
