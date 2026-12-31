package expo.modules.wavenative.scan

import expo.modules.wavenative.Fixtures
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SubfoldersTest {
  @Test
  fun listsOnlyTheVisibleFoldersDirectlyInside() {
    val root = Fixtures.tempDir()
    for (folder in listOf("Rock/Live", "Demos", ".thumbnails")) File(root, folder).mkdirs()
    File(root, "song.mp3").writeText("x")
    assertEquals(setOf("Rock", "Demos"), Subfolders.of(root)?.toSet())
    assertEquals(listOf("Live"), Subfolders.of(File(root, "Rock")))
    assertEquals(emptyList<String>(), Subfolders.of(File(root, "Demos")))
  }

  @Test
  fun aFolderThatIsNotThereCannotBeRead() {
    assertNull(Subfolders.of(File(Fixtures.tempDir(), "gone")))
  }
}
