package expo.modules.wavenative.download

import java.io.File
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

/** Undo after Cancel All, a group's Cancel and clearing failures (#2831): [DurableDownloads.restore]. */
class DurableUndoRemovalTest {
  @Test fun cancelledSongsComeBackWaitingInPlaceForEveryRequester() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube", roadTrip)
    owner.enqueue(song("shared"), "a", "youtube", album)
    owner.enqueue(song("b"), null, "youtube", album)
    owner.enqueue(song("c"), null, "youtube", roadTrip)
    owner.enqueue(song("d"), null, "youtube")
    startTransfer(owner, "a", folder)
    val before = owner.snapshot().map(::asked)

    val removal = owner.cancelAll(listOf("a", "c"), NoTransfer)!!
    assertEquals(2, removal.count)
    owner.enqueue(song("later"), null, "youtube")
    assertEquals(2, owner.restore(removal.token))

    assertEquals(before, owner.snapshot().map(::asked).dropLast(1))
    assertEquals("later", owner.snapshot().last()["id"])
    for (id in listOf("a", "c")) assertEquals("queued", job(owner, id)["phase"])
    assertNull("its download starts over", job(owner, "a")["received"])
    assertEquals(before, DurableDownloads(File(folder, "jobs")).snapshot().map(::asked).dropLast(1))
  }

  @Test fun aRestoredSongDownloadsFromTheStart() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    startTransfer(owner, "a", folder)
    val removal = owner.cancelAll(null, NoTransfer)!!
    owner.restore(removal.token)
    prepare(owner, "a", folder)
    var from = -1L
    owner.advance(object : DurableTransfer by NoTransfer {
      override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> {
        from = source.length()
        source.writeBytes(ByteArray(10))
        return mapOf("partPath" to source.path, "bytes" to 10L, "durationMs" to 1L)
      }
    }, Untouched)
    assertEquals(0L, from)
    assertEquals("sourceReady", job(owner, "a")["phase"])
  }

  @Test fun aPausedGroupsSongsComeBackPaused() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube", roadTrip)
    owner.enqueue(song("b"), null, "youtube", album)
    owner.pauseGroup("playlist:12", NoTransfer)
    val removal = owner.cancelAll(null, NoTransfer)!!
    owner.restore(removal.token)
    owner.advance(NoTransfer, Untouched)
    assertEquals("queued", job(owner, "a")["phase"])
    assertEquals("preparing", job(owner, "b")["phase"])
    assertEquals(1, owner.heldCount())
  }

  @Test fun clearedFailuresComeBackWithTheirReasonAndPlace() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    for (id in listOf("a", "b", "c")) {
      owner.enqueue(song(id), null, "youtube", roadTrip)
    }
    owner.enqueue(song("shared"), "a", "youtube")
    fail(owner, "a", "ytUnavailable")
    fail(owner, "b", "storage")
    val before = owner.snapshot().map { asked(it) + it["phase"] + it["reason"] + it["cause"] + it["endedAt"] }

    // The page still showed c, retried since, as failed: only what failed goes and counts.
    val removal = owner.clearFailed(listOf("a", "b", "c", "gone"))!!
    assertEquals(2, removal.count)
    assertEquals("cancelled", job(owner, "a")["phase"])
    assertEquals(2, owner.restore(removal.token))
    assertEquals(before, owner.snapshot().map { asked(it) + it["phase"] + it["reason"] + it["cause"] + it["endedAt"] })

    // Retry works on it as before.
    owner.enqueue(song("a"), null, "youtube")
    assertEquals("queued", job(owner, "a")["phase"])
  }

  @Test fun aFileTheLibraryCouldntImportComesBackAsThatFailure() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.refreshPolicy(listOf(folder.path), emptyList())
    owner.enqueue(song("a"), null, "youtube")
    prepare(owner, "a", folder)
    owner.advance(served, Untouched)
    submit(owner, "confirm", mapOf("receiptId" to job(owner, "a")["receiptId"], "acceptable" to true))
    owner.advance(served, Untouched)
    submit(owner, "publish", mapOf("revision" to 1L, "targetPath" to File(folder, "a.m4a").path))
    owner.advance(served, Untouched)
    owner.expire(served, stopAll = true)
    val failed = job(owner, "a")
    assertEquals("completed", failed["phase"])
    assertNotNull(failed["importFailure"])

    val removal = owner.clearFailed(listOf("a"))!!
    owner.restore(removal.token)
    assertEquals(failed - "generation", job(owner, "a") - "generation")
    assertTrue("its file stays", File(folder, "a.m4a").isFile)
  }

  @Test fun aSongAskedForAgainSinceIsLeftAlone() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    for (id in listOf("a", "b", "c")) owner.enqueue(song(id), null, "youtube")
    val removal = owner.cancelAll(null, NoTransfer)!!
    owner.enqueue(song("a"), null, "youtube", album)
    prepare(owner, "a", folder)
    // b's recording was asked for under another id (Core's `downloadsAskedAgain`).
    assertEquals(1, owner.restore(removal.token, leave = listOf("b")))
    assertEquals(listOf("cancelled", "queued", "prepared"), listOf("b", "c", "a").map { job(owner, it)["phase"] })
    assertEquals(listOf("b", "c", "a"), owner.snapshot().map { it["id"] })
    assertEquals(album, job(owner, "a")["origin"])
  }

  @Test fun aListsCancelTakesOnlyItsRequestsAndUndoGivesThemBack() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube", roadTrip)
    owner.enqueue(song("shared"), "a", "youtube", album)
    owner.enqueue(song("a3"), "a", "youtube")
    owner.enqueue(song("b"), null, "youtube", album)
    owner.enqueue(song("b2"), "b", "youtube")
    owner.enqueue(song("c"), null, "youtube")
    startTransfer(owner, "a", folder)
    val before = owner.snapshot().map(::asked)

    // a goes on for the album; b leaves whole, as everyone who asked for it lets go.
    val removal = owner.cancelRequests(listOf("a", "a3", "b", "b2", "gone"), NoTransfer)!!
    assertEquals("a wasn't cancelled", 1, removal.count)
    assertEquals(listOf(song("shared"), emptyList<Any>(), "prepared"), listOf("song", "aliases", "phase").map { job(owner, "a")[it] })
    assertEquals("cancelled", job(owner, "b")["phase"])
    assertEquals(2, owner.restore(removal.token))
    assertEquals(before, owner.snapshot().map(::asked))
    assertEquals("its download went on", "prepared", job(owner, "a")["phase"])
    assertEquals("queued", job(owner, "b")["phase"])
  }

  @Test fun aSongFoundBySearchTakesItsUnsearchedRequestWithIt() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("unsearched:a"), null, "youtube", roadTrip)
    owner.enqueue(song("a") + ("foundBySearch" to true), "unsearched:a", null)
    val before = owner.snapshot()
    assertEquals(true, (before.single()["aliases"] as List<*>).filterIsInstance<Map<*, *>>().single()["foundBySearch"])
    val requests = listOf("a", "unsearched:a")
    val removal = owner.cancelRequests(requests, NoTransfer)!!
    assertEquals(1, removal.count)
    assertEquals("cancelled", job(owner, "unsearched:a")["phase"])
    owner.restore(removal.token)
    assertEquals(before.map(::asked), owner.snapshot().map(::asked))

    // Another list asked for it too: nothing was cancelled, so nothing is counted.
    owner.enqueue(song("a2"), "unsearched:a", "youtube", album)
    assertEquals(0, owner.cancelRequests(requests, NoTransfer)!!.count)
    assertEquals(song("a2"), job(owner, "unsearched:a")["song"])
    assertEquals("queued", job(owner, "unsearched:a")["phase"])
  }

  @Test fun aRequestMadeAgainOrADownloadCancelledSinceIsLeftAlone() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    for (id in listOf("a", "b")) {
      owner.enqueue(song(id), null, "youtube")
      owner.enqueue(song("${id}2"), id, "youtube")
    }
    val removal = owner.cancelRequests(listOf("a2", "b2"), NoTransfer)!!
    owner.enqueue(song("a2"), "a", "youtube")
    owner.cancelAll(listOf("b"), NoTransfer)
    val now = owner.snapshot().map(::asked)
    assertEquals(0, owner.restore(removal.token))
    assertEquals(now, owner.snapshot().map(::asked))
  }

  @Test fun aSongAlreadyDownloadedComesBackWaiting() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    prepare(owner, "a", folder)
    owner.advance(served, Untouched)
    assertEquals("sourceReady", job(owner, "a")["phase"])
    assertNull("Cancel All leaves it", owner.cancelAll(null, NoTransfer))
    val removal = owner.cancelRequests(listOf("a"), NoTransfer)!!
    assertEquals(emptyList<File>(), folder.listFiles { file -> DownloadFiles.isWavePartFile(file) }!!.toList())
    assertEquals(1, owner.restore(removal.token))
    assertEquals("queued", job(owner, "a")["phase"])
    prepare(owner, "a", folder)
    owner.advance(served, Untouched)
    assertEquals("sourceReady", job(owner, "a")["phase"])
  }

  @Test fun cancellingRequestsLeavesFailedAndSavedSongs() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    fail(owner, "a", "ytUnavailable")
    assertNull(owner.cancelRequests(listOf("a"), NoTransfer))
    assertEquals("failed", job(owner, "a")["phase"])
  }

  @Test fun aRemovalIsUndoneOnceAndNotTheOneAfterIt() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    val first = owner.cancelAll(null, NoTransfer)!!
    assertEquals(1, owner.restore(first.token))
    assertNull(owner.restore(first.token))
    val second = owner.cancelAll(null, NoTransfer)!!
    owner.enqueue(song("a"), null, "youtube")
    owner.cancelAll(null, NoTransfer)
    assertEquals("the later cancel stands", 0, owner.restore(second.token))
    assertEquals("cancelled", job(owner, "a")["phase"])
  }

  @Test fun nothingTakenIsNoRemoval() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    assertNull(owner.clearFailed(listOf("a")))
    assertNull(owner.cancelAll(listOf("gone"), NoTransfer))
    assertEquals("queued", job(owner, "a")["phase"])
  }

  @Test fun aJournalOpenedAgainSaysItCantUndo() = inFolder { folder ->
    val owner = DurableDownloads(File(folder, "jobs"))
    owner.enqueue(song("a"), null, "youtube")
    val removal = owner.cancelAll(null, NoTransfer)!!
    val reopened = DurableDownloads(File(folder, "jobs"))
    assertNull(reopened.restore(removal.token))
    assertEquals(emptyList<Any>(), reopened.snapshot())
  }

  private val roadTrip = mapOf("kind" to "playlist", "id" to "12", "name" to "Road trip")
  private val album = mapOf("kind" to "album", "id" to "MPREb_1", "name" to "Album")
  /** Who asked for a job, and for what: what Undo must bring back as it was. */
  private fun asked(job: Map<String, Any?>) = listOf(job["id"], job["song"], job["aliases"], job["origin"], job["source"])
  private fun job(owner: DurableDownloads, id: String) = owner.snapshot().single { it["id"] == id }
  private fun song(id: String) = mapOf("videoId" to id, "title" to "Song $id", "artists" to listOf("Artist"), "durationMs" to 12_000L)
  private fun inFolder(test: (File) -> Unit) {
    val folder = Files.createTempDirectory("wave-undo-removal").toFile()
    try { test(folder) } finally { folder.deleteRecursively() }
  }
  private fun prepare(owner: DurableDownloads, id: String, folder: File) {
    owner.advance(NoTransfer, Untouched)
    val lease = owner.claim(id)!!
    assertTrue(owner.submit(id, lease["generation"] as Long, lease["token"] as String, "prepare", mapOf(
      "source" to "youtube", "targetPath" to File(folder, "$id.m4a").path, "tags" to emptyMap<String, Any?>(),
      "failurePlan" to CorePlans.youtube,
    )))
  }
  private fun submit(owner: DurableDownloads, decision: String, payload: Map<String, Any?>) {
    val lease = owner.claim("a")!!
    assertTrue(owner.submit("a", lease["generation"] as Long, lease["token"] as String, decision, payload))
  }
  /** [id] cut mid-transfer, with bytes in its part file. */
  private fun startTransfer(owner: DurableDownloads, id: String, folder: File) {
    prepare(owner, id, folder)
    owner.advance(object : DurableTransfer by NoTransfer {
      override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> {
        source.writeBytes(ByteArray(500)); progress(500, 1_000, null)
        throw DurableFailure("offline")
      }
    }, Untouched)
    assertEquals("prepared", job(owner, id)["phase"])
  }
  private fun fail(owner: DurableDownloads, id: String, reason: String) {
    owner.advance(NoTransfer, Untouched)
    val lease = owner.claim(id)!!
    owner.submit(id, lease["generation"] as Long, lease["token"] as String, "prepare", mapOf("failure" to reason, "cause" to "What went wrong with $id"))
    assertEquals("failed", job(owner, id)["phase"])
  }
  private val served = object : DurableTransfer by NoTransfer {
    override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> {
      source.writeBytes(ByteArray(10))
      return mapOf("partPath" to source.path, "bytes" to 10L, "durationMs" to 1L)
    }
  }
  private object NoTransfer : DurableTransfer {
    override fun receive(id: String, candidate: Map<String, Any?>, source: File, durationMs: Long, progress: (Long, Long, Long?) -> Unit): Map<String, Any?> = error("No transfer expected")
    override fun cancel(id: String) {}
  }
  private object Untouched : DurablePublication {
    override fun tag(source: File, tags: Map<String, Any?>): String? = null
    override fun index(file: File): Map<String, Any?> = mapOf("path" to file.path)
  }
}
