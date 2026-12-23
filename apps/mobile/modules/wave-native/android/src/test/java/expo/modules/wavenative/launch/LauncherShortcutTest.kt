package expo.modules.wavenative.launch

import android.content.ComponentName
import android.content.Intent
import expo.modules.wavenative.locale.NativeText
import expo.modules.wavenative.recognize.RecognizeShortcutActivity
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class LauncherShortcutTest {
  private val context = RuntimeEnvironment.getApplication()
  private val launcher = ComponentName(context, "dev.leoperez.wave.Icon")

  @After fun english() = NativeText.publish("en")

  private fun published() =
    LauncherShortcut.entries.map { it.info(context, launcher) { android.R.drawable.ic_menu_search } }

  @Test fun `Recognize Song keeps its id, target and first place, with Search and Shuffle Favorites after it`() {
    assertEquals(
      listOf(
        listOf("wave_recognize_song", 0, "dev.leoperez.wave.action.RECOGNIZE"),
        listOf("wave_search", 1, "dev.leoperez.wave.action.SEARCH"),
        listOf("wave_shuffle_favorites", 2, "dev.leoperez.wave.action.SHUFFLE_FAVORITES"),
      ),
      published().map { listOf(it.id, it.rank, it.intent.action) },
    )
    for (shortcut in published()) {
      assertEquals(
        ComponentName(context.packageName, "expo.modules.wavenative.recognize.RecognizeShortcutActivity"),
        shortcut.intent.component,
      )
    }
  }

  @Test fun `labels follow Wave's language`() {
    assertEquals(listOf("Recognize Song", "Search", "Shuffle Favorites"), published().map { it.shortLabel })
    NativeText.publish("pt-BR")
    assertEquals(listOf("Reconhecer música", "Buscar", "Favoritas no aleatório"), published().map { it.shortLabel })
  }

  /** What picking a shortcut starts, given the intent [action] and [flags] it came with. */
  private fun forwarded(action: String, flags: Int = 0): Intent? {
    val intent = Intent(action).addFlags(flags)
    val activity = Robolectric.buildActivity(RecognizeShortcutActivity::class.java, intent).create().get()
    assertTrue(activity.isFinishing)
    return shadowOf(activity).nextStartedActivity
  }

  @Test fun `each is handed to Wave's running task, never from Recents, and nothing else is`() {
    for (shortcut in LauncherShortcut.entries) {
      val sent = forwarded(shortcut.action)!!
      assertEquals(shortcut.action, sent.action)
      assertEquals("${context.packageName}.MainActivity", sent.component!!.className)
      assertTrue(sent.flags and Intent.FLAG_ACTIVITY_SINGLE_TOP != 0)
      assertNull(forwarded(shortcut.action, Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
    }
    assertNull(forwarded("dev.leoperez.wave.action.RECOGNIZE_MATCH"))
  }
}
