package expo.modules.wavenative.playlists

/** Bounded, versioned presentation data for the native Playlists reference surface. */
data class PlaylistReferenceSnapshot(
  val revision: Long,
  val accountId: String,
  val rows: List<PlaylistReferenceRow>,
)

data class PlaylistReferenceRow(
  val id: Long,
  val title: String,
  val actions: Set<String>,
)

data class PlaylistReferenceIntent(
  val id: String,
  val revision: Long,
  val accountId: String,
  val playlistId: Long,
  val action: String,
)

/**
 * Native-side acceptance boundary. It never decides which actions exist: it only accepts the
 * latest capabilities published by Core/mobile and emits each accepted intent id once.
 */
class PlaylistReferenceHost(private val maxRows: Int = 200, private val maxIntentIds: Int = 512) {
  private var current: PlaylistReferenceSnapshot? = null
  private val invalidated = mutableSetOf<Pair<Long, String>>()
  private val acceptedIds = LinkedHashSet<String>()
  private var nextIntentId = 1L

  @Synchronized fun publish(next: PlaylistReferenceSnapshot): Boolean {
    if (next.revision < 0 || next.accountId.isBlank() || next.rows.size > maxRows) return false
    if (next.rows.map { it.id }.toSet().size != next.rows.size) return false
    if (next.rows.any { it.id < 0 || it.title.isBlank() || it.actions.any(String::isBlank) }) return false
    val previous = current
    // Revisions belong to the publishing runtime and continue across account switches.
    if (previous != null && next.revision <= previous.revision) return false
    if (previous?.accountId != next.accountId) acceptedIds.clear()
    // The publisher may recycle mutable row and action collections for the next revision.
    current = next.copy(rows = next.rows.map { it.copy(actions = it.actions.toSet()) })
    invalidated.clear()
    return true
  }

  @Synchronized fun snapshot(): PlaylistReferenceSnapshot? = current

  @Synchronized fun invalidate(playlistId: Long, action: String): Boolean {
    val row = current?.rows?.firstOrNull { it.id == playlistId } ?: return false
    if (action !in row.actions) return false
    invalidated += playlistId to action
    return true
  }

  @Synchronized fun intent(
    expectedRevision: Long,
    playlistId: Long,
    action: String,
    commandToken: String,
  ): PlaylistReferenceIntent? {
    if (commandToken.isBlank() || commandToken in acceptedIds) return null
    val state = current ?: return null
    if (state.revision != expectedRevision) return null
    val row = state.rows.firstOrNull { it.id == playlistId } ?: return null
    if (action !in row.actions || (playlistId to action) in invalidated) return null
    val intentId = "playlist-${state.revision}-${nextIntentId++}"
    acceptedIds += commandToken
    while (acceptedIds.size > maxIntentIds) acceptedIds.remove(acceptedIds.first())
    return PlaylistReferenceIntent(intentId, state.revision, state.accountId, playlistId, action)
  }
}

/** The timestamp stays the configured expiry even if the UI thread wakes late. */
class PlaylistHold {
  private var revision: Long? = null
  private var expiry = 0L

  fun start(version: Long, down: Long, delay: Long) {
    revision = version
    expiry = down + delay
  }

  fun cancel() { revision = null }

  fun expire(version: Long, now: Long): Long? {
    if (revision != version || now < expiry) return null
    cancel()
    return expiry
  }

  fun release(version: Long): Boolean {
    val tap = revision == version
    cancel()
    return tap
  }
}
