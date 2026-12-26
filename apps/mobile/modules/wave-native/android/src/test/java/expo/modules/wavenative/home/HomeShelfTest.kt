package expo.modules.wavenative.home

import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.GridLayout
import androidx.activity.ComponentActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.drawee.controller.AbstractDraweeController
import expo.modules.wavenative.menu.NativeMenuCommand
import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuRow
import expo.modules.wavenative.menu.NativeMenus
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE, qualifiers = "w360dp-h640dp")
class HomeShelfTest {
  private lateinit var activity: ComponentActivity
  private lateinit var shelf: HomeShelf
  private val host = HomeViewportHost()
  private val actions = mutableListOf<Triple<String, String, NativeMenuCommand?>>()
  private val windows = mutableListOf<Int>()
  private val menusOpened = mutableListOf<String>()
  private val timings = mutableListOf<Map<String, Any>>()

  @Before fun open() {
    activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    // Covers are Fresco views; no image loads here, so its native code stays off.
    if (!Fresco.hasBeenInitialized()) Fresco.initialize(activity, null, null, false)
    shelf = HomeShelf(activity, object : HomeShelf.Listener {
      override fun action(cardId: String, action: String, revision: Long, command: NativeMenuCommand?) {
        actions += Triple(cardId, action, command)
      }

      override fun window(first: Int) {
        windows += first
      }

      override fun menuOpened(cardId: String) {
        menusOpened += cardId
      }

      override fun timing(event: Map<String, Any>) {
        timings += event
      }
    })
    val screen = FrameLayout(activity)
    screen.addView(shelf, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 600))
    activity.setContentView(screen)
    settle()
  }

  private fun settle(ms: Long = 40) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

  private fun publish(snapshot: HomeViewportSnapshot) {
    shelf.publish(snapshot, host.publish(snapshot)!!)
    settle()
  }

  private fun menuHost() = NativeMenus.host(activity)

  private fun carousel() = shelf.getChildAt(0) as RecyclerView

  /** The ticket bound at adapter [position], if it is laid out. */
  private fun ticketAt(position: Int) = carousel().findViewHolderForAdapterPosition(position)?.itemView as TicketCardView?

  private fun touch(view: View, action: Int, downTime: Long, at: Long = downTime) =
    view.dispatchTouchEvent(MotionEvent.obtain(downTime, at, action, view.width / 2f, view.height / 2f, 0))

  private fun hold(view: View) {
    touch(view, MotionEvent.ACTION_DOWN, SystemClock.uptimeMillis())
    settle(DELAY + 20)
  }

  @Test fun ticketsRebindIntoTheViewsDrawablesAndDelegateTheyWereMadeWith() {
    publish(shows(1, ticket(1), ticket(2)))
    val first = ticketAt(0)!!
    val ground = first.background
    val delegate = first.accessibilityDelegate
    assertEquals("Artist 1", first.title.text.toString())
    assertEquals("City 1", first.city.text.toString())
    val repainted = colors.copy(foreground = 0xFF123456.toInt(), fill = 0xFF654321.toInt())
    publish(shows(2, ticket(1).copy(title = "Renamed"), ticket(2)).copy(colors = repainted))
    assertSame(first, ticketAt(0))
    assertSame(ground, first.background)
    assertSame(first.backdrop, first.background)
    assertSame(delegate, first.accessibilityDelegate)
    assertEquals("Renamed", first.title.text.toString())
    assertEquals(0xFF123456.toInt(), first.title.currentTextColor)
    assertEquals(0xFF654321.toInt(), first.backdrop.color?.defaultColor)
  }

  @Test fun publishingAndBindingLeaveNothingForThePreDrawPass() {
    val before = preDrawListeners()
    publish(shows(1, ticket(1), ticket(2), ticket(3)))
    publish(shows(2, ticket(1).copy(title = "Renamed"), ticket(2), ticket(3)))
    publish(songs(3, song(1), song(2)))
    assertEquals(before, preDrawListeners())
    // Applied on publish, before any frame is drawn.
    val page = shelf.getChildAt(0) as GridLayout
    shelf.publish(songs(4, song(1), song(2), song(3)), host.publish(songs(4, song(1), song(2), song(3)))!!)
    assertEquals(3, page.childCount)
  }

  @Test fun aHoldOpensTheCardsPublishedPlanInTheNativeMenuHostWithoutJavaScript() {
    publish(shows(1, ticket(1), ticket(2)))
    val card = ticketAt(0)!!
    hold(card)
    assertEquals(plan(1), menuHost().showing)
    assertEquals("JavaScript hears it, to read its song's details", listOf("show:1"), menusOpened)
    // Nothing crossed to JavaScript to present it.
    assertTrue(actions.isEmpty())
    touch(card, MotionEvent.ACTION_UP, SystemClock.uptimeMillis())
    settle()
    assertTrue(menuHost().isShowing)
    menuHost().rowFor("openTickets")!!.performClick()
    val (cardId, action, command) = actions.single()
    assertEquals("show:1", cardId)
    assertEquals("menu", action)
    assertEquals("openTickets", command?.action)
    assertEquals(plan(1).item, command?.item)
    assertEquals(1L, command?.revision)
    assertFalse(menuHost().isShowing)
  }

  @Test fun aTapPressesOnceAndAMovedFingerNeither() {
    publish(shows(1, ticket(1)))
    val card = ticketAt(0)!!
    val down = SystemClock.uptimeMillis()
    touch(card, MotionEvent.ACTION_DOWN, down)
    touch(card, MotionEvent.ACTION_UP, down, down + 30)
    settle(DELAY + 20)
    assertEquals(listOf(Triple("show:1", "press", null as NativeMenuCommand?)), actions)
    assertFalse(menuHost().isShowing)
    val again = SystemClock.uptimeMillis()
    touch(card, MotionEvent.ACTION_DOWN, again)
    card.dispatchTouchEvent(MotionEvent.obtain(again, again + 10, MotionEvent.ACTION_MOVE, card.width / 2f + 200f, card.height / 2f, 0))
    settle(DELAY + 20)
    touch(card, MotionEvent.ACTION_UP, again, again + 200)
    assertEquals(1, actions.size)
    assertFalse(menuHost().isShowing)
  }

  @Test fun anOpenMenuFollowsItsCardsNewerPlanAndClosesWhenTheCardLeaves() {
    publish(shows(1, ticket(1), ticket(2)))
    hold(ticketAt(0)!!)
    val newer = NativeMenuPlan("show:1", 2, "Artist 1", plan(1).rows + NativeMenuRow("share", "Share", false))
    publish(shows(2, ticket(1).copy(menu = newer), ticket(2)))
    assertEquals(newer, menuHost().showing)
    publish(shows(3, ticket(2)))
    assertFalse(menuHost().isShowing)
  }

  @Test fun aSelectingSongHasNoHoldAndSpeaksAsACheckbox() {
    publish(songs(1, song(1).copy(selecting = true, selected = true)))
    val card = (shelf.getChildAt(0) as GridLayout).getChildAt(0) as SongCardView
    assertFalse(card.isLongClickable)
    hold(card)
    assertFalse(menuHost().isShowing)
    val node = card.createAccessibilityNodeInfo()
    assertTrue(node.isCheckable)
    assertTrue(node.isChecked)
    assertEquals(CheckBox::class.java.name, node.className)
    touch(card, MotionEvent.ACTION_UP, SystemClock.uptimeMillis())
    assertEquals("press", actions.last().second)
    assertSame(card.backdrop, card.foreground)
  }

  @Test fun unchangedTicketsAreNotRebound() {
    publish(shows(1, ticket(1), ticket(2)))
    val second = ticketAt(1)!!
    val bound = second.card
    publish(shows(2, ticket(1).copy(artwork = "file:///photo-1.jpg"), ticket(2)))
    assertSame(bound, second.card)
    assertEquals("file:///photo-1.jpg", ticketAt(0)!!.card?.artwork)
    assertEquals(View.VISIBLE, ticketAt(0)!!.visibility)
  }

  @Test fun aMovedWindowRebindsTicketsInPlaceWithoutBlankingOnesInSight() {
    val all = (0 until 40).map { ticket(it) }
    publish(shows(1, *all.subList(0, 12).toTypedArray()).withWindow(0, 40))
    (carousel().layoutManager as LinearLayoutManager).scrollToPositionWithOffset(9, 0)
    settle()
    val inSight = (0 until carousel().childCount).map { carousel().getChildAt(it) as TicketCardView }
    assertTrue(inSight.isNotEmpty())
    assertTrue(windows.isNotEmpty())
    publish(shows(2, *all.subList(5, 17).toTypedArray()).withWindow(5, 40))
    for (index in 0 until carousel().childCount) {
      val view = carousel().getChildAt(index) as TicketCardView
      val position = carousel().getChildAdapterPosition(view)
      assertEquals(View.VISIBLE, view.visibility)
      assertEquals("show:$position", view.card?.id)
    }
  }

  @Test fun aCoverEditedAtTheSameUriDropsItsCachedImageAtOnce() {
    val evicted = mutableListOf<String>()
    val evict = HomeCardView.evict
    HomeCardView.evict = { evicted += it.toString() }
    try {
      val photo = "file:///data/files/artwork/artists/a_thumb.jpg"
      publish(shows(1, ticket(1).copy(artwork = photo, artworkRevision = "100")))
      val cover = ticketAt(0)!!.cover
      // Fresco re-initialises the old controller in place, giving it a new id per load.
      val shown = (cover.controller as AbstractDraweeController<*, *>).id
      assertTrue(evicted.isEmpty())
      // Same image, rebound for another reason: nothing is resubmitted or dropped.
      publish(shows(2, ticket(1).copy(artwork = photo, artworkRevision = "100", title = "Renamed")))
      assertEquals(shown, (cover.controller as AbstractDraweeController<*, *>).id)
      // Fetched again at the same path: the cached image goes and the cover loads anew.
      publish(shows(3, ticket(1).copy(artwork = photo, artworkRevision = "200", title = "Renamed")))
      assertEquals(listOf(photo), evicted)
      assertNotEquals(shown, (cover.controller as AbstractDraweeController<*, *>).id)
    } finally {
      HomeCardView.evict = evict
    }
  }

  @Test fun aHoldReportsMenuTimingOnlyWhenTheShelfIsTimed() {
    publish(shows(1, ticket(1), ticket(2)))
    hold(ticketAt(0)!!)
    assertTrue(menuHost().isShowing)
    menuHost().cancel()
    assertTrue(timings.isEmpty())
    shelf.timed = true
    hold(ticketAt(0)!!)
    menuHost().cancel()
    assertEquals(listOf("open", "focus", "dismiss"), timings.mapNotNull { it["phase"] })
    assertTrue(timings.any { "readyMs" in it })
  }

  private fun preDrawListeners(): Int {
    val field = runCatching { ViewTreeObserver::class.java.getDeclaredField("mOnPreDrawListeners") }.getOrNull()
    assumeTrue(field != null)
    field!!.isAccessible = true
    val listeners = field.get(shelf.viewTreeObserver) ?: return 0
    return listeners.javaClass.getDeclaredMethod("size").apply { isAccessible = true }.invoke(listeners) as Int
  }

  private val colors = HomeViewportColors(0xFF000000.toInt(), 0xFF222222.toInt(), -1, 0xFFAAAAAA.toInt(), 0xFFFF9900.toInt())

  private fun plan(id: Int) = NativeMenuPlan("show:$id", 1, "Artist $id",
    listOf(NativeMenuRow("goToArtist", "Go to Artist", false), NativeMenuRow("openTickets", "Open Tickets", false)))

  private fun ticket(id: Int) = HomeViewportCard("show:$id", "show", "Artist $id", "", null, "Artist $id, City $id",
    "Opens tickets", plan(id), "More actions",
    ticket = HomeViewportTicket("14", "Dec", "Mon", "20:00", "City $id", "Venue $id", 272, 80))

  private fun song(id: Int) = HomeViewportCard("track:$id", "song", "Song $id", "Artist", null, "Start a Magic Queue from Song $id",
    "Start a Magic Queue from Song $id", NativeMenuPlan("track:$id", 1, "Song $id", listOf(NativeMenuRow("playNext", "Play Next", false))),
    "More actions", width = 100)

  private fun shows(revision: Long, vararg cards: HomeViewportCard) =
    HomeViewportSnapshot(revision, colors, HomeViewportSection("upcoming-shows", "show", cards.toList()), DELAY)

  private fun HomeViewportSnapshot.withWindow(start: Int, total: Int) = copy(section = section.copy(start = start, total = total))

  private fun songs(revision: Long, vararg cards: HomeViewportCard) =
    HomeViewportSnapshot(revision, colors, HomeViewportSection("magic-queue", "song", cards.toList()), DELAY)

  private companion object {
    const val DELAY = 100L
  }
}
