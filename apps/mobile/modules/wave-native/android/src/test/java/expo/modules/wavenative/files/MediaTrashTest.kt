package expo.modules.wavenative.files

import android.content.ContentResolver
import android.content.Context
import android.database.MatrixCursor
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class MediaTrashTest {
  @Test
  fun indexedSongUsesAnAudioItemOnItsOwnVolumeForTrashConfirmation() {
    val path = "/storage/abcd-1234/Music/Copy.m4a"
    val context = Mockito.mock(Context::class.java)
    val resolver = Mockito.mock(ContentResolver::class.java)
    Mockito.`when`(context.contentResolver).thenReturn(resolver)
    val cursor = MatrixCursor(arrayOf("_id", "_data")).apply { addRow(arrayOf<Any>(42L, path)) }
    Mockito.`when`(resolver.query(Mockito.any(), Mockito.any(), Mockito.any(), Mockito.any(), Mockito.isNull()))
      .thenReturn(cursor)
    val found = mutableMapOf<String, Uri>()
    MediaTrash.query(context, listOf(path), found, setOf("abcd-1234"))
    assertEquals("content://media/abcd-1234/audio/media/42", found[path].toString())
  }
}
