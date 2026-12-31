package expo.modules.wavenative.tags

import expo.modules.wavenative.files.FileState
import expo.modules.wavenative.lyrics.Sidecars
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.jaudiotagger.audio.AudioFile
import org.jaudiotagger.audio.AudioFileIO
import org.jaudiotagger.audio.exceptions.CannotReadException
import org.jaudiotagger.audio.exceptions.InvalidAudioFrameException
import org.jaudiotagger.audio.mp3.MP3File
import org.jaudiotagger.tag.FieldKey
import org.jaudiotagger.tag.Tag
import org.jaudiotagger.tag.flac.FlacTag
import org.jaudiotagger.tag.id3.AbstractID3v2Tag
import org.jaudiotagger.tag.id3.ID3v1Tag
import org.jaudiotagger.tag.id3.ID3v24Tag
import org.jaudiotagger.tag.images.ArtworkFactory
import org.jaudiotagger.tag.wav.WavTag

/** Where found lyrics went: the file's tags, a sidecar `.lrc` beside it, or nowhere (none found). */
enum class LyricsDestination(val id: String) {
  TAGS("tags"),
  SIDECAR("sidecar"),
  NONE("none"),
}

/**
 * Where a found genre, track number, year or advisory went: the file's tags,
 * nowhere for a format without tag writing, or none (nothing found, or a track
 * number, year or advisory the file already has and keeps).
 */
enum class TagDestination(val id: String) {
  TAGS("tags"),
  NOT_WRITTEN("notWritten"),
  NONE("none"),
}

/** Where a song sits on its album and the album's year, as found: each null when not found. */
data class AlbumPlace(val trackNumber: Int? = null, val discNumber: Int? = null, val year: Int? = null)

data class TagWriteReport(
  val lyrics: LyricsDestination,
  val genre: TagDestination,
  /** The track number, with the disc. */
  val trackNumber: TagDestination = TagDestination.NONE,
  val year: TagDestination = TagDestination.NONE,
  /** The advisory tag ([Advisory]), whether the song is explicit. */
  val explicit: TagDestination = TagDestination.NONE,
  /** The first-release date ([OriginalDate]). */
  val originalDate: TagDestination = TagDestination.NONE,
  /** The embedded front cover. */
  val cover: TagDestination = TagDestination.NONE,
  /** The album tag: a music video downloaded as a song's, from Deezer (#1952). */
  val album: TagDestination = TagDestination.NONE,
) {
  fun toMap(): Map<String, String> =
    mapOf(
      "lyrics" to lyrics.id,
      "genre" to genre.id,
      "trackNumber" to trackNumber.id,
      "year" to year.id,
      "explicit" to explicit.id,
      "originalDate" to originalDate.id,
      "cover" to cover.id,
      "album" to album.id,
    )
}

/**
 * Writes a song's lyrics and genre into its file, replacing what is there, and
 * fills in its track number, disc number, year, advisory tag ([Advisory]:
 * 1 explicit, 0 clean), first-release date ([OriginalDate]), album and front cover, keeping any the file already has
 * (but a cover the caller says to replace: a music video's thumbnail, #1952; and with an album artist,
 * the song moves to that album: its place there replaces the file's whole), with jaudiotagger
 * (MP3, FLAC, M4A, Ogg Vorbis and WAV; a fragmented M4A, what YouTube serves,
 * through [FragmentedMp4]). Only those fields change: the audio
 * and every other tag are left as they were. The disc number is written only
 * with the track number it belongs to.
 *
 * A format it can't write tags to (Opus, raw AAC) gets the lyrics in a
 * sidecar `.lrc` beside it instead, and its genre, track number, year,
 * advisory and original date aren't written. A sidecar that is already there is replaced too, since the
 * Lyrics view would show it over the tags. With nothing to write the file
 * isn't touched at all.
 *
 * With `keepOwn` (Fix Songs, by hand or on its own) nothing is replaced: lyrics in the tags or a
 * sidecar and a genre the file has stay, whatever the index said when they were looked up, unless
 * `replaceGenre` asks for the genre to be replaced (a replacement the listener chose). With
 * `wholeOnly` (Wave on its own) a song that can't be replaced whole ([WholeRewrite]) isn't written
 * at all.
 *
 * Lyrics are LRC for synced lyrics, plain text otherwise. Throws a
 * [TagWriteStepException] naming the step that failed (reading the file or
 * writing it) when the file can't be written, or another file took its place or something else
 * wrote it meanwhile ([SongChangedException]); it is then left as it was, or, with no room for a
 * copy, as jaudiotagger left it. [storage] is where the file is.
 */
class SongTagWriter(private val storage: SongStorage = SongStorage()) {
  init {
    JAudioTaggerReader.configure()
  }

  fun write(
    file: File,
    lyrics: String?,
    genre: String?,
    place: AlbumPlace = AlbumPlace(),
    advisory: Int? = null,
    originalDate: String? = null,
    cover: ByteArray? = null,
    album: String? = null,
    replaceCover: Boolean = false,
    albumArtist: String? = null,
    keepOwn: Boolean = false,
    replaceGenre: Boolean = false,
    wholeOnly: Boolean = keepOwn,
  ): TagWriteReport {
    if (keepOwn) {
      val asRead = stateOf(file)
      // As a scan reads it, which finds lyrics under more names than they are written to.
      val own = TagWriteStep.READ.attempt { if (takesTags(file) && readForWriting(file) != null) JAudioTaggerReader().read(file) else null }
      return writeFound(
        file,
        lyrics.takeIf { own?.lyrics == null && Sidecars.find(file) == null },
        genre.takeIf { own?.genre == null || replaceGenre },
        place, advisory, originalDate, cover, album, replaceCover, albumArtist,
        wholeOnly = wholeOnly,
        asRead = asRead,
      )
    }
    return writeFound(file, lyrics, genre, place, advisory, originalDate, cover, album, replaceCover, albumArtist, wholeOnly = wholeOnly, asRead = null)
  }

  private fun writeFound(
    file: File,
    lyrics: String?,
    genre: String?,
    place: AlbumPlace,
    advisory: Int?,
    originalDate: String?,
    cover: ByteArray?,
    album: String?,
    replaceCover: Boolean,
    albumArtist: String?,
    wholeOnly: Boolean,
    /** The file before anything of it was read; null when nothing was yet. */
    asRead: FileState?,
  ): TagWriteReport {
    // An image that isn't a JPEG, PNG, WebP or GIF isn't embedded: players couldn't show it.
    val image = cover?.takeIf { CoverDownload.mimeTypeOf(it) != null }
    val albumTitle = album?.takeIf { it.isNotBlank() }
    if (lyrics == null && genre == null && place.trackNumber == null && place.year == null && advisory == null && originalDate == null && image == null && albumTitle == null) {
      return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE)
    }
    val found = asRead ?: stateOf(file)
    val audio = TagWriteStep.READ.attempt { if (takesTags(file)) readForWriting(file) else null }
    if (audio == null) {
      lyrics?.let { TagWriteStep.WRITE.attempt { writeSidecar(file, it, Sidecars.find(file)) } }
      return TagWriteReport(
        lyrics = if (lyrics != null) LyricsDestination.SIDECAR else LyricsDestination.NONE,
        genre = notWritten(genre),
        trackNumber = notWritten(place.trackNumber),
        year = notWritten(place.year),
        explicit = notWritten(advisory),
        originalDate = notWritten(originalDate),
        cover = notWritten(image),
        album = notWritten(albumTitle),
      )
    }
    // What the file has, as a scan reads it, is kept, unless the song moves to another album.
    val movedArtist = albumArtist?.takeIf { it.isNotBlank() && albumTitle != null }
    val moves = movedArtist != null
    val trackNumber = place.trackNumber?.takeUnless { !moves && audio.has(FieldKey.TRACK) }
    val discNumber = place.discNumber?.takeIf { trackNumber != null && (moves || !audio.has(FieldKey.DISC_NO)) }
    val year = place.year?.takeUnless { !moves && audio.has(FieldKey.YEAR) }
    val newAdvisory = advisory?.takeUnless { audio.hasAdvisory() }
    val newOriginalDate = originalDate?.takeUnless { audio.hasOriginalDate() }
    val newCover = image?.takeUnless { !replaceCover && audio.hasCover() }
    val newAlbum = albumTitle?.takeUnless { !moves && audio.has(FieldKey.ALBUM) }
    if (lyrics == null && genre == null && trackNumber == null && year == null && newAdvisory == null && newOriginalDate == null && newCover == null && newAlbum == null) {
      return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE)
    }
    TagWriteStep.WRITE.attempt {
      writeInto(audio, file, lyrics, genre, trackNumber, discNumber, year, newAdvisory, newOriginalDate, newCover, newAlbum, movedArtist, wholeOnly, found)
    }
    return TagWriteReport(
      lyrics = if (lyrics != null) LyricsDestination.TAGS else LyricsDestination.NONE,
      genre = writtenIf(genre),
      trackNumber = writtenIf(trackNumber),
      year = writtenIf(year),
      explicit = writtenIf(newAdvisory),
      originalDate = writtenIf(newOriginalDate),
      cover = writtenIf(newCover),
      album = writtenIf(newAlbum),
    )
  }

  /**
   * Replaces the file's original date ([OriginalDate]) with one the owner typed, or takes it out
   * ([date] null), changing nothing else. Unlike [write], which keeps an original date the file
   * has, this is the owner's own correction, so it goes over whatever date is there, under any
   * name. Clearing a file without one doesn't touch it; a format Wave doesn't write tags to
   * (Opus, raw AAC) reports `NOT_WRITTEN`.
   */
  fun replaceOriginalDate(file: File, date: String?): TagWriteReport {
    val asRead = stateOf(file)
    val audio = TagWriteStep.READ.attempt { if (takesTags(file)) readForWriting(file) else null }
      ?: return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, originalDate = TagDestination.NOT_WRITTEN)
    if (date == null && !audio.hasOriginalDate()) return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE)
    TagWriteStep.WRITE.attempt {
      val tag = tagToWrite(audio)
      OriginalDate.remove(tag)
      date?.let { OriginalDate.write(tag, it) }
      FragmentedMp4.writeTag(audio, file, asRead = asRead, storage = storage)
    }
    return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE, originalDate = TagDestination.TAGS)
  }

  /** [file]'s genres as a scan reads them, or null when Wave doesn't write tags to it. */
  fun genres(file: File): List<String>? =
    TagWriteStep.READ.attempt {
      if (takesTags(file) && readForWriting(file) != null) JAudioTaggerReader().read(file).genres else null
    }

  /**
   * Replaces every genre [file] has with [genres], changing nothing else, only while
   * the file's are exactly [expected], as [genres] read them. With [wholeOnly] (Wave replacing one
   * on its own) only whole ([WholeRewrite]). Reports `NONE` when the file kept its own: it has other genres than
   * [expected], or [genres] already.
   */
  fun replaceGenres(file: File, genres: List<String>, expected: List<String>, wholeOnly: Boolean): TagWriteReport {
    val asRead = stateOf(file)
    val own = genres(file) ?: return TagWriteReport(LyricsDestination.NONE, TagDestination.NOT_WRITTEN)
    if (own == genres || own != expected) return TagWriteReport(LyricsDestination.NONE, TagDestination.NONE)
    val audio = TagWriteStep.READ.attempt { AudioFileIO.read(file) }
    TagWriteStep.WRITE.attempt {
      val tag = tagToWrite(audio)
      tag.deleteField(FieldKey.GENRE)
      genres.forEach { tag.addField(FieldKey.GENRE, it) }
      // The INFO chunk holds one genre.
      (audio.tag as? WavTag)?.takeIf { it.isExistingInfoTag }?.infoTag?.let { info ->
        info.deleteField(FieldKey.GENRE)
        genres.firstOrNull()?.let { info.setField(FieldKey.GENRE, it) }
      }
      FragmentedMp4.writeTag(audio, file, asRead = asRead, wholeOnly = wholeOnly, storage = storage)
    }
    return TagWriteReport(LyricsDestination.NONE, TagDestination.TAGS)
  }

  private fun writeInto(
    audio: AudioFile,
    file: File,
    lyrics: String?,
    genre: String?,
    trackNumber: Int?,
    discNumber: Int?,
    year: Int?,
    newAdvisory: Int?,
    newOriginalDate: String?,
    newCover: ByteArray?,
    newAlbum: String?,
    movedArtist: String?,
    wholeOnly: Boolean,
    asRead: FileState,
  ) {
    val tag = tagToWrite(audio)
    // A WAV file's RIFF INFO chunk, when it has one, gets what it has a field for (no lyrics, no disc).
    val info = (audio.tag as? WavTag)?.takeIf { it.isExistingInfoTag }?.infoTag
    if (movedArtist != null) {
      // What the old album said of the song goes with it.
      for (key in OLD_ALBUM) for (each in listOfNotNull(tag, info)) runCatching { each.deleteField(key) }
      (tag as? AbstractID3v2Tag)?.let { JAudioTaggerReader.removeUserCompilationFlag(it) }
      tag.setField(FieldKey.ALBUM_ARTIST, movedArtist)
    }
    if (lyrics != null) tag.replace(FieldKey.LYRICS, lyrics)
    if (genre != null) {
      tag.replace(FieldKey.GENRE, genre)
      info?.replace(FieldKey.GENRE, genre)
    }
    trackNumber?.let {
      tag.setField(FieldKey.TRACK, it.toString())
      info?.setField(FieldKey.TRACK, it.toString())
    }
    discNumber?.let { tag.setField(FieldKey.DISC_NO, it.toString()) }
    year?.let {
      tag.setField(FieldKey.YEAR, it.toString())
      info?.setField(FieldKey.YEAR, it.toString())
    }
    newAdvisory?.let { Advisory.write(tag, it) }
    newOriginalDate?.let { OriginalDate.write(tag, it) }
    newAlbum?.let {
      tag.setField(FieldKey.ALBUM, it)
      info?.setField(FieldKey.ALBUM, it)
    }
    newCover?.let {
      // A cover the caller replaces (a music video's thumbnail) goes first: a file shows its first.
      tag.deleteArtworkField()
      // jaudiotagger builds a FLAC picture from an Artwork by reading the image's size, which
      // its Android build can't do: a FLAC takes its picture block as it is.
      if (tag is FlacTag) {
        tag.setField(tag.createArtworkField(it, FRONT_COVER, CoverDownload.mimeTypeOf(it), "", 0, 0, 0, 0))
      } else {
        tag.setField(
          ArtworkFactory.getNew().apply {
            binaryData = it
            mimeType = CoverDownload.mimeTypeOf(it)
            pictureType = FRONT_COVER
          },
        )
      }
    }
    // A YouTube download or a quality replacement's copy is a fragmented M4A (#454).
    FragmentedMp4.writeTag(audio, file, asRead = asRead, wholeOnly = wholeOnly, storage = storage)
    if (lyrics != null) Sidecars.find(file)?.let { writeSidecar(file, lyrics, it) }
  }

  private fun notWritten(value: Any?): TagDestination =
    if (value != null) TagDestination.NOT_WRITTEN else TagDestination.NONE

  private fun writtenIf(value: Any?): TagDestination = if (value != null) TagDestination.TAGS else TagDestination.NONE

  /**
   * Whether the file has a value for [key] where a scan reads it
   * (`JAudioTaggerReader`): its tag or, for a WAV file, its ID3 or INFO chunk.
   */
  private fun AudioFile.has(key: FieldKey): Boolean {
    val tags = (tag as? WavTag)?.let { listOfNotNull(it.iD3Tag, it.infoTag) } ?: listOfNotNull(tag)
    return tags.any { runCatching { it.getFirst(key) }.getOrNull()?.isNotBlank() == true }
  }

  /** Whether the file has an advisory tag where a scan reads it (`JAudioTaggerReader`). */
  private fun AudioFile.hasAdvisory(): Boolean {
    val id3 = (tag as? AbstractID3v2Tag) ?: (this as? MP3File)?.iD3v2Tag ?: (tag as? WavTag)?.iD3Tag
    return Advisory.read(tag, id3) != null
  }

  /** Whether the file has an embedded picture in any of its tags. */
  private fun AudioFile.hasCover(): Boolean {
    val tags = (tag as? WavTag)?.let { listOfNotNull(it.iD3Tag) } ?: listOfNotNull(tag, (this as? MP3File)?.iD3v2Tag)
    return tags.any { runCatching { it.firstArtwork }.getOrNull() != null }
  }

  /** Whether the file has an original date where a scan reads it (`JAudioTaggerReader`). */
  private fun AudioFile.hasOriginalDate(): Boolean {
    val tags = (tag as? WavTag)?.let { listOfNotNull(it.iD3Tag, it.infoTag) } ?: listOfNotNull(tag)
    return tags.any { OriginalDate.read(it) != null }
  }

  /** [file] as it is now, taken before it is read: a write goes only over that very file. */
  private fun stateOf(file: File): FileState = TagWriteStep.READ.attempt { FileState.of(file) }

  /** The file read for writing, or null when jaudiotagger can't parse it (a sidecar does instead). */
  private fun readForWriting(file: File): AudioFile? =
    try {
      AudioFileIO.read(file)
    } catch (e: CannotReadException) {
      null
    } catch (e: InvalidAudioFrameException) {
      null
    }

  /**
   * The tag to set the fields in, created when the file has none. An MP3's is
   * its ID3v2 tag (an ID3v1 one has no lyrics), a new one starting with what the ID3v1 one says,
   * since only the ID3v2 tag is read once there is one. A WAV file keeps them in an ID3
   * chunk, since its RIFF INFO chunk has no lyrics field; the genre also goes
   * into the INFO chunk when there is one, so readers of either see it.
   */
  private fun tagToWrite(audio: AudioFile): Tag {
    if (audio is MP3File) {
      if (!audio.hasID3v2Tag()) audio.setID3v2Tag(audio.iD3v1Tag?.let(::fromId3v1) ?: ID3v24Tag())
      return audio.iD3v2Tag
    }
    val wav = audio.tag as? WavTag
    if (wav != null) {
      if (!wav.isExistingId3Tag || wav.iD3Tag == null) wav.setID3Tag(ID3v24Tag())
      return wav.iD3Tag
    }
    return audio.tagOrCreateAndSetDefault
  }

  private fun fromId3v1(old: ID3v1Tag): ID3v24Tag {
    val tag = ID3v24Tag(old)
    // jaudiotagger names its genre "(17) Rock".
    old.getFirst(FieldKey.GENRE).takeIf { it.isNotBlank() }?.let { tag.replace(FieldKey.GENRE, it) }
    return tag
  }

  private fun Tag.replace(key: FieldKey, value: String) {
    deleteField(key)
    setField(key, value)
  }

  /** Writes [lyrics] into [existing], or `Song.lrc` beside [audio], as UTF-8. */
  private fun writeSidecar(audio: File, lyrics: String, existing: File?) {
    val target = existing ?: File(audio.parentFile, "${audio.nameWithoutExtension}.lrc")
    val temp = File(target.parentFile, ".${target.name}.tmp")
    temp.writeBytes(lyrics.toByteArray(Charsets.UTF_8))
    try {
      Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE)
    } catch (e: IOException) {
      temp.delete()
      throw e
    }
  }

  companion object {
    /** ID3/FLAC picture type 3, "Cover (front)". */
    private const val FRONT_COVER = 3

    /** What places a song on an album: replaced whole when it moves to another. */
    private val OLD_ALBUM = listOf(
      FieldKey.ALBUM, FieldKey.ALBUM_SORT, FieldKey.ALBUM_ARTIST, FieldKey.ALBUM_ARTIST_SORT, FieldKey.IS_COMPILATION,
      FieldKey.TRACK, FieldKey.TRACK_TOTAL, FieldKey.DISC_NO, FieldKey.DISC_TOTAL, FieldKey.YEAR,
    )

    private val TAGGABLE = setOf("mp3", "flac", "m4a", "mp4", "wav", "ogg", "oga")

    /** Whether Wave writes [file]'s tags (Opus, even in a `.ogg`, and raw AAC get a sidecar). */
    fun takesTags(file: File): Boolean {
      val extension = file.extension.lowercase()
      if (extension !in TAGGABLE) return false
      return !(extension == "ogg" || extension == "oga") || !OggOpusReader.isOpus(file)
    }
  }
}
