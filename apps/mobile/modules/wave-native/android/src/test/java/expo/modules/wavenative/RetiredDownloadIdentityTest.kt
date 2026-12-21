package expo.modules.wavenative

import expo.modules.wavenative.download.removeRetiredDownloadIdentity
import java.io.File
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class RetiredDownloadIdentityTest {
  @Test fun retryAfterUnlockKeepsTheJournalAndUnrelatedAccounts() {
    val dir = Files.createTempDirectory("download-upgrade").toFile()
    try {
      val keep = listOf("wave-account-session", "soulseek-download-jobs-v1", "song.mp3")
      val retired = listOf("soulseek-session", "soulseek-session.part", "soulseek-best-quality")
      for (name in keep + retired) File(dir, name).writeText(name)
      assertFalse(removeRetiredDownloadIdentity(dir) { error("locked") })
      repeat(2) {
        val deleted = mutableListOf<String>()
        assertTrue(removeRetiredDownloadIdentity(dir) { deleted.add(it) })
        assertEquals(listOf("wave-soulseek-session-v1"), deleted)
        for (name in keep) assertEquals(name, File(dir, name).readText())
        for (name in retired) assertFalse(File(dir, name).exists())
        File(dir, "soulseek-session").writeText("restored")
      }
    } finally { dir.deleteRecursively() }
  }
}
