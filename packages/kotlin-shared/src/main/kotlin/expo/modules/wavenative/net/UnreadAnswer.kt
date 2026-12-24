package expo.modules.wavenative.net

import java.net.HttpURLConnection

/**
 * Closes the body of an answer nobody will read, such as a 404's. On Android `disconnect` alone
 * leaves the connection waiting for that body: its pool keeps each one, with about 64 KB of
 * buffers, and opens another for the next request (#2753). Closed, the connection is used again.
 */
fun HttpURLConnection.closeUnread() {
  // The status is what the caller reports: a body that can't be closed must not hide it.
  runCatching { (if (responseCode >= 400) errorStream else inputStream)?.close() }
}
