package expo.modules.wavenative.download

import java.io.File
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

/** Core's prepare answer decides which failures end the job and which can be retried. */
class DurableFailurePlanTest {
  @Test fun aFailureThePlanEndsTheJobWithIsFinal() {
    withFolder { folder ->
      val owner = DurableDownloads(File(folder, "jobs"))
      owner.enqueue(song, null, emptyMap(), "youtube")
      val plan = CorePlans.youtube + ("end" to listOf("unavailable"))
      prepare(owner, File(folder, "Recording.m4a"), plan)
      val asked = mutableListOf<Any?>()
      owner.advance(transfer { candidate -> asked += candidate["source"]; throw DurableFailure("unavailable") }, Untouched)
      assertEquals(listOf<Any?>("youtube"), asked)
      assertEquals("failed", owner.snapshot().single()["phase"])
      assertEquals("unavailable", owner.snapshot().single()["reason"])
    }
  }

  @Test fun aFailureThePlanRetriesIsTriedAgainOnTheSameStreamAfterAPause() {
    withFolder { folder ->
      var now = 1_000L
      val owner = DurableDownloads(File(folder, "jobs"), clock = { now })
      owner.enqueue(song, null, emptyMap(), "youtube")
      prepare(owner, File(folder, "Recording.m4a"), CorePlans.youtube + ("retry" to listOf("storage")))
      val asked = mutableListOf<Any?>()
      val full = transfer { candidate -> asked += candidate["source"]; throw DurableFailure("storage") }
      owner.advance(full, Untouched)
      assertEquals("prepared", owner.snapshot().single()["phase"])
      owner.advance(full, Untouched)
      assertEquals(listOf<Any?>("youtube"), asked)
      now += 2_000
      owner.advance(full, Untouched)
      assertEquals(listOf<Any?>("youtube", "youtube"), asked)
    }
  }

  @Test fun audioThatIsntTheSongFailsTheJobOnlyWhenThePlanSaysWith() {
    withFolder { folder ->
      val owner = DurableDownloads(File(folder, "jobs"))
      owner.enqueue(song, null, emptyMap(), "youtube")
      prepare(owner, File(folder, "Recording.m4a"), CorePlans.youtube + ("rejected" to null), source = "youtube")
      owner.advance(Served, Untouched)
      answer(owner, "confirm", mapOf("acceptable" to false))
      // Nothing says the song is unavailable: YouTube's stream is tried again.
      assertEquals("prepared", owner.snapshot().single()["phase"])
    }
  }

  @Test fun aJobPreparedBeforeAnswersBroughtAPlanAsksForOneAgainAfterAnUpdate() {
    withFolder { folder ->
      val journal = File(folder, "jobs")
      val owner = DurableDownloads(journal)
      owner.enqueue(song, null, emptyMap(), "youtube")
      owner.advance(NoTransfer, Untouched)
      answer(owner, "prepare", mapOf("targetPath" to File(folder, "Recording.m4a").path, "tags" to emptyMap<String, Any?>()))
      assertEquals("prepared", owner.snapshot().single()["phase"])
      owner.flush()
      val updated = DurableDownloads(journal)
      assertEquals("preparing", updated.snapshot().single()["phase"])
      assertEquals("prepare", updated.claim("song")!!["decision"])
    }
  }

  private val song = mapOf("videoId" to "song", "title" to "Recording", "durationMs" to 12_000L)

  private fun withFolder(block: (File) -> Unit) {
    val folder = Files.createTempDirectory("wave-plan").toFile()
    try { block(folder) } finally { folder.deleteRecursively() }
  }
  private fun transfer(receive: (Map<String, Any?>) -> Map<String, Any?>) = object : DurableTransfer {
    override fun cancel(id: String) {}
    override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit) = receive(candidate)
  }
  private val Served = object : DurableTransfer {
    override fun cancel(id: String) {}
    override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> {
      source.parentFile.mkdirs(); source.writeText("audio")
      return mapOf("partPath" to source.path, "bytes" to source.length(), "mimeType" to "audio/mp4", "durationMs" to 12_000L)
    }
  }
  private object NoTransfer : DurableTransfer {
    override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> = error("No transfer expected")
    override fun cancel(id: String) {}
  }
  private object Untouched : DurablePublication {
    override fun tag(source: File, tags: Map<String, Any?>): String? = null
    override fun index(file: File): Map<String, Any?> = mapOf("path" to file.path, "track" to mapOf("path" to file.path), "artwork" to null)
  }
  private fun prepare(owner: DurableDownloads, target: File, plan: Map<String, Any?>, source: String = "youtube") {
    owner.advance(NoTransfer, Untouched)
    answer(owner, "prepare", mapOf("source" to source, "targetPath" to target.path, "tags" to emptyMap<String, Any?>(), "failurePlan" to plan))
  }
  private fun answer(owner: DurableDownloads, decision: String, payload: Map<String, Any?>) {
    val lease = owner.claim("song")!!
    assertTrue(owner.submit("song", lease["generation"] as Long, lease["token"] as String, decision, payload + if (decision == "confirm") mapOf("receiptId" to lease["receiptId"]) else emptyMap()))
  }
}
