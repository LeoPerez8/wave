package expo.modules.wavenative.artwork

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import expo.modules.wavenative.Fixtures
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MosaicStoreTest {
  private val artwork = Fixtures.tempDir()
  private val mosaics = File(Fixtures.tempDir(), "mosaics")
  private val colours = listOf(Color.RED, Color.GREEN, Color.BLUE, Color.WHITE)
  private val hashes = listOf("a", "b", "c", "d").map { it.repeat(40) }
  private val tiles = hashes.map(ArtworkTile::Cached)

  /** Online covers on the device, those the network has, and the work waiting for its thread. */
  private val onDevice = mutableMapOf<String, File>()
  private val network = mutableMapOf<String, File>()
  private val background = ArrayDeque<Runnable>()

  private fun store(maxBytes: Long = 1_000_000) = MosaicStore(
    artwork,
    mosaics,
    cached = { it.firstNotNullOfOrNull(onDevice::get) },
    download = { it.firstNotNullOfOrNull { address -> onDevice[address] ?: network[address]?.also { file -> onDevice[address] = file } } },
    background = background::add,
    maxBytes = maxBytes,
  )

  private fun image(name: String, colour: Int, width: Int = 300, height: Int = width): File {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(colour) }
    return File(artwork, name).apply { outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) } }
  }

  private fun thumbnails() = hashes.zip(colours) { hash, colour -> image("${hash}_thumb.jpg", colour) }

  /** The colour in the middle of each quarter, in reading order, rounded to full channels. */
  private fun quarters(file: File): List<Int> {
    val bitmap = BitmapFactory.decodeFile(file.path)
    val at = listOf(bitmap.width / 4, bitmap.width * 3 / 4)
    fun round(channel: Int) = if (channel > 127) 255 else 0
    return at.flatMap { y -> at.map { x -> bitmap.getPixel(x, y) } }
      .map { Color.rgb(round(Color.red(it)), round(Color.green(it)), round(Color.blue(it))) }
  }

  @Test fun fourCoversAreDrawnOnceInReadingOrderAtTheSizeAsked() {
    thumbnails()
    val drawn = store().forApp(tiles, 192)!!
    assertEquals(192, BitmapFactory.decodeFile(drawn.path).width)
    assertEquals(colours, quarters(drawn))
    // Kept: served again with its covers gone.
    artwork.listFiles()!!.forEach(File::delete)
    assertEquals(drawn, store().forApp(tiles, 192))
    assertEquals(listOf(drawn.name), mosaics.list()!!.toList())
  }

  @Test fun eachSizeIsDrawnFromCoversSharpEnoughForIt() {
    thumbnails()
    for (hash in hashes) {
      image("${hash}_medium.jpg", Color.YELLOW, 640)
      image("$hash.png", Color.CYAN, 1000)
    }
    assertEquals(colours, quarters(store().forApp(tiles, 384)!!))
    assertEquals(List(4) { Color.YELLOW }, quarters(store().forApp(tiles, 768)!!))
    val page = store().forApp(tiles, 1536)!!
    assertEquals(List(4) { Color.CYAN }, quarters(page))
    assertEquals(1536, BitmapFactory.decodeFile(page.path).width)
  }

  @Test fun changedCoversAreAnotherMosaic() {
    thumbnails()
    val before = store().forApp(tiles, 192)!!
    val after = store().forApp(tiles.reversed(), 192)!!
    assertNotEquals(before, after)
    assertEquals(colours.reversed(), quarters(after))
  }

  @Test fun aMissingCoverLeavesTheScreenItsFourCovers() {
    thumbnails().first().delete()
    assertNull(store().forApp(tiles, 192))
    assertTrue("nothing to fetch", background.isEmpty())
    assertFalse(mosaics.exists())
  }

  @Test fun anUnreadableCoverKeepsNothing() {
    thumbnails().first().writeText("not an image")
    assertNull(store().forApp(tiles, 192))
    assertTrue(mosaics.list().isNullOrEmpty())
  }

  @Test fun anOnlineCoverIsFetchedInTheBackgroundForTheNextTime() {
    thumbnails()
    val address = "https://i.ytimg.com/vi/abc/hq720.jpg"
    val mixed = tiles.dropLast(1) + ArtworkTile.Online(listOf(address))
    val store = store()
    // Offline: the answer comes at once, and nothing is kept.
    assertNull(store.forApp(mixed, 192))
    assertNull(store.forApp(mixed, 192))
    assertEquals("asked for once", 1, background.size)
    background.removeFirst().run()
    assertNull(store.forApp(mixed, 192))
    network[address] = image("online.img", Color.MAGENTA, 320, 180)
    background.removeFirst().run()
    assertEquals(colours.dropLast(1) + Color.MAGENTA, quarters(store.forApp(mixed, 192)!!))
    assertTrue(background.isEmpty())
  }

  @Test fun theMosaicUnusedLongestGoesPastTheCap() {
    thumbnails()
    val store = store()
    val old = store.forApp(tiles, 192)!!
    val other = store.forApp(tiles.reversed(), 192)!!
    old.setLastModified(1_000)
    other.setLastModified(2_000)
    // Shown again, the older one is now the newest.
    assertEquals(old, store.forApp(tiles, 192))
    val latest = store(maxBytes = old.length() * 5 / 2).forApp(listOf(1, 0, 2, 3).map(tiles::get), 192)!!
    assertEquals(setOf(old.name, latest.name), mosaics.list()!!.toSet())
  }

  @Test fun autoWaitsForOnlineCoversAndShowsTheFirstItCanWithoutThem() {
    val (first) = thumbnails()
    val address = "https://i.ytimg.com/vi/abc/mqdefault.jpg"
    val mixed = tiles.dropLast(1) + ArtworkTile.Online(listOf(address))
    assertEquals(first, store().forAuto(mixed))
    assertFalse(mosaics.exists())
    network[address] = image("online.img", Color.MAGENTA, 320, 180)
    val drawn = store().forAuto(mixed)!!
    assertEquals(colours.dropLast(1) + Color.MAGENTA, quarters(drawn))
    assertEquals(600, BitmapFactory.decodeFile(drawn.path).width)
  }
}
