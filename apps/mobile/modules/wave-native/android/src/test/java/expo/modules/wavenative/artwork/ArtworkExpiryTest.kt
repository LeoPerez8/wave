package expo.modules.wavenative.artwork

import expo.modules.wavenative.Fixtures
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ArtworkExpiryTest {
  @Test fun onlyOldGroupsAreRemovedAndTheyCanBeStoredAgain() {
    val dir = Fixtures.tempDir()
    val store = ArtworkStore(dir) { _, thumb -> thumb.writeText("a"); ArtworkPalette() }
    val image = Fixtures.cover()
    val info = store.store(image)!!
    val custom = File(dir, "playlists/${info.hash}.jpg")
    custom.parentFile.mkdirs()
    custom.writeText("mine")
    val expiry = ArtworkExpiry(dir)
    val before = System.currentTimeMillis() - 7 * 86_400_000L
    dir.listFiles()!!.filter { it.isFile }.forEach { it.setLastModified(before - 1000) }
    assertEquals(setOf(info.hash), expiry.old(before).keys)
    store.store(image)
    assertEquals(0L, expiry.prune(listOf(info.hash), emptyList(), before, before))
    File(info.path).setLastModified(before - 1000)
    assertTrue(expiry.prune(listOf(info.hash), emptyList(), before, before) > 0)
    assertTrue(!File(info.path).exists() && !File(info.thumbPath).exists())
    assertTrue(custom.exists())
    assertTrue(File(store.store(image)!!.path).exists())
  }
}
