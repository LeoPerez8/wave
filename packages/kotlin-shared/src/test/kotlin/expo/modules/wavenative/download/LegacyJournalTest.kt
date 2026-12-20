package expo.modules.wavenative.download

import java.io.File
import java.nio.file.Files
import expo.modules.wavenative.files.FileDigest
import org.junit.Assert.*
import org.junit.Test

class LegacyJournalTest {
  @Test fun onlyTheVerifiedSavedCopyCanBeImportedAfterAnUpgrade() {
    val folder = Files.createTempDirectory("legacy-import").toFile()
    try {
      val journal = File(folder, "jobs")
      val file = File(folder, "song.mp3").apply { writeText("original") }
      val sum = file.inputStream().use { FileDigest.of(it) }
      val job = mapOf("id" to "upgrade:14", "cause" to "stale diagnostic", "phase" to "completed", "generation" to 1L,
        "source" to "soulseek", "finalPath" to file.path, "digest" to sum, "saved" to mapOf("path" to file.path))
      JournalStore(journal).write(listOf(job), emptyMap(), 0L)
      val owner = DurableDownloads(journal)
      file.writeText("different")
      assertNull(owner.claim("upgrade:14"))
      assertEquals("failed", owner.snapshot().single()["importFailure"])
      assertNull(owner.snapshot().single()["cause"])
      assertEquals("different", file.readText())
      assertNull(DurableDownloads(journal).claim("upgrade:14"))
      JournalStore(journal).write(listOf(job), emptyMap(), 0L)
      file.writeText("original")
      assertEquals("import", DurableDownloads(journal).claim("upgrade:14")?.get("decision"))
    } finally { folder.deleteRecursively() }
  }

  @Test fun openingTwiceKeepsPublishedAudioAndNeverRestartsCancelledWork() {
    val folder = Files.createTempDirectory("legacy-jobs").toFile()
    try {
      val journal = File(folder, "jobs")
      writeLegacyJournal(journal)
      val orphan = folder.listFiles()!!.single { DownloadFiles.isWavePartFile(it) }
      repeat(2) {
        val owner = DurableDownloads(journal)
        owner.refreshPolicy(listOf(folder.path), emptyList())
        owner.flush()
        val jobs = owner.snapshot().associateBy { it["id"] }
        assertFalse(jobs.containsKey("cancelled"))
        assertEquals("youtube", jobs["ordinary"]?.get("source"))
        assertEquals("partial", File(folder, "fallback.part.m4a").readText())
        assertFalse(jobs["upgrade:6"]?.get("phase") in listOf("preparing", "queued", "prepared"))
        assertEquals("failed", jobs["failed"]?.get("phase"))
        assertEquals("youtube", jobs["fallback"]?.get("source"))
        assertEquals("new audio", orphan.readText())
        assertEquals("sourceReady", jobs["mp3"]?.get("phase"))
        assertEquals("local audio", File(folder, "local.mp3").readText())
        assertEquals("old audio", File(folder, "7.mp3").readText())
        assertEquals("new audio", File(folder, "8.mp3").readText())
      }
      val owner = DurableDownloads(journal)
      val indexed = mutableListOf<File>()
      val transfer = object : DurableTransfer {
        override fun cancel(id: String) {}
        override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> = error("no network")
      }
      val publication = object : DurablePublication {
        override fun tag(source: File, tags: Map<String, Any?>) = error("already tagged")
        override fun index(file: File): Map<String, Any?> {
          indexed += file
          return mapOf("path" to file.path)
        }
      }
      owner.advance(transfer, publication)
      assertEquals(owner.snapshot().toString(), listOf(File(folder, "8.mp3")), indexed)
      assertEquals("new audio", orphan.readText())
    } finally { folder.deleteRecursively() }
  }
}

/** Synthetic v1.97.1-ti journal shared by the Android and desktop engines. Never starts a worker. */
internal fun writeLegacyJournal(journal: File) {
  fun job(id: String, phase: String, source: String = "soulseek") = linkedMapOf<String, Any?>(
    "id" to id, "phase" to phase, "source" to source, "generation" to 1L,
    "song" to mapOf("videoId" to id, "title" to "Recording", "durationMs" to 12_000L),
  )
  fun publishing(track: Int, moved: Boolean): Map<String, Any?> {
    val target = File(journal.parentFile, "$track.mp3").apply { writeText("old audio") }
    val part = DownloadFiles.partFileFor(target, "upgrade-$track").apply { writeText("new audio") }
    val digest = part.inputStream().use { FileDigest.of(it) }
    if (moved) Files.move(part.toPath(), target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
    return job("upgrade:$track", "publishing") + mapOf(
      "sourcePath" to part.path, "publishSource" to part.path, "targetPath" to target.path,
      "replaces" to target.path, "finalPath" to target.path, "digest" to digest,
    )
  }
  val partial = File(journal.parentFile, "fallback.part.m4a").apply { writeText("partial") }
  val jobs = listOf(
    job("mp3", "sourceReady") + mapOf("sourcePath" to File(journal.parentFile, "local.mp3").apply { writeText("local audio") }.path, "deadline" to Long.MAX_VALUE),
    job("ordinary", "queued"), job("failed", "failed") + ("reason" to "noResults"),
    job("cancelled", "cancelled"), job("done", "completed") + ("acknowledged" to true),
    job("fallback", "transferring", "youtube") + mapOf("fellBackFrom" to "noResults", "sourcePath" to partial.path),
    job("downgrade:5", "queued", "youtube"), job("upgrade:6", "queued"),
    publishing(7, false), publishing(8, true),
    job("upgrade:9", "completed") + ("saved" to mapOf("path" to File(journal.parentFile, "9.mp3").apply { writeText("saved") }.path)),
  )
  JournalStore(journal).write(jobs, emptyMap(), 0L)
}
