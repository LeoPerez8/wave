package expo.modules.wavenative.yt

import com.metrolist.innertubex.InnerTubeHttpException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/**
 * Why a YT Music request got no songs, as JS sees it (a rejection code): no
 * network, YouTube failed or answered with something unreadable, an artist
 * page wasn't found, YT Music is off in Settings, or a request that needs the account's session (the
 * account's library) found none, or one YouTube no longer accepts. JS shows
 * the first two as a quiet line.
 */
enum class YtFailure(val code: String) {
  OFFLINE("ERR_YT_OFFLINE"),
  FAILED("ERR_YT_FAILED"),
  NOT_FOUND("ERR_YT_NOT_FOUND"),
  DISABLED("ERR_YT_DISABLED"),
  SIGNED_OUT("ERR_YT_SIGNED_OUT");

  companion object {
    /** What [error] means for the owner, given whether the phone was online ([expo.modules.wavenative.net.Connectivity.online]). */
    fun of(error: Throwable, online: Boolean, statusOf: (Throwable) -> Int? = ::innerTubeStatus): YtFailure {
      val causes = generateSequence(error) { it.cause }.toList()
      if (!online || causes.any(::isUnreachable)) return OFFLINE
      return if (causes.firstNotNullOfOrNull(statusOf) == 404) NOT_FOUND else FAILED
    }

    private fun isUnreachable(error: Throwable): Boolean =
      error is UnknownHostException ||
        error is ConnectException ||
        error is NoRouteToHostException ||
        error is SocketTimeoutException

    /**
     * The app log's line for [what] (`Songs search "…"`) that failed as [error]: the failure as JS
     * names it (offline, not found, YT Music off or failed), then what native code saw, the HTTP status
     * YouTube answered or the exception's class and message. (Redacted as every line is.)
     * [statusOf] reads the HTTP status off a cause; JVM tests pass their own, since innertubex
     * is built for a newer Java than the unit tests run on.
     */
    fun failedLine(what: String, error: YtException, statusOf: (Throwable) -> Int? = ::innerTubeStatus): String =
      "$what failed (${error.failure.logName}): ${seen(error, statusOf)}"

    private fun innerTubeStatus(cause: Throwable): Int? = (cause as? InnerTubeHttpException)?.status?.value

    private fun seen(error: YtException, statusOf: (Throwable) -> Int?): String {
      val causes = generateSequence(error.cause) { it.cause }.toList()
      causes.firstNotNullOfOrNull(statusOf)?.let { return "HTTP $it" }
      val root = causes.lastOrNull() ?: return when (error.failure) {
        YtFailure.OFFLINE -> "no network"
        YtFailure.DISABLED -> "YT Music is off"
        YtFailure.FAILED -> "no cause given"
        YtFailure.NOT_FOUND -> "not found"
        YtFailure.SIGNED_OUT -> "not signed in"
      }
      return listOfNotNull(root.javaClass.simpleName, root.message).joinToString(": ")
    }
  }
}

/** A failure as the app log names it, as JS's line for the same search does (Core's `searchFailedLine`). */
private val YtFailure.logName: String
  get() = when (this) {
    YtFailure.OFFLINE -> "offline"
    YtFailure.FAILED -> "failed"
    YtFailure.NOT_FOUND -> "not found"
    YtFailure.DISABLED -> "YT Music off"
    YtFailure.SIGNED_OUT -> "signed out"
  }

/** A YT Music request that failed, carrying the code JS reads. */
class YtException(val failure: YtFailure, cause: Throwable? = null) :
  Exception("YT Music request failed: ${failure.name.lowercase()}", cause) {
  /** For a stream lookup, what each player client answered ([YtStreamResolver.refused]). */
  @Volatile var answers: List<YtPlayerAttempt> = emptyList()
}
