package expo.modules.wavenative.playlists

import android.animation.ValueAnimator
import android.content.Context
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.ImageView
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.recyclerview.widget.RecyclerView
import expo.modules.wavenative.menu.NativeMenuRow
import expo.modules.wavenative.menu.NativeMenus
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowChoreographer

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE, qualifiers = "w360dp-h640dp")
class PlaylistViewportHostTest {
  private val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
  private val activity = controller.get()
  private val coverBinds = mutableListOf<Pair<String?, Int>>()
  private val commands = mutableListOf<Map<String, Any>>()
  private val needed = mutableListOf<IntRange>()
  private val menusOpened = mutableListOf<Long>()
  private val anchors = mutableListOf<PlaylistAnchor>()
  private val scrollStates = mutableListOf<String>()
  private val covers = object : PlaylistCovers {
    override fun create(context: Context) = View(context)
    override fun bind(view: View, uri: String?, size: Int) { coverBinds += uri to size }
  }
  private val events = object : PlaylistViewportEvents {
    override fun command(event: Map<String, Any>) { commands += event }
    override fun timing(event: Map<String, Any>) = Unit
    override fun anchor(anchor: PlaylistAnchor) { anchors += anchor }
    override fun offset(pixels: Int) = Unit
    override fun scrollState(state: String) { scrollStates += state }
    override fun needMenus(first: Int, last: Int) { needed += first..last }
    override fun menuOpened(id: Long) { menusOpened += id }
  }
  private val host = PlaylistViewportHost(activity, covers, events)
  private val model = PlaylistViewportModel()
  private val binds = mutableListOf<Pair<Long, Int>>()
  private var revision = 0L
  private val menu = listOf(NativeMenuRow("play", "Play", false), NativeMenuRow("select", "Select", false))
  private val removeSwipe = PlaylistSwipeAction("removeFromPlaylist", "Remove", "Remove from Playlist")
  private val mode = PlaylistViewportMode(scope = "1.1", menuPrefix = "song", reorderable = true,
    moveUp = "Move Up", moveDown = "Move Down", delay = 300)
  private var datasetChanges = 0

  init {
    activity.setContentView(FrameLayout(activity).apply {
      addView(host, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    })
    controller.windowFocusChanged(true)
    host.binds = { id, bits -> binds += id to bits }
    host.list.adapter!!.registerAdapterDataObserver(object : RecyclerView.AdapterDataObserver() {
      override fun onChanged() { datasetChanges++ }
    })
    settle()
  }

  private fun settle() = repeat(4) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10)) }

  // Let the test drive each frame. Robolectric otherwise drains vsync to the last frame.
  private fun stepMotion() {
    ShadowChoreographer.setPaused(true)
    ShadowChoreographer.setFrameDelay(Duration.ofMillis(10))
  }

  private fun row(id: Long) = PlaylistViewportRow(id, "Song $id", "Artist", covers = listOf("/covers/$id.jpg"),
    left = removeSwipe, menu = menu, menuRevision = 1)

  private fun publish(update: PlaylistViewportUpdate) {
    host.apply(model.apply(update)!!)
    settle()
  }

  private fun update(order: LongArray? = null, upserts: List<PlaylistViewportRow> = emptyList(),
    mode: PlaylistViewportMode? = null, checked: PlaylistChecks? = null) =
    PlaylistViewportUpdate(++revision, order, upserts, mode, checked)

  private fun rows(count: Int) = publish(update(LongArray(count) { it.toLong() }, List(count) { row(it.toLong()) }, mode))

  private fun head(height: Int) = View(activity).apply { layout(0, 0, 1080, height) }

  private fun shownRows(): List<Pair<Int, View>> = (0 until host.list.childCount).map { host.list.getChildAt(it) }
    .map { host.list.getChildAdapterPosition(it) to it }
    .filter { (position, _) -> host.list.adapter!!.getItemViewType(position) == PlaylistViewportHost.ROW }

  private fun rowView(id: Long): View = shownRows().first { (position, _) ->
    host.state.rows[position - (if (host.slot(0) != null) 1 else 0)].id == id
  }.second

  private fun touch(view: View, action: Int, x: Float, y: Float = 20f, down: Long = SystemClock.uptimeMillis()) {
    val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0)
    view.dispatchTouchEvent(event)
    event.recycle()
  }

  @Test fun theHeadRowsAndFootAreViewTypesOfOneVerticalList() {
    val header = head(100)
    val footer = head(60)
    host.setSlot(0, header)
    host.setSlot(1, footer)
    rows(3)
    val adapter = host.list.adapter!!
    assertEquals(5, adapter.itemCount)
    assertEquals(listOf(PlaylistViewportHost.HEAD, PlaylistViewportHost.ROW, PlaylistViewportHost.ROW,
      PlaylistViewportHost.ROW, PlaylistViewportHost.FOOT), (0 until 5).map(adapter::getItemViewType))
    // React's head sits in the list's first cell, as tall as React laid it out.
    val cell = header.parent as View
    assertSame(host.list, cell.parent)
    assertEquals(100, cell.height)
    assertSame(host.list, (footer.parent as View).parent)
    // Nothing else scrolls vertically: the list is the host's one scrolling view.
    fun scrollers(view: View): Int = (if (view is RecyclerView || view is android.widget.ScrollView) 1 else 0) +
      ((view as? ViewGroup)?.let { group -> (0 until group.childCount).sumOf { scrollers(group.getChildAt(it)) } } ?: 0)
    assertEquals(1, scrollers(host))
  }

  /** What react-native-screens' `Screen.startRemovalTransition` does to a leaving screen's views. */
  private fun startScreenRemoval(parent: ViewGroup) {
    for (i in 0 until parent.childCount) {
      val child = parent.getChildAt(i)
      parent.startViewTransition(child)
      if (child is ViewGroup) startScreenRemoval(child)
    }
  }

  /** And `Screen.endRemovalTransition`, when the exit animation ends or the removal is cancelled. */
  private fun endScreenRemoval(parent: ViewGroup) {
    for (i in 0 until parent.childCount) {
      val child = parent.getChildAt(i)
      parent.endViewTransition(child)
      if (child is ViewGroup) endScreenRemoval(child)
    }
  }

  @Test fun aLeavingScreenKeepsItsRowsAndReactRemovingTheHeadRecyclesNoAttachedRow() {
    host.setSlot(0, head(300))
    host.setSlot(1, head(60))
    rows(40)
    val shown = (0 until host.list.childCount).map(host.list::getChildAt)
    val screen = host.parent as ViewGroup
    startScreenRemoval(screen)
    // React unmounts the leaving screen: its head and foot go while the exit animation runs.
    host.setSlot(0, null)
    host.setSlot(1, null)
    host.list.requestLayout()
    settle()
    // The leaving screen shows what it had, and no row was detached under the transition.
    assertEquals(shown, (0 until host.list.childCount).map(host.list::getChildAt))
    // A cancelled removal (or a list kept past it) lays out again, with every row recyclable.
    endScreenRemoval(screen)
    settle()
    assertEquals(PlaylistViewportHost.ROW, host.list.getChildViewHolder(host.list.getChildAt(0)).itemViewType)
    host.list.scrollToPosition(39)
    settle()
    assertEquals("Song 39", (rowView(39) as ViewGroup).findTitle())
  }

  @Test fun resolvingARecordingKeepsItsHolderAndItsNeighboursAndReversesInPlace() {
    rows(20)
    val missing = row(2).copy(dimmed = true, checkable = false)
    publish(update(upserts = listOf(missing)))
    val entry = rowView(2) as ViewGroup
    val body = entry.getChildAt(1)
    val neighbour = rowView(3)
    val top = neighbour.top
    assertEquals(0.45f, body.alpha, 0.01f)
    binds.clear()
    publish(update(upserts = listOf(row(2))))
    assertSame(entry, rowView(2))
    assertSame(neighbour, rowView(3))
    assertEquals(top, neighbour.top)
    assertEquals(listOf(2L), binds.map { it.first })
    publish(update(upserts = listOf(missing)))
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
    assertEquals(0.45f, body.alpha, 0.01f)
  }

  @Test fun aDownloadTickBindsOnlyTheRowsProgress() {
    rows(20)
    binds.clear()
    val coversBefore = coverBinds.size
    publish(update(upserts = listOf(row(2).copy(progress = 40))))
    assertEquals(listOf(2L to PlaylistRowChange.PROGRESS), binds)
    assertEquals(coversBefore, coverBinds.size)
    assertEquals(0, datasetChanges)
    val progress = (rowView(2) as ViewGroup).let { group -> (0 until group.childCount).map(group::getChildAt) }
      .filterIsInstance<ProgressBar>().single()
    assertEquals(View.VISIBLE, progress.visibility)
    assertEquals(40, progress.progress)
  }

  @Test fun aPlayingSongOrStarBindsItsMarksAndARenameKeepsTheCover() {
    rows(20)
    binds.clear()
    val coversBefore = coverBinds.size
    publish(update(upserts = listOf(row(3).copy(playing = true), row(4).copy(starred = true))))
    assertEquals(setOf(3L to (PlaylistRowChange.PLAYING or PlaylistRowChange.MARKS), 4L to PlaylistRowChange.MARKS), binds.toSet())
    publish(update(upserts = listOf(row(5).copy(title = "Renamed"))))
    assertEquals(coversBefore, coverBinds.size)
    publish(update(upserts = listOf(row(5).copy(title = "Renamed", covers = listOf("/covers/new.jpg")))))
    assertEquals(coversBefore + 1, coverBinds.size)
  }

  @Test fun aFastFlingThroughTenThousandRowsNeverShowsABlankRow() {
    rows(10_000)
    for (target in listOf(2_500, 7_000, 9_990, 120)) {
      host.list.scrollToPosition(target)
      settle()
      val shown = shownRows()
      assertTrue(shown.isNotEmpty())
      for ((position, view) in shown) {
        assertEquals(View.VISIBLE, view.visibility)
        val title = (view as ViewGroup).findTitle()
        assertEquals("Song ${host.state.rows[position].id}", title)
      }
    }
    host.list.fling(0, 40_000)
    repeat(30) {
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16))
      for ((position, view) in shownRows()) {
        assertEquals(View.VISIBLE, view.visibility)
        assertEquals("Song ${host.state.rows[position].id}", (view as ViewGroup).findTitle())
      }
    }
  }

  private fun ViewGroup.findTitle(): String? {
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child is TextView && child.textSize >= 16f * resources.displayMetrics.scaledDensity - 0.5f) return child.text.toString()
      if (child is ViewGroup) child.findTitle()?.let { return it }
    }
    return null
  }

  @Test fun selectionCrossfadesTheGripWithoutMovingTheDurationOrChangingTheTapTarget() {
    stepMotion()
    rows(20)
    val entry = rowView(2) as ViewGroup
    val controls = (0 until entry.childCount).map(entry::getChildAt)
    val check = controls.filterIsInstance<CheckBox>().single()
    val grip = controls.filterIsInstance<ImageView>().single()
    val body = entry.getChildAt(1)
    val end = body.paddingEnd
    val anchor = host.anchorNow()
    publish(update(checked = PlaylistChecks(setOf(2L))))
    assertTrue(check.isChecked && entry.isSelected)
    assertTrue(check.alpha > 0f && check.alpha < 1f)
    assertTrue(grip.alpha > 0f && grip.alpha < 1f)
    assertEquals(end, body.paddingEnd)
    publish(update(checked = PlaylistChecks(null)))
    assertFalse(entry.isSelected)
    assertTrue(check.alpha < 1f)
    repeat(10) { settle() }
    assertEquals(View.GONE, check.visibility)
    assertEquals(1f, grip.alpha, 0f)
    assertSame(entry, rowView(2))
    assertEquals(anchor, host.anchorNow())
  }

  @Test fun aReadOnlySongsTitleGivesAndRecoversCheckSpaceWithoutMovingTheDuration() =
    checkTitleSpace(mode.copy(reorderable = false))

  @Test fun aFilteredSongsTitleGivesAndRecoversCheckSpaceWithoutMovingTheDuration() =
    checkTitleSpace(mode.copy(finding = true, query = "long"))

  private fun checkTitleSpace(songMode: PlaylistViewportMode) {
    stepMotion()
    val song = row(1).copy(title = "Long title ".repeat(20), trailing = "3:42")
    publish(update(longArrayOf(1), listOf(song), songMode))
    val entry = rowView(1) as ViewGroup
    val body = entry.getChildAt(1) as ViewGroup
    val title = (body.getChildAt(1) as ViewGroup).getChildAt(0)
    val duration = body.getChildAt(2) as TextView
    val check = (0 until entry.childCount).map(entry::getChildAt).filterIsInstance<CheckBox>().single()
    val originalWidth = title.width
    val originalLeft = duration.left
    fun assertAnchored() {
      assertEquals("3:42", duration.text.toString())
      assertEquals(originalLeft, duration.left)
      if (check.visibility == View.VISIBLE) {
        assertTrue(check.right <= duration.left)
        assertTrue(check.left >= (title.parent as View).left + title.right)
      }
    }
    publish(update(checked = PlaylistChecks(setOf(1L))))
    assertAnchored()
    val early = title.width
    assertTrue(early < originalWidth)
    publish(update(upserts = listOf(song.copy(progress = 10))))
    assertTrue(title.width < early)
    repeat(10) { settle() }
    assertAnchored()
    val narrow = title.width
    assertTrue(check.width > 0)
    publish(update(checked = PlaylistChecks(null)))
    assertAnchored()
    assertTrue(title.width > narrow && title.width < originalWidth)
    repeat(10) { settle() }
    assertAnchored()
    assertEquals(originalWidth, title.width)
  }

  @Test fun aCheckBindsOnlyTheRowItChecked() {
    rows(20)
    publish(update(checked = PlaylistChecks(setOf(1L))))
    binds.clear()
    publish(update(checked = PlaylistChecks(setOf(1L, 2L))))
    assertEquals(listOf(2L to PlaylistRowChange.CHECK), binds)
    assertEquals(0, datasetChanges)
  }

  @Test fun narrowingAgainKeepsEarlierDeparturesUntilTheyFinishOrReturn() {
    stepMotion()
    rows(3)
    val find = mode.copy(finding = true, query = "a")
    publish(update(order = longArrayOf(0, 1), mode = find))
    val first = host.getChildAt(1)
    val initialAlpha = first.alpha
    publish(update(order = longArrayOf(0), mode = find.copy(query = "ab")))
    assertEquals(3, host.childCount)
    assertSame(first, host.getChildAt(1))
    assertTrue(first.alpha > 0f && first.alpha < initialAlpha)
    publish(update(order = longArrayOf(0, 1), mode = find))
    assertEquals(2, host.childCount)
    assertSame(first, host.getChildAt(1))
    assertEquals(2, shownRows().size)
    assertTrue(rowView(1).alpha > 0f && rowView(1).alpha < 1f)
    repeat(10) { settle() }
    assertEquals(1, host.childCount)
    assertEquals(1f, rowView(1).alpha, 0f)
  }

  @Test fun filteringTheLastSongFadesOnlyItsImageAndReversesIntoOneLiveRow() {
    stepMotion()
    rows(1)
    assertEquals(1f, rowView(0).alpha, 0f)
    publish(update(order = longArrayOf(), mode = mode.copy(finding = true, query = "none")))
    assertTrue(shownRows().isEmpty())
    assertEquals(2, host.childCount)
    val image = host.getChildAt(1)
    assertFalse(image.isClickable || image.isFocusable || image.isImportantForAccessibility)
    settle()
    assertTrue(image.alpha > 0f && image.alpha < 1f)
    publish(update(order = longArrayOf(0), upserts = listOf(row(0)), mode = mode))
    assertEquals(1, host.childCount)
    assertEquals(1, shownRows().size)
    assertTrue(rowView(0).alpha > 0f && rowView(0).alpha < 1f)
    repeat(10) { settle() }
    assertEquals(1f, rowView(0).alpha, 0f)
    publish(update(order = longArrayOf(), mode = mode.copy(finding = true, query = "none")))
    repeat(10) { settle() }
    assertEquals(1, host.childCount)
    publish(update(order = longArrayOf(0), upserts = listOf(row(0)), mode = mode))
    assertTrue(rowView(0).alpha > 0f && rowView(0).alpha < 1f)
  }

  @Test fun filteringEvenAWholeReplacementMovesOnlyVisibleSurvivorsAndReversesFromTheirShownPositions() {
    stepMotion()
    rows(2000)
    val first = rowView(0)
    val song = rowView(3)
    val original = song.top
    publish(update(order = longArrayOf(0, 3, 1500), mode = mode.copy(finding = true, query = "match")))
    assertSame(song, rowView(3))
    assertTrue(song.top < original)
    assertTrue(song.translationY > 0f)
    assertEquals(0f, first.translationY, 0f)
    assertEquals(0f, rowView(1500).translationY, 0f)
    settle()
    val shown = song.y
    assertTrue(shown < original)
    publish(update(order = LongArray(2000) { it.toLong() }, mode = mode))
    assertSame(song, rowView(3))
    assertTrue(song.y >= shown && song.y < original)
    repeat(10) { settle() }
    assertEquals(original.toFloat(), song.y, 0f)
    publish(update(upserts = listOf(row(3).copy(progress = 50))))
    assertEquals(0f, song.translationY, 0f)
  }

  @Test fun removeAnimationsAppliesTheFilterAndSelectionImmediately() {
    rows(8)
    // Robolectric runs Android's framework, including its system animator scale setter.
    val scale = ValueAnimator::class.java.getDeclaredMethod("setDurationScale", Float::class.javaPrimitiveType)
    val original = ValueAnimator.getDurationScale()
    try {
      scale.invoke(null, 0f)
      publish(update(order = longArrayOf(2, 4), mode = mode.copy(finding = true, query = "match")))
      assertEquals(1, host.childCount)
      val song = rowView(2) as ViewGroup
      assertEquals(0f, song.translationY, 0f)
      publish(update(checked = PlaylistChecks(setOf(2L))))
      val check = (0 until song.childCount).map(song::getChildAt).filterIsInstance<CheckBox>().single()
      assertEquals(1f, check.alpha, 0f)
      assertTrue(check.isChecked)
      publish(update(checked = PlaylistChecks(null)))
      assertEquals(View.GONE, check.visibility)
    } finally {
      scale.invoke(null, original)
    }
  }

  @Test fun refiningFindMovesTheSameSongButAnOrdinaryRemovalDoesNot() {
    stepMotion()
    rows(8)
    publish(update(order = longArrayOf(0, 1, 2, 3), mode = mode.copy(finding = true, query = "a")))
    val song = rowView(3)
    assertEquals(0f, song.translationY, 0f)
    publish(update(order = longArrayOf(0, 3), mode = mode.copy(finding = true, query = "ab")))
    assertSame(song, rowView(3))
    assertTrue(song.translationY > 0f)
    repeat(10) { settle() }
    publish(update(order = longArrayOf(3)))
    assertEquals(0f, song.translationY, 0f)
  }

  @Test fun findStartsAtTheTopAndClearingItReturnsToTheRowShownBefore() {
    host.setSlot(0, head(300))
    rows(500)
    host.list.scrollToPosition(201)
    settle()
    val before = host.anchorNow()!!
    publish(update(order = longArrayOf(7, 70, 300), mode = mode.copy(finding = true, query = "7")))
    assertEquals(0, (host.list.layoutManager as androidx.recyclerview.widget.LinearLayoutManager).findFirstVisibleItemPosition())
    publish(update(order = LongArray(500) { it.toLong() }, mode = mode))
    assertEquals(before, host.anchorNow())
  }

  @Test fun aHoldOpensTheRowsPublishedPlanWithItsMovesInTheWindowsHost() {
    rows(5)
    val view = rowView(2)
    val down = SystemClock.uptimeMillis()
    touch(view, MotionEvent.ACTION_DOWN, 40f, down = down)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
    val menus = NativeMenus.host(activity)
    assertTrue(menus.isShowing)
    val plan = menus.showing!!
    assertEquals("song:2@1.1", plan.item)
    assertEquals(listOf("play", "select", "moveUp", "moveDown"), plan.rows.map { it.action })
    menus.rowFor("moveUp")!!.performClick()
    val command = commands.single()
    assertEquals("moveUp", command["action"])
    assertEquals(2.0, command["id"])
    assertEquals("song:2@1.1", command["item"])
    assertEquals(1.0, command["revision"])
  }

  @Test fun aSwipeSurvivesAnUpdateOfItsRowAndRunsTheArmedAction() {
    rows(5)
    val view = rowView(1)
    val down = SystemClock.uptimeMillis()
    touch(view, MotionEvent.ACTION_DOWN, 300f, down = down)
    touch(view, MotionEvent.ACTION_MOVE, 220f, down = down)
    touch(view, MotionEvent.ACTION_MOVE, 120f, down = down)
    publish(update(upserts = listOf(row(1).copy(progress = 10, starred = true))))
    assertSame(view, rowView(1))
    touch(view, MotionEvent.ACTION_MOVE, 100f, down = down)
    touch(view, MotionEvent.ACTION_UP, 100f, down = down)
    assertEquals("left:removeFromPlaylist", commands.single()["action"])
  }

  @Test fun aRowWithoutItsPlanAsksForItOnTouchAndItsHoldFallsBackToThePublisher() {
    publish(update(longArrayOf(1, 2), listOf(row(1).copy(menu = null), row(2).copy(menu = null)), mode))
    val view = rowView(2)
    touch(view, MotionEvent.ACTION_DOWN, 40f)
    assertEquals(listOf(1..1), needed)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
    assertFalse(NativeMenus.host(activity).isShowing)
    assertEquals("hold", commands.single()["action"])
  }

  @Test fun aMenuOpenFollowsItsRowsNewerPlanAndClosesWhenTheRowGoes() {
    rows(5)
    touch(rowView(3), MotionEvent.ACTION_DOWN, 40f)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
    val menus = NativeMenus.host(activity)
    publish(update(upserts = listOf(row(3).copy(menu = menu + NativeMenuRow("share", "Share", false), menuRevision = 2))))
    assertTrue(menus.isShowing)
    assertNotNull(menus.rowFor("share"))
    publish(update(order = longArrayOf(0, 1, 2, 4)))
    assertFalse(menus.isShowing)
  }

  private fun art(hash: Char) = "/files/artwork/" + hash.toString().repeat(40) + "_thumb.jpg"

  @Test fun theCoverKeyNamesTheArtworkRevisionSoAnEditRebindsItAndOtherChangesKeepIt() {
    publish(update(longArrayOf(1, 2), listOf(row(1).copy(covers = listOf(art('a'))), row(2).copy(covers = listOf(art('b')))), mode))
    val key = PlaylistCoverKey.of(listOf(art('a')), 40, "dev.wave")
    assertEquals(listOf("a".repeat(40)), key.revision)
    assertEquals("content://dev.wave.artwork/thumbnail/" + "a".repeat(40), key.uri)
    assertEquals(key, PlaylistCoverKey.of(listOf(art('a')), 40, "dev.wave"))
    // Same picture at another size, or another picture at the same path's place: another key.
    assertTrue(key != PlaylistCoverKey.of(listOf(art('a')), 80, "dev.wave"))
    assertTrue(key != PlaylistCoverKey.of(listOf(art('c')), 40, "dev.wave"))
    coverBinds.clear()
    // A rename, a star, a tick and a new menu keep the bound cover.
    publish(update(upserts = listOf(row(1).copy(covers = listOf(art('a')), title = "Renamed", starred = true, progress = 5,
      menuRevision = 3))))
    assertEquals(emptyList<Pair<String?, Int>>(), coverBinds)
    // Fix Song wrote new artwork: its file is named by the new content's hash.
    publish(update(upserts = listOf(row(1).copy(covers = listOf(art('c')), title = "Renamed", starred = true, progress = 5,
      menuRevision = 3))))
    assertEquals(1, coverBinds.size)
    assertTrue(coverBinds.single().first!!.endsWith("/thumbnail/" + "c".repeat(40)))
  }

  @Test fun findsMinimumHeightLetsAShortListScrollItsHeadAway() {
    host.setSlot(0, head(100))
    publish(update(longArrayOf(1, 2), listOf(row(1), row(2)), mode))
    host.scrollToOffset(100, false)
    settle()
    assertEquals(0, host.offsetNow())
    publish(update(mode = mode.copy(minHeight = host.height + 100)))
    host.scrollToOffset(100, false)
    settle()
    assertEquals(100, host.offsetNow())
    // Leaving Find, the list keeps no room of its own past its last row.
    host.scrollToOffset(0, false)
    publish(update(mode = mode))
    host.scrollToOffset(100, false)
    settle()
    assertEquals(0, host.offsetNow())
  }

  @Test fun aFingersScrollIsToldApartFromTheListsOwn() {
    rows(200)
    host.scrollToOffset(400, false)
    settle()
    assertEquals("a jump has no states", emptyList<String>(), scrollStates)
    host.scrollToOffset(800, true)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
    assertEquals(listOf("settling", "idle"), scrollStates)
    scrollStates.clear()
    val down = SystemClock.uptimeMillis()
    touch(host.list, MotionEvent.ACTION_DOWN, 100f, 500f, down)
    touch(host.list, MotionEvent.ACTION_MOVE, 100f, 300f, down)
    touch(host.list, MotionEvent.ACTION_MOVE, 100f, 200f, down)
    assertEquals(listOf("dragging"), scrollStates)
    touch(host.list, MotionEvent.ACTION_CANCEL, 100f, 200f, down)
    assertEquals(listOf("dragging", "idle"), scrollStates)
  }

  @Test fun farRowsHoldTheirWholePlan() {
    val planned = listOf(NativeMenuRow("playNext", "Play Next", false), NativeMenuRow("editSong", "Song Details", false),
      NativeMenuRow("share", "Share", false))
    publish(update(LongArray(2_000) { it.toLong() }, List(2_000) { row(it.toLong()).copy(menu = planned) }, mode))
    host.list.scrollToPosition(1_900)
    settle()
    touch(rowView(1_900), MotionEvent.ACTION_DOWN, 40f)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(400))
    val menus = NativeMenus.host(activity)
    assertTrue(menus.isShowing)
    assertEquals("JavaScript hears it, to read its song's details", listOf(1_900L), menusOpened)
    assertEquals(listOf("Play Next", "Song Details", "Share", "Move Up", "Move Down"),
      menus.showing!!.rows.map { it.label })
    assertTrue(commands.none { it["action"] == "hold" })
  }
}
