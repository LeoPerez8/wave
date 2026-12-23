package expo.modules.wavenative.locale

/** Resolved Wave language, shared by foreground services and the launcher shortcuts. */
object NativeText {
  @Volatile var language = "en"
    private set
  private val listeners = mutableListOf<() -> Unit>()
  fun get(key: String): String = (if (language == "pt-BR") NativeCatalogue.pt else NativeCatalogue.en).getValue(key)
  /**
   * [name] as it is drawn: the names the Library stores for a missing artist or album tag, in
   * Wave's language; any other as tagged (Core's `displayTag`). Stored names never change.
   */
  fun shownName(name: String?): String? = STORED_FOR_MISSING[name]?.let { get(it) } ?: name

  /** Whether [name] is one the Library stores for a missing tag. */
  fun isMissingTag(name: String?): Boolean = name in STORED_FOR_MISSING

  private val STORED_FOR_MISSING = mapOf("Unknown Album" to "unknownAlbum", "Unknown Artist" to "unknownArtist")

  fun publish(next: String) {
    if (next == language) return
    language = next
    listeners.toList().forEach { it() }
  }
  fun listen(listener: () -> Unit): () -> Unit {
    listeners += listener
    return { listeners -= listener }
  }
}
