package expo.modules.wavenative.tags

import expo.modules.wavenative.Fixtures
import java.io.File
import java.nio.file.FileSystemException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.jaudiotagger.audio.AudioFileIO
import org.jaudiotagger.tag.FieldKey
import org.jaudiotagger.tag.wav.WavTag
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Writes found lyrics and genre into copies of the fixtures and checks that
 * they read back, and that the audio and every other tag are unchanged.
 */
class SongTagWriterTest {
  private val writer = SongTagWriter()
  private val reader = AudioTagReader(primary = JAudioTaggerReader())

  private fun copyOf(fixture: String, name: String = fixture): File =
    Fixtures.libraryOf(fixture to name).resolve(name)

  /** Writes into a copy of [fixture] and checks what changed, and what didn't. */
  private fun assertWritesTags(fixture: String, tagged: Boolean = true) {
    val file = copyOf(fixture)
    val tagsBefore = reader.read(file)
    val audioBefore = AudioPayload.of(file)
    val fieldsBefore = OtherTagFields.of(file)
    if (tagged) assertTrue("$fixture has other tag fields to compare", fieldsBefore.size >= 4)
    assertTrue("$fixture has audio to compare (${audioBefore.size} bytes)", audioBefore.size > 100)

    val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock")

    assertEquals("$fixture report", TagWriteReport(LyricsDestination.TAGS, TagDestination.TAGS), report)
    val tagsAfter = reader.read(file)
    assertEquals("$fixture lyrics", NEW_LYRICS, tagsAfter.lyrics)
    assertEquals("$fixture genre", "Post-Rock", tagsAfter.genre)
    assertEquals("$fixture genres", listOf("Post-Rock"), tagsAfter.genres)
    assertEquals(
      "$fixture other tags",
      tagsBefore.copy(genre = null, genres = emptyList(), lyrics = null, artwork = null),
      tagsAfter.copy(genre = null, genres = emptyList(), lyrics = null, artwork = null),
    )
    assertArrayEquals("$fixture artwork", tagsBefore.artwork, tagsAfter.artwork)
    assertEquals("$fixture every other tag field", fieldsBefore, OtherTagFields.of(file))
    assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
    assertFalse("$fixture sidecar", File(file.parentFile, "${file.nameWithoutExtension}.lrc").exists())
  }

  @Test fun mp3() = assertWritesTags("tagged.mp3")

  @Test fun flac() = assertWritesTags("tagged.flac")

  @Test fun m4aAac() = assertWritesTags("tagged-aac.m4a")

  @Test fun m4aAlac() = assertWritesTags("tagged-alac.m4a")

  @Test fun oggVorbis() = assertWritesTags("tagged.ogg")

  @Test fun wav() = assertWritesTags("tagged.wav")

  @Test fun mp3WithoutAnyTags() = assertWritesTags("untagged.mp3", tagged = false)

  private fun assertReplacesLyrics(fixture: String) {
    val file = copyOf(fixture)
    val audioBefore = AudioPayload.of(file)
    writer.write(file, lyrics = NEW_LYRICS, genre = null)
    assertEquals("$fixture lyrics", NEW_LYRICS, reader.read(file).lyrics)
    assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
  }

  @Test fun replacesAnId3UsltFrame() = assertReplacesLyrics("lyrics.mp3")

  @Test fun replacesLyricsFfmpegWroteToAnMp3() = assertReplacesLyrics("lyrics-ffmpeg.mp3")

  @Test fun replacesFlacLyrics() = assertReplacesLyrics("lyrics.flac")

  @Test fun replacesM4aLyrics() = assertReplacesLyrics("lyrics.m4a")

  @Test fun replacesOggUnsyncedLyrics() = assertReplacesLyrics("lyrics.ogg")

  /**
   * Android can kill Wave at any moment of a write (#2928). A second name for the original file
   * shows whether a write went into it: whole, it is what a kill just before the end would leave.
   */
  @Test
  fun neverWritesIntoTheOriginalFile() {
    for (fixture in EVERY_FORMAT) for (alone in listOf(false, true)) {
      val file = copyOf(fixture)
      val before = file.readBytes()
      val original = File(file.parentFile, "original")
      Files.createLink(original.toPath(), file.toPath())

      val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock", keepOwn = alone)

      assertFalse("$fixture was written", before.contentEquals(file.readBytes()))
      assertTrue("$fixture report", report.toMap().containsValue("tags"))
      assertArrayEquals("$fixture original", before, original.readBytes())
      assertEquals("$fixture leftovers", setOf(file.name, "original"), file.parentFile.list()!!.toSet())
    }
  }

  @Test
  fun aKilledWritesCopyIsReplacedByTheNextWrite() {
    for (fixture in EVERY_FORMAT) {
      val file = copyOf(fixture)
      File(file.parentFile, "${file.name}.tagging").writeBytes(ByteArray(3_000_000) { 7 })
      val audioBefore = if (fixture.startsWith("fragmented")) null else AudioPayload.of(file)

      writer.write(file, lyrics = NEW_LYRICS, genre = null)

      assertEquals("$fixture lyrics", NEW_LYRICS, reader.read(file).lyrics)
      audioBefore?.let { assertArrayEquals("$fixture audio", it, AudioPayload.of(file)) }
      assertTrue("$fixture size", file.length() < 3_000_000)
      assertEquals("$fixture leftovers", listOf(file.name), file.parentFile.list()!!.toList())
    }
  }

  @Test
  fun withNoRoomForACopyOnlyAWriteSomeoneAskedForGoesOn() {
    val full = SongTagWriter(SongStorage(room = { 0 }))
    for (fixture in EVERY_FORMAT) {
      val file = copyOf(fixture)
      val before = file.readBytes()
      val failure = assertThrows(TagWriteStepException::class.java) {
        full.write(file, lyrics = NEW_LYRICS, genre = null, keepOwn = true)
      }
      assertEquals(TagWriteStep.WRITE, failure.step)
      assertTrue("$fixture says why", failure.cause is NoRoomToTagException)
      assertArrayEquals("$fixture bytes", before, file.readBytes())

      full.write(file, lyrics = NEW_LYRICS, genre = null)
      assertEquals("$fixture lyrics", NEW_LYRICS, reader.read(file).lyrics)
    }
  }

  /** A tag far larger than the padding any fixture has, so the audio must move. */
  @Test
  fun aRefusedRenameLeavesTheAudioWholeWhenTheSongIsWrittenInPlace() {
    val refusing = SongTagWriter(SongStorage(rename = { _, to -> throw FileSystemException(to.path, null, "refused") }))
    val large = NEW_LYRICS + "\n[00:02.00]${"a line ".repeat(20_000)}end"
    for (fixture in EVERY_FORMAT.filterNot { it.startsWith("fragmented") }) {
      val file = copyOf(fixture)
      val audioBefore = AudioPayload.of(file)
      val fieldsBefore = OtherTagFields.of(file)

      refusing.write(file, lyrics = large, genre = "Post-Rock")

      assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
      assertEquals("$fixture lyrics", large, reader.read(file).lyrics)
      assertEquals("$fixture genre", "Post-Rock", reader.read(file).genre)
      assertEquals("$fixture other fields", fieldsBefore, OtherTagFields.of(file))
      assertEquals("$fixture leftovers", listOf(file.name), file.parentFile.list()!!.toList())
    }
  }

  @Test
  fun aRefusedRenameLeavesASongWaveWritesOnItsOwnAlone() {
    val refusing = SongTagWriter(SongStorage(rename = { _, to -> throw FileSystemException(to.path, null, "refused") }))
    for (fixture in EVERY_FORMAT) {
      val file = copyOf(fixture)
      val before = file.readBytes()
      assertThrows(TagWriteStepException::class.java) { refusing.write(file, lyrics = NEW_LYRICS, genre = null, place = PLACE, cover = Fixtures.cover(), keepOwn = true) }
      assertArrayEquals("$fixture bytes", before, file.readBytes())
    }
  }

  /** A quality replacement takes the song's name, or the song goes to the trash, while Wave tags its copy. */
  @Test
  fun aSongReplacedOrGoneMeanwhileIsLeftAsItIs() {
    val meanwhile = mapOf<String, (File) -> Unit>(
      "replaced" to { file ->
        val better = File(file.parentFile, "better.${file.extension}")
        Files.copy(file.toPath(), better.toPath())
        writer.write(better, lyrics = null, genre = "Better", place = AlbumPlace(trackNumber = 9))
        Files.move(better.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
      },
      "gone" to { file -> Files.delete(file.toPath()) },
      "retagged" to { file -> file.appendBytes(ByteArray(1)) },
      "touched" to { file -> file.setLastModified(1_000_000_000_000) },
    )
    for (fixture in EVERY_FORMAT) for ((what, change) in meanwhile) for (alone in listOf(false, true)) for (refused in listOf(false, true)) {
      val file = copyOf(fixture)
      var left: ByteArray? = null
      fun changed(target: File) {
        change(target)
        left = target.takeIf(File::exists)?.readBytes()
      }
      val storage = if (refused) SongStorage(rename = { _, to -> changed(to); throw FileSystemException(to.path, null, "refused") })
      else SongStorage(room = { changed(it); Long.MAX_VALUE })
      val case = "$fixture $what alone=$alone refused=$refused"

      val failure = assertThrows(case, TagWriteStepException::class.java) {
        SongTagWriter(storage).write(file, lyrics = NEW_LYRICS, genre = "Post-Rock", place = PLACE, keepOwn = alone, cover = Fixtures.cover())
      }

      assertEquals(case, TagWriteStep.WRITE, failure.step)
      if (left == null) assertFalse(case, file.exists()) else assertArrayEquals(case, left, file.readBytes())
      assertEquals("$case leftovers", if (left == null) emptyList<String>() else listOf(file.name), file.parentFile.list()!!.toList())
    }
  }

  @Test
  fun aGenreReplacementLeavesASongReplacedMeanwhile() {
    val file = copyOf("tagged.mp3")
    val own = writer.genres(file)!!
    val storage = SongStorage(room = { it.writeText("a better copy"); Long.MAX_VALUE })
    assertThrows(TagWriteStepException::class.java) { SongTagWriter(storage).replaceGenres(file, listOf("Shoegaze"), expected = own, wholeOnly = true) }
    assertEquals("a better copy", file.readText())
  }

  /** `untagged.mp3` with only the 128-byte ID3v1 tag old taggers end a file with. */
  private fun id3v1Copy(): File {
    val file = copyOf("untagged.mp3")
    fun field(text: String, size: Int) = text.toByteArray(Charsets.ISO_8859_1).copyOf(size)
    file.writeBytes(
      AudioPayload.of(file) + "TAG".toByteArray() + field("Canção", 30) + field("Artista", 30) + field("O Álbum", 30) + field("1997", 4) +
        field("a comment", 28) + byteArrayOf(0, 7, 17),
    )
    return file
  }

  @Test
  fun anMp3WithOnlyAnId3v1TagKeepsWhatItSays() {
    val before = reader.read(id3v1Copy())
    assertEquals("Canção", before.title)
    assertEquals("1997", before.year)
    val writes = mapOf<String, (File) -> Unit>(
      "lyrics" to { writer.write(it, lyrics = NEW_LYRICS, genre = null) },
      "alone" to { writer.write(it, lyrics = NEW_LYRICS, genre = "Jazz", keepOwn = true) },
      "original date" to { writer.replaceOriginalDate(it, "1996-05-04") },
    )
    for ((what, write) in writes) {
      val file = id3v1Copy()
      val audioBefore = AudioPayload.of(file)
      write(file)
      val after = reader.read(file)
      assertEquals(what, listOf(before.title, before.artist, before.album, before.year, before.trackNumber, before.genre), listOf(after.title, after.artist, after.album, after.year, after.trackNumber, after.genre))
      assertArrayEquals("$what audio", audioBefore, AudioPayload.of(file))
    }
    val file = id3v1Copy()
    writer.replaceGenres(file, listOf("Shoegaze"), expected = writer.genres(file)!!, wholeOnly = true)
    assertEquals(listOf("Shoegaze"), reader.read(file).genres)
    assertEquals(before.title, reader.read(file).title)
  }

  @Test
  fun aFileWithTheLongestNameIsTagged() {
    val file = copyOf("untagged.mp3", "${"a".repeat(251)}.mp3")
    writer.write(file, lyrics = NEW_LYRICS, genre = null)
    assertEquals(NEW_LYRICS, reader.read(file).lyrics)
  }

  @Test
  fun writesOnlyWhatWasFound() {
    val file = copyOf("lyrics.flac")
    val report = writer.write(file, lyrics = null, genre = "Jazz")
    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.TAGS), report)
    val tags = reader.read(file)
    assertEquals("Jazz", tags.genre)
    assertEquals(FIXTURE_LYRICS, tags.lyrics)
  }

  @Test
  fun embedsACoverInAFileWithoutOne() {
    val file = copyOf("untagged.mp3")
    check(reader.read(file).artwork == null) { "the fixture has no cover" }
    val audioBefore = AudioPayload.of(file)

    val report = writer.write(file, lyrics = null, genre = null, cover = Fixtures.cover())

    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, cover = TagDestination.TAGS), report)
    assertArrayEquals(Fixtures.cover(), reader.read(file).artwork)
    assertArrayEquals(audioBefore, AudioPayload.of(file))
  }

  @Test
  fun keepsTheCoverAFileHas() {
    for (fixture in listOf("tagged.mp3", "tagged.flac", "tagged-aac.m4a")) {
      val file = copyOf(fixture)
      check(reader.read(file).artwork != null) { "$fixture has a cover" }
      val before = file.readBytes()

      val report = writer.write(file, lyrics = null, genre = null, cover = JPEG)

      assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
      assertArrayEquals("$fixture bytes", before, file.readBytes())
    }
  }

  @Test
  fun replacesAMusicVideosCoverAndGivesItItsAlbum() {
    for (fixture in listOf("tagged.mp3", "tagged.flac", "tagged-aac.m4a")) {
      val file = copyOf(fixture)
      val before = reader.read(file)
      check(before.artwork != null) { "$fixture has a cover" }
      val audioBefore = AudioPayload.of(file)

      val report = writer.write(file, lyrics = null, genre = null, cover = Fixtures.cover(), album = "Trench", replaceCover = true)

      assertEquals("$fixture report", TagDestination.TAGS, report.cover)
      val after = reader.read(file)
      assertArrayEquals("$fixture cover", Fixtures.cover(), after.artwork)
      // The fixture has an album: it keeps it.
      assertEquals("$fixture report album", TagDestination.NONE, report.album)
      assertEquals("$fixture album", before.album, after.album)
      assertEquals("$fixture other tags", before.copy(artwork = null), after.copy(artwork = null))
      assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
    }
  }

  @Test
  fun embedsACoverInAFlac() {
    val file = copyOf("tagged.flac")
    val report = writer.write(file, lyrics = null, genre = null, cover = Fixtures.cover(), replaceCover = true)
    assertEquals(TagDestination.TAGS, report.cover)
    assertArrayEquals(Fixtures.cover(), reader.read(file).artwork)
  }

  @Test
  fun givesAFileWithoutAnAlbumItsAlbum() {
    val file = copyOf("untagged.mp3")
    val audioBefore = AudioPayload.of(file)

    val report = writer.write(file, lyrics = null, genre = null, album = "Trench")

    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, album = TagDestination.TAGS), report)
    assertEquals("Trench", reader.read(file).album)
    assertArrayEquals(audioBefore, AudioPayload.of(file))
  }

  @Test
  fun movesASongToAnotherAlbumWhole() {
    for (fixture in listOf("tagged.mp3", "tagged.flac", "tagged-aac.m4a")) {
      val file = copyOf(fixture)
      val before = reader.read(file)
      val audioBefore = AudioPayload.of(file)

      val report = writer.write(file, lyrics = null, genre = null, AlbumPlace(9, null, 1987), album = "Trench", albumArtist = "Someone Else")

      assertEquals("$fixture album", TagDestination.TAGS, report.album)
      assertEquals("$fixture number", TagDestination.TAGS, report.trackNumber)
      assertEquals("$fixture year", TagDestination.TAGS, report.year)
      val after = reader.read(file)
      assertEquals("Trench", after.album)
      assertEquals("Someone Else", after.albumArtist)
      assertEquals("9", after.trackNumber)
      assertEquals("$fixture old disc", null, after.discNumber)
      assertEquals("1987", after.year)
      assertEquals(before.title, after.title)
      assertEquals(before.artist, after.artist)
      assertEquals(before.genre, after.genre)
      assertArrayEquals("$fixture cover", before.artwork, after.artwork)
      assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
    }
  }

  @Test
  fun aSongThatLeavesACompilationIsNoLongerOnOne() {
    val file = copyOf("compilation.mp3")
    check(reader.read(file).compilation)
    writer.write(file, lyrics = null, genre = null, AlbumPlace(9, null, 1987), album = "Trench", albumArtist = "Someone Else")
    assertEquals(false, reader.read(file).compilation)
    assertEquals("Trench", reader.read(file).album)
  }

  @Test
  fun anAlbumIsNotWrittenToAFormatWithoutTagWriting() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, album = "Trench")
    assertEquals(TagDestination.NOT_WRITTEN, report.album)
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun anImageOfAnUnknownFormatIsNotEmbedded() {
    val file = copyOf("untagged.mp3")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, cover = byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8))
    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun aCoverIsNotWrittenToAFormatWithoutTagWriting() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, cover = Fixtures.cover())
    assertEquals(TagDestination.NOT_WRITTEN, report.cover)
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun leavesTheFileAloneWhenNothingWasFound() {
    val file = copyOf("tagged.mp3")
    val before = file.readBytes()
    val modifiedAt = file.lastModified()
    val report = writer.write(file, lyrics = null, genre = null)
    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
    assertArrayEquals(before, file.readBytes())
    assertEquals(modifiedAt, file.lastModified())
  }

  @Test
  fun opusGetsASidecarAndItsGenreIsNotWritten() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock")
    assertEquals(TagWriteReport(LyricsDestination.SIDECAR, TagDestination.NOT_WRITTEN), report)
    assertArrayEquals("audio file untouched", before, file.readBytes())
    assertEquals(NEW_LYRICS, File(file.parentFile, "tagged.lrc").readText())
    assertEquals("Ambient", reader.read(file).genre)
  }

  @Test
  fun aSidecarThatIsAlreadyThereIsReplaced() {
    val folder = Fixtures.libraryOf("tagged.opus" to "Song.opus", "tagged.mp3" to "Other.mp3")
    val opusSidecar = File(folder, "Song.opus.lrc").apply { writeText("[00:01.00]Old") }
    writer.write(File(folder, "Song.opus"), lyrics = NEW_LYRICS, genre = null)
    assertEquals(NEW_LYRICS, opusSidecar.readText())
    assertFalse(File(folder, "Song.lrc").exists())

    // Beside a file that takes tags it would win over them in the Lyrics view, so it follows them.
    val mp3Sidecar = File(folder, "Other.lrc").apply { writeText("[00:01.00]Old") }
    val report = writer.write(File(folder, "Other.mp3"), lyrics = NEW_LYRICS, genre = null)
    assertEquals(LyricsDestination.TAGS, report.lyrics)
    assertEquals(NEW_LYRICS, mp3Sidecar.readText())
  }

  @Test
  fun keepingItsOwnAFilesLyricsAndGenreStayAndTheRestIsFilledIn() {
    val file = copyOf("tagged.flac")
    writer.write(file, lyrics = "Typed by hand", genre = "Shoegaze")
    val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock", advisory = 1, keepOwn = true)
    assertEquals(
      TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, explicit = TagDestination.TAGS),
      report,
    )
    assertEquals(listOf("Typed by hand", "Shoegaze"), reader.read(file).let { listOf(it.lyrics, it.genre) })

    val folder = Fixtures.libraryOf("tagged.opus" to "Song.opus")
    val sidecar = File(folder, "Song.lrc").apply { writeText("[00:01.00]Old") }
    writer.write(File(folder, "Song.opus"), lyrics = NEW_LYRICS, genre = null, keepOwn = true)
    assertEquals("[00:01.00]Old", sidecar.readText())
  }

  @Test
  fun aRequestedGenreReplacementStillWritesWhileOwnLyricsStay() {
    val file = copyOf("tagged.flac")
    writer.write(file, lyrics = "Typed by hand", genre = "Rock")
    val report = writer.write(
      file,
      lyrics = NEW_LYRICS,
      genre = "Nu Metal",
      keepOwn = true,
      replaceGenre = true,
      wholeOnly = false,
    )
    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.TAGS), report)
    assertEquals("Typed by hand", reader.read(file).lyrics)
    assertEquals("Nu Metal", reader.read(file).genre)
  }

  @Test
  fun aSidecarIsNotCreatedForAFileThatTakesTags() {
    val file = copyOf("tagged.flac")
    writer.write(file, lyrics = NEW_LYRICS, genre = null)
    assertNull(File(file.parentFile, "tagged.lrc").takeIf { it.exists() })
  }

  /** A file it can't write throws (Fix Song counts it as failed) and is left as it was. */
  @Test
  fun aFileThatCantBeWrittenThrowsAndIsLeftAsItWas() {
    val file = copyOf("tagged.mp3")
    val before = file.readBytes()
    assertTrue(file.setReadOnly())
    try {
      assertThrows(Exception::class.java) { writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock") }
      assertArrayEquals(before, file.readBytes())
      assertFalse(File(file.parentFile, "tagged.lrc").exists())
    } finally {
      file.setWritable(true)
    }
  }

  /** A failure says its step (the app log's line, #448): a file it can't write fails writing. */
  @Test
  fun aFileThatCantBeWrittenFailsAtTheWriteStep() {
    val file = copyOf("tagged.mp3")
    assertTrue(file.setReadOnly())
    try {
      val failure = assertThrows(TagWriteStepException::class.java) {
        writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock")
      }
      assertEquals(TagWriteStep.WRITE, failure.step)
    } finally {
      file.setWritable(true)
    }
  }

  @Test
  fun aFileGoneFailsAtTheReadStep() {
    val file = File(copyOf("tagged.mp3").parentFile, "gone.mp3")
    val failure = assertThrows(TagWriteStepException::class.java) {
      writer.write(file, lyrics = NEW_LYRICS, genre = null)
    }
    assertEquals(TagWriteStep.READ, failure.step)
  }

  /**
   * What JS logs of a failure: the step, the original exception, and the file as it was when the
   * write ran, read before it (a failed write may have truncated or renamed it).
   */
  @Test
  fun aFailureTellsJsTheStepTheExceptionAndTheFileAsItWasWhenTheWriteRan() {
    val file = copyOf("tagged.mp3")
    val bytes = file.length()
    val before = TagWriteFile.of(file)
    val failure = TagWriteStepException(TagWriteStep.WRITE, java.io.IOException("No space left on device"))
    // The failed write left the file cut short.
    file.writeBytes(ByteArray(0))
    assertEquals(
      mapOf(
        "step" to "write",
        "exception" to "java.io.IOException",
        "message" to "No space left on device",
        "fileExists" to true,
        "fileBytes" to bytes.toDouble(),
      ),
      TagWriteFailure.of(failure, before).toMap(),
    )
    val gone = TagWriteFailure.of(failure, TagWriteFile.of(File(file.parentFile, "gone.mp3"))).toMap()
    assertEquals(false, gone["fileExists"])
    assertNull(gone["fileBytes"])
  }

  /** A copy of [fixture] without its track number, disc and year, as a file never numbered. */
  private fun unnumberedCopyOf(fixture: String): File {
    val file = copyOf(fixture)
    val audio = AudioFileIO.read(file)
    val tags = (audio.tag as? WavTag)?.let { listOfNotNull(it.iD3Tag, it.infoTag) } ?: listOfNotNull(audio.tag)
    for (tag in tags) for (key in PLACE_KEYS) runCatching { tag.deleteField(key) }
    AudioFileIO.write(audio)
    val read = reader.read(file)
    check(read.trackNumber == null && read.discNumber == null && read.year == null) { "$fixture is still numbered: $read" }
    return file
  }

  /** Fills in the track number, disc and year of an unnumbered copy of [fixture]; nothing else changes. */
  private fun assertFillsInPlace(fixture: String) {
    val file = unnumberedCopyOf(fixture)
    val tagsBefore = reader.read(file)
    val audioBefore = AudioPayload.of(file)
    val fieldsBefore = OtherTagFields.of(file, except = OtherTagFields.PLACE)
    assertTrue("$fixture has other tag fields to compare", fieldsBefore.size >= 4)

    val report = writer.write(file, lyrics = null, genre = null, place = PLACE)

    assertEquals(
      "$fixture report",
      TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, trackNumber = TagDestination.TAGS, year = TagDestination.TAGS),
      report,
    )
    val tagsAfter = reader.read(file)
    assertEquals("$fixture track", "6", tagsAfter.trackNumber)
    assertEquals("$fixture disc", "2", tagsAfter.discNumber)
    assertEquals("$fixture year", "1997", tagsAfter.year)
    val unnumbered = { tags: RawTags -> tags.copy(trackNumber = null, discNumber = null, year = null, artwork = null) }
    assertEquals("$fixture other tags", unnumbered(tagsBefore), unnumbered(tagsAfter))
    assertArrayEquals("$fixture artwork", tagsBefore.artwork, tagsAfter.artwork)
    assertEquals("$fixture every other tag field", fieldsBefore, OtherTagFields.of(file, except = OtherTagFields.PLACE))
    assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
  }

  @Test fun fillsInAnMp3sTrackNumberAndYear() = assertFillsInPlace("tagged.mp3")

  @Test fun fillsInAFlacsTrackNumberAndYear() = assertFillsInPlace("tagged.flac")

  @Test fun fillsInAnM4asTrackNumberAndYear() = assertFillsInPlace("tagged-aac.m4a")

  @Test fun fillsInAnOggVorbisTrackNumberAndYear() = assertFillsInPlace("tagged.ogg")

  @Test fun fillsInAWavsTrackNumberAndYear() = assertFillsInPlace("tagged.wav")

  @Test
  fun fillsInAnUntaggedMp3() {
    val file = copyOf("untagged.mp3")
    val audioBefore = AudioPayload.of(file)
    writer.write(file, lyrics = null, genre = null, place = PLACE)
    val tags = reader.read(file)
    assertEquals(listOf("6", "2", "1997"), listOf(tags.trackNumber, tags.discNumber, tags.year))
    assertArrayEquals(audioBefore, AudioPayload.of(file))
  }

  @Test
  fun writesLyricsGenreTrackNumberAndYearTogether() {
    val file = unnumberedCopyOf("tagged.flac")
    val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Post-Rock", place = PLACE)
    assertEquals(TagWriteReport(LyricsDestination.TAGS, TagDestination.TAGS, TagDestination.TAGS, TagDestination.TAGS), report)
    val tags = reader.read(file)
    assertEquals(listOf(NEW_LYRICS, "Post-Rock", "6", "2", "1997"), listOf(tags.lyrics, tags.genre, tags.trackNumber, tags.discNumber, tags.year))
  }

  @Test
  fun aSingleDiscAlbumGetsNoDiscNumber() {
    val file = unnumberedCopyOf("tagged.mp3")
    writer.write(file, lyrics = null, genre = null, place = AlbumPlace(trackNumber = 6, discNumber = null, year = null))
    val tags = reader.read(file)
    assertEquals("6", tags.trackNumber)
    assertNull(tags.discNumber)
    assertNull(tags.year)
  }

  /** A file that has a track number and year keeps them; with nothing else to write it isn't touched. */
  private fun assertKeepsPlace(fixture: String, disc: String? = "1/2", numbered: (File) -> Unit = {}) {
    val file = copyOf(fixture).also(numbered)
    check(reader.read(file).trackNumber == "3/12" && reader.read(file).year == "2024") { "$fixture is numbered" }
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, place = PLACE)
    assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
    assertArrayEquals("$fixture untouched", before, file.readBytes())

    writer.write(file, lyrics = NEW_LYRICS, genre = null, place = PLACE).let {
      assertEquals("$fixture track number report", TagDestination.NONE, it.trackNumber)
      assertEquals("$fixture year report", TagDestination.NONE, it.year)
    }
    val tags = reader.read(file)
    assertEquals("$fixture lyrics", NEW_LYRICS, tags.lyrics)
    assertEquals("$fixture track", "3/12", tags.trackNumber)
    assertEquals("$fixture disc", disc, tags.discNumber)
    assertEquals("$fixture year", "2024", tags.year)
  }

  @Test fun anMp3KeepsItsTrackNumberAndYear() = assertKeepsPlace("tagged.mp3")

  @Test fun aFlacKeepsItsTrackNumberAndYear() = assertKeepsPlace("tagged.flac")

  @Test fun anM4aKeepsItsTrackNumberAndYear() = assertKeepsPlace("tagged-aac.m4a")

  @Test fun anOggVorbisKeepsItsTrackNumberAndYear() = assertKeepsPlace("tagged.ogg")

  /** The WAV fixture's RIFF INFO chunk has a year but no track number: one is added to it. */
  @Test
  fun aWavKeepsItsTrackNumberAndYear() =
    assertKeepsPlace("tagged.wav", disc = null) { file ->
      val audio = AudioFileIO.read(file)
      (audio.tag as WavTag).infoTag.setField(FieldKey.TRACK, "3/12")
      AudioFileIO.write(audio)
    }

  @Test
  fun keepsTheYearWhileFillingInTheTrackNumber() {
    val file = copyOf("tagged.flac")
    val audio = AudioFileIO.read(file)
    for (key in listOf(FieldKey.TRACK_TOTAL, FieldKey.TRACK, FieldKey.DISC_TOTAL, FieldKey.DISC_NO)) audio.tag.deleteField(key)
    AudioFileIO.write(audio)
    val report = writer.write(file, lyrics = null, genre = null, place = PLACE)
    assertEquals(TagDestination.TAGS, report.trackNumber)
    assertEquals(TagDestination.NONE, report.year)
    val tags = reader.read(file)
    assertEquals(listOf("6", "2", "2024"), listOf(tags.trackNumber, tags.discNumber, tags.year))
  }

  @Test
  fun opusGetsNoTrackNumberOrYear() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val placeOnly = writer.write(file, lyrics = null, genre = null, place = PLACE)
    assertEquals(
      TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, TagDestination.NOT_WRITTEN, TagDestination.NOT_WRITTEN),
      placeOnly,
    )
    assertFalse("no sidecar", File(file.parentFile, "tagged.lrc").exists())
    val withLyrics = writer.write(file, lyrics = NEW_LYRICS, genre = null, place = PLACE)
    assertEquals(
      TagWriteReport(LyricsDestination.SIDECAR, TagDestination.NONE, TagDestination.NOT_WRITTEN, TagDestination.NOT_WRITTEN),
      withLyrics,
    )
    assertArrayEquals("audio file untouched", before, file.readBytes())
  }

  /** Fills in [fixture]'s advisory tag (1, then 0 in another copy) and checks nothing else changed. */
  private fun assertFillsInAdvisory(fixture: String) {
    for (advisory in listOf(1, 0)) {
      val file = copyOf(fixture)
      check(reader.read(file).advisory == null) { "$fixture has no advisory tag" }
      val tagsBefore = reader.read(file)
      val audioBefore = AudioPayload.of(file)
      val report = writer.write(file, lyrics = null, genre = null, advisory = advisory)
      assertEquals(
        "$fixture report",
        TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, explicit = TagDestination.TAGS),
        report,
      )
      val tagsAfter = reader.read(file)
      assertEquals("$fixture advisory", advisory.toString(), tagsAfter.advisory)
      assertEquals(
        "$fixture other tags",
        tagsBefore.copy(artwork = null),
        tagsAfter.copy(advisory = null, artwork = null),
      )
      assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
    }
  }

  @Test fun fillsInAnMp3sAdvisory() = assertFillsInAdvisory("tagged.mp3")

  @Test fun fillsInAFlacsAdvisory() = assertFillsInAdvisory("tagged.flac")

  @Test fun fillsInAnM4asAdvisory() = assertFillsInAdvisory("tagged-aac.m4a")

  @Test fun fillsInAnOggVorbisAdvisory() = assertFillsInAdvisory("tagged.ogg")

  @Test fun fillsInAWavsAdvisory() = assertFillsInAdvisory("tagged.wav")

  @Test fun fillsInAnUntaggedMp3sAdvisory() = assertFillsInAdvisory("untagged.mp3")

  /** A file with an advisory tag keeps it (a YT Music download's, another app's); alone, it isn't touched. */
  private fun assertKeepsAdvisory(fixture: String, has: String) {
    val file = copyOf(fixture)
    val before = file.readBytes()
    val other = if (has == "1") 0 else 1
    val report = writer.write(file, lyrics = null, genre = null, advisory = other)
    assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
    assertArrayEquals("$fixture untouched", before, file.readBytes())

    assertEquals(TagDestination.NONE, writer.write(file, lyrics = NEW_LYRICS, genre = null, advisory = other).explicit)
    assertEquals("$fixture advisory", has, reader.read(file).advisory)
    assertEquals("$fixture lyrics", NEW_LYRICS, reader.read(file).lyrics)
  }

  @Test fun anMp3KeepsItsAdvisory() = assertKeepsAdvisory("explicit.mp3", has = "1")

  @Test fun aFlacKeepsItsAdvisory() = assertKeepsAdvisory("explicit.flac", has = "1")

  @Test fun anM4aKeepsItsAdvisory() = assertKeepsAdvisory("explicit.m4a", has = "1")

  @Test fun anOggVorbisKeepsItsAdvisory() = assertKeepsAdvisory("clean.ogg", has = "0")

  @Test
  fun writesTheAdvisoryWithEverythingElse() {
    val file = copyOf("untagged.mp3")
    val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Jazz", place = PLACE, advisory = 1)
    assertEquals(
      TagWriteReport(LyricsDestination.TAGS, TagDestination.TAGS, TagDestination.TAGS, TagDestination.TAGS, TagDestination.TAGS),
      report,
    )
    val tags = reader.read(file)
    assertEquals(listOf(NEW_LYRICS, "Jazz", "6", "1997", "1"), listOf(tags.lyrics, tags.genre, tags.trackNumber, tags.year, tags.advisory))
  }

  @Test
  fun opusGetsNoAdvisory() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, advisory = 1)
    assertEquals(
      TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, explicit = TagDestination.NOT_WRITTEN),
      report,
    )
    assertArrayEquals("audio file untouched", before, file.readBytes())
  }

  /**
   * A quality replacement's new copy (#454): YouTube's fragmented M4A, tagged at download with
   * the replaced file's tags ([DownloadTagWriter], `keepTagsOf`), which can lack lyrics, a genre,
   * a track number or a year. The fill-in then writes those into it. jaudiotagger can't grow a
   * fragmented file's moov ("incorrect offsets written"), so this failed at the write step.
   */
  private fun replacementCopy(lyrics: String?): File {
    val file = copyOf("fragmented-aac.m4a", "Get Lucky.m4a")
    val tags = DownloadTags(
      title = "Get Lucky",
      artist = "Daft Punk, Pharrell Williams",
      album = "Random Access Memories",
      albumArtist = null,
      year = null,
      trackNumber = null,
      genre = null,
      lyrics = lyrics,
    )
    DownloadTagWriter().write(file, tags, Fixtures.cover())
    return file
  }

  /** What the fill-in must leave as it was: the replacement's tags, the audio, and every fragment the index finds. */
  private fun assertKeepsTheReplacementCopy(file: File, write: () -> Unit) {
    val before = reader.read(file)
    val audioBefore = AudioPayload.of(file)
    val fragmentsBefore = Mp4Boxes.of(file).count { it.type == "moof" }

    write()

    val after = reader.read(file)
    assertEquals(
      listOf(before.title, before.artist, before.album),
      listOf(after.title, after.artist, after.album),
    )
    assertArrayEquals("cover", Fixtures.cover(), after.artwork)
    assertArrayEquals("audio", audioBefore, AudioPayload.of(file))
    val boxes = Mp4Boxes.of(file)
    assertEquals(fragmentsBefore, boxes.count { it.type == "moof" })
    assertEquals(boxes.filter { it.type == "moof" }.map { it.offset }.toSet(), Mp4Boxes.fragmentIndex(file).toSet())
  }

  @Test
  fun fillsInTheLyricsAndGenreOfAReplacementsFragmentedM4a() {
    val file = replacementCopy(lyrics = null)
    assertKeepsTheReplacementCopy(file) {
      val report = writer.write(file, lyrics = NEW_LYRICS, genre = "Dance")
      assertEquals(TagWriteReport(LyricsDestination.TAGS, TagDestination.TAGS), report)
    }
    val tags = reader.read(file)
    assertEquals(NEW_LYRICS, tags.lyrics)
    assertEquals(listOf("Dance"), tags.genres)
    assertFalse("sidecar", File(file.parentFile, "Get Lucky.lrc").exists())
  }

  @Test
  fun aReplacementsFragmentedM4aKeepsItsLyricsWhenTheRestIsFilledIn() {
    val file = replacementCopy(lyrics = FIXTURE_LYRICS)
    assertKeepsTheReplacementCopy(file) {
      writer.write(file, lyrics = null, genre = "Dance", place = PLACE, advisory = 1)
    }
    val tags = reader.read(file)
    assertEquals(FIXTURE_LYRICS, tags.lyrics)
    assertEquals(listOf("Dance", "6", "1997", "1"), listOf(tags.genre, tags.trackNumber, tags.year, tags.advisory))
  }

  /**
   * Writes a first-release date into a copy of [fixture] as [fields] (as [OtherTagFields] names
   * them) and checks it reads back, and that nothing else changed: Year, every other tag field and
   * the audio.
   */
  private fun assertWritesOriginalDate(fixture: String, vararg fields: String) {
    val file = copyOf(fixture)
    val tagsBefore = reader.read(file)
    val audioBefore = AudioPayload.of(file)
    val fieldsBefore = OtherTagFields.of(file)
    assertNull("$fixture has no original date yet", tagsBefore.releaseDate)

    val report = writer.write(file, lyrics = null, genre = null, originalDate = "1985-06-21")

    assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, originalDate = TagDestination.TAGS), report)
    val tagsAfter = reader.read(file)
    assertEquals("$fixture original date", "1985-06-21", tagsAfter.releaseDate)
    assertEquals("$fixture other tags", tagsBefore.copy(artwork = null), tagsAfter.copy(releaseDate = null, artwork = null))
    assertArrayEquals("$fixture artwork", tagsBefore.artwork, tagsAfter.artwork)
    val fieldsAfter = OtherTagFields.of(file)
    assertEquals("$fixture new fields", fields.toSet(), fieldsAfter.keys - fieldsBefore.keys)
    assertEquals("$fixture every other tag field", fieldsBefore, fieldsAfter - fields.toSet())
    assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
  }

  @Test fun writesAnMp3sOriginalDateAsTdor() = assertWritesOriginalDate("tagged.mp3", "ID3:TDOR")

  @Test fun writesAnUntaggedMp3sOriginalDateAsTdor() = assertWritesOriginalDate("untagged.mp3", "ID3:TDOR")

  /** ID3v2.3 has no TDOR, and its TORY holds a year alone: the whole date goes in a TXXX frame beside it. */
  @Test fun writesAnId3v23OriginalDateAsToryAndTxxx() = assertWritesOriginalDate("lyrics.mp3", "ID3:TORY", "ID3:TXXX")

  @Test
  fun anId3v23OriginalYearIsToryAlone() {
    val file = copyOf("lyrics.mp3")
    val before = OtherTagFields.of(file).keys
    writer.write(file, lyrics = null, genre = null, originalDate = "1985")
    assertEquals(setOf("ID3:TORY"), OtherTagFields.of(file).keys - before)
    assertEquals("1985", reader.read(file).releaseDate)
  }

  @Test fun writesAFlacsOriginalDate() = assertWritesOriginalDate("tagged.flac", "ORIGINALDATE")

  @Test fun writesAnOggVorbisOriginalDate() = assertWritesOriginalDate("tagged.ogg", "ORIGINALDATE")

  @Test fun writesAnM4asOriginalDate() = assertWritesOriginalDate("tagged-aac.m4a", "----:com.apple.iTunes:ORIGINALDATE")

  @Test fun writesAnAlacM4asOriginalDate() = assertWritesOriginalDate("tagged-alac.m4a", "----:com.apple.iTunes:ORIGINALDATE")

  @Test fun writesAWavsOriginalDateInItsId3Chunk() = assertWritesOriginalDate("tagged.wav", "ID3:TDOR")

  /** An original date the file has, under any tagger's name, stays, and the file isn't touched. */
  @Test
  fun keepsAnOriginalDateTheFileHas() {
    for ((fixture, set) in listOf<Pair<String, (org.jaudiotagger.tag.Tag) -> Unit>>(
      "tagged.mp3" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
      "tagged.mp3" to { it.setField(FieldKey.ORIGINALRELEASEDATE, "1984") },
      "tagged.flac" to { (it as org.jaudiotagger.tag.flac.FlacTag).setField("ORIGINALYEAR", "1984") },
      "tagged.ogg" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
      "tagged-aac.m4a" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
    )) {
      val file = copyOf(fixture)
      val audio = AudioFileIO.read(file)
      set(audio.tag)
      AudioFileIO.write(audio)
      val before = file.readBytes()
      val report = writer.write(file, lyrics = null, genre = null, originalDate = "1985-06-21")
      assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), report)
      assertArrayEquals("$fixture untouched", before, file.readBytes())
      assertEquals("$fixture date", "1984", reader.read(file).releaseDate)
    }
  }

  @Test
  fun opusGetsNoOriginalDate() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    val report = writer.write(file, lyrics = null, genre = null, originalDate = "1985-06-21")
    assertEquals(TagDestination.NOT_WRITTEN, report.originalDate)
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun anOriginalDateForAReadOnlyFileFailsAtTheWriteStepAndLeavesIt() {
    val file = copyOf("tagged.flac")
    val before = file.readBytes()
    assertTrue(file.setReadOnly())
    try {
      val failure = assertThrows(TagWriteStepException::class.java) {
        writer.write(file, lyrics = null, genre = null, originalDate = "1985-06-21")
      }
      assertEquals(TagWriteStep.WRITE, failure.step)
      assertArrayEquals(before, file.readBytes())
    } finally {
      file.setWritable(true)
    }
  }

  @Test
  fun anOriginalDateForAFileGoneFailsAtTheReadStep() {
    val file = File(copyOf("tagged.mp3").parentFile, "gone.mp3")
    val failure = assertThrows(TagWriteStepException::class.java) {
      writer.write(file, lyrics = null, genre = null, originalDate = "1985")
    }
    assertEquals(TagWriteStep.READ, failure.step)
  }

  /** Each fixture with an original date of 1984 set under one of the names taggers give it. */
  private val datedFixtures = listOf<Pair<String, (org.jaudiotagger.tag.Tag) -> Unit>>(
    "tagged.mp3" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
    "tagged.mp3" to { it.setField(FieldKey.ORIGINALRELEASEDATE, "1984") },
    "tagged.flac" to { (it as org.jaudiotagger.tag.flac.FlacTag).setField("ORIGINALYEAR", "1984") },
    "tagged.flac" to { (it as org.jaudiotagger.tag.flac.FlacTag).setField("ORIGINALDATE", "1984") },
    "tagged.ogg" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
    "tagged-aac.m4a" to { it.setField(FieldKey.ORIGINAL_YEAR, "1984") },
  )

  private fun datedCopy(fixture: String, set: (org.jaudiotagger.tag.Tag) -> Unit): File {
    val file = copyOf(fixture)
    val audio = AudioFileIO.read(file)
    set(audio.tag)
    AudioFileIO.write(audio)
    assertEquals("$fixture dated", "1984", reader.read(file).releaseDate)
    return file
  }

  /**
   * A typed date is the owner's correction: unlike [SongTagWriter.write], which keeps an
   * original date the file has, it replaces it, under whatever name it was, and nothing else.
   */
  @Test
  fun aTypedDateReplacesTheOriginalDateTheFileHas() {
    for ((fixture, set) in datedFixtures) {
      val file = datedCopy(fixture, set)
      val tagsBefore = reader.read(file)
      val audioBefore = AudioPayload.of(file)
      val report = writer.replaceOriginalDate(file, "1985-06-21")
      assertEquals("$fixture report", TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, originalDate = TagDestination.TAGS), report)
      val tagsAfter = reader.read(file)
      assertEquals("$fixture date", "1985-06-21", tagsAfter.releaseDate)
      assertEquals("$fixture other tags", tagsBefore.copy(releaseDate = null, artwork = null), tagsAfter.copy(releaseDate = null, artwork = null))
      assertArrayEquals("$fixture audio", audioBefore, AudioPayload.of(file))
    }
  }

  /** An ID3v2.3 date with a day lives in TORY and TXXX: a typed year leaves neither behind. */
  @Test
  fun aTypedYearReplacesAnId3v23FullDate() {
    val file = copyOf("lyrics.mp3")
    writer.write(file, lyrics = null, genre = null, originalDate = "1985-06-21")
    writer.replaceOriginalDate(file, "1990")
    assertEquals("1990", reader.read(file).releaseDate)
  }

  @Test fun aTypedDateGoesIntoAFileWithoutOne() {
    val file = copyOf("tagged.flac")
    assertEquals(TagDestination.TAGS, writer.replaceOriginalDate(file, "1985-06").originalDate)
    assertEquals("1985-06", reader.read(file).releaseDate)
  }

  /** Clearing a typed date takes the file's original date out, so the lookup can find one again. */
  @Test
  fun clearingATypedDateTakesTheOriginalDateOut() {
    for ((fixture, set) in datedFixtures + ("tagged.wav" to { it: org.jaudiotagger.tag.Tag -> (it as WavTag).iD3Tag.setField(FieldKey.ORIGINAL_YEAR, "1984") })) {
      val file = datedCopy(fixture, set)
      val tagsBefore = reader.read(file)
      val report = writer.replaceOriginalDate(file, null)
      assertEquals("$fixture report", TagDestination.TAGS, report.originalDate)
      val tagsAfter = reader.read(file)
      assertNull("$fixture date", tagsAfter.releaseDate)
      assertEquals("$fixture other tags", tagsBefore.copy(releaseDate = null, artwork = null), tagsAfter.copy(artwork = null))
    }
  }

  @Test
  fun clearingAFileWithoutAnOriginalDateLeavesItUntouched() {
    val file = copyOf("tagged.mp3")
    val before = file.readBytes()
    assertEquals(TagWriteReport(LyricsDestination.NONE, TagDestination.NONE), writer.replaceOriginalDate(file, null))
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun opusTakesNoTypedDate() {
    val file = copyOf("tagged.opus")
    val before = file.readBytes()
    assertEquals(TagDestination.NOT_WRITTEN, writer.replaceOriginalDate(file, "1985").originalDate)
    assertArrayEquals(before, file.readBytes())
  }

  @Test
  fun aTypedDateForAReadOnlyFileFailsAtTheWriteStep() {
    val file = copyOf("tagged.flac")
    assertTrue(file.setReadOnly())
    try {
      val failure = assertThrows(TagWriteStepException::class.java) { writer.replaceOriginalDate(file, "1985") }
      assertEquals(TagWriteStep.WRITE, failure.step)
    } finally {
      file.setWritable(true)
    }
  }

  @Test
  fun reportsWhereTheOriginalDateWentToJs() {
    val report = TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, originalDate = TagDestination.NOT_WRITTEN)
    assertEquals("notWritten", report.toMap()["originalDate"])
  }

  /** A genre Wave replaces on its own (#2929), and its Undo: several genres come back as they were. */
  @Test
  fun replacesGenresAndPutsTheOldOnesBackExactly() {
    for (fixture in EVERY_FORMAT) for (old in listOf(listOf("rock"), listOf("Rock", "Trip-Hop; Dub", "Música Eletrônica"))) {
      val file = copyOf(fixture)
      writer.replaceGenres(file, old, expected = writer.genres(file)!!, wholeOnly = false)
      assertEquals("$fixture before", old, writer.genres(file))
      val tagsBefore = reader.read(file)
      val fieldsBefore = OtherTagFields.of(file)

      assertEquals(TagDestination.TAGS, writer.replaceGenres(file, listOf("Shoegaze"), expected = old, wholeOnly = true).genre)
      assertEquals("$fixture replaced", listOf("Shoegaze"), reader.read(file).genres)
      assertEquals("$fixture other fields", fieldsBefore, OtherTagFields.of(file))

      assertEquals(TagDestination.TAGS, writer.replaceGenres(file, old, expected = listOf("Shoegaze"), wholeOnly = false).genre)
      assertEquals("$fixture undone", tagsBefore.copy(artwork = null), reader.read(file).copy(artwork = null))
      assertEquals("$fixture undone again", TagDestination.NONE, writer.replaceGenres(file, old, expected = listOf("Shoegaze"), wholeOnly = false).genre)
    }
  }

  /** Undo and the next start know Wave's genre by reading it back. */
  @Test
  fun aReplacedGenreReadsBackAsWritten() {
    for (fixture in EVERY_FORMAT + "lyrics.mp3") for (genre in listOf("Rock", "R&B/Soul", "Hip-Hop; Rap", "Música Eletrônica")) {
      val file = copyOf(fixture)
      writer.write(file, lyrics = null, genre = "Jazz")
      writer.replaceGenres(file, listOf(genre), expected = listOf("Jazz"), wholeOnly = true)
      assertEquals(fixture, listOf(genre), writer.genres(file))
    }
  }

  @Test
  fun aGenreChangedMeanwhileStays() {
    for (fixture in EVERY_FORMAT) {
      val file = copyOf(fixture)
      writer.write(file, lyrics = null, genre = "Jazz")
      val before = file.readBytes()
      for (alone in listOf(true, false))
        assertEquals(TagDestination.NONE, writer.replaceGenres(file, listOf("Shoegaze"), expected = listOf("Rock"), wholeOnly = alone).genre)
      assertArrayEquals(fixture, before, file.readBytes())
    }
  }

  @Test
  fun aGenreIsReplacedOnlyWholeAndOnlyWhereTagsAreWritten() {
    val file = copyOf("tagged.flac")
    val own = writer.genres(file)!!
    val full = SongTagWriter(SongStorage(room = { 0 }))
    val failure = assertThrows(TagWriteStepException::class.java) { full.replaceGenres(file, listOf("Shoegaze"), expected = own, wholeOnly = true) }
    assertTrue(failure.cause is NoRoomToTagException)
    assertEquals(own, writer.genres(file))
    // An Undo is asked for: it is written in place.
    assertEquals(TagDestination.TAGS, full.replaceGenres(file, listOf("Shoegaze"), expected = own, wholeOnly = false).genre)
    assertEquals(listOf("Shoegaze"), writer.genres(file))

    val opus = copyOf("tagged.opus")
    assertNull(writer.genres(opus))
    assertEquals(TagDestination.NOT_WRITTEN, writer.replaceGenres(opus, listOf("Shoegaze"), expected = emptyList(), wholeOnly = false).genre)
  }

  @Test
  fun reportsWhereTheAdvisoryWentToJs() {
    val report = TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, explicit = TagDestination.TAGS)
    assertEquals("tags", report.toMap()["explicit"])
  }

  private companion object {
    /** Each way a song's tags are written. */
    val EVERY_FORMAT = listOf("untagged.mp3", "tagged.mp3", "tagged.flac", "tagged-aac.m4a", "tagged-alac.m4a", "tagged.ogg", "tagged.wav", "fragmented-aac.m4a")
    val PLACE = AlbumPlace(trackNumber = 6, discNumber = 2, year = 1997)
    val PLACE_KEYS = listOf(FieldKey.TRACK_TOTAL, FieldKey.TRACK, FieldKey.DISC_TOTAL, FieldKey.DISC_NO, FieldKey.YEAR)
    const val NEW_LYRICS = "[00:00.40]Nova letra\n[00:01.10]Second new line"
    const val FIXTURE_LYRICS = "[00:00.50]Olá, onda\n[00:01.00]Second line"
  }
}

/** The start of a JPEG file: enough for the writer to take it as one. */
private val JPEG = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 16, 'J'.code.toByte(), 'F'.code.toByte())
