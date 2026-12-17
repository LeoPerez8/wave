package expo.modules.wavenative.menu

import android.app.Activity
import android.graphics.Insets
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ScrollView
import androidx.activity.ComponentActivity
import expo.modules.wavenative.NativeGestures
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE, qualifiers = "w360dp-h640dp")
class NativeMenuHostTest {
  private lateinit var activity: ComponentActivity
  private lateinit var screen: FrameLayout
  private lateinit var beneath: Button
  private lateinit var origin: Button
  private var beneathTaps = 0
  private val commands = mutableListOf<NativeMenuCommand>()
  private val dismissals = mutableListOf<Boolean>()

  @Before fun open() {
    activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    screen = FrameLayout(activity)
    beneath = Button(activity).apply { setOnClickListener { beneathTaps++ } }
    origin = Button(activity).apply { isFocusableInTouchMode = true }
    screen.addView(beneath, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    screen.addView(origin, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 120))
    activity.setContentView(screen)
    settle()
  }

  private fun settle() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(40))

  private fun plan(revision: Long = 1, size: Int = 4, item: String = "song:1", waiting: Set<Int> = emptySet()) =
    NativeMenuPlan(item, revision, "Song $item", List(size) { NativeMenuRow("action$it", "Action $it", it == size - 1, it !in waiting) })

  private fun request(plan: NativeMenuPlan, current: () -> NativeMenuPlan? = { plan }, gesture: Long = NativeGestures.next(),
    onTiming: ((NativeMenuTiming) -> Unit)? = null) =
    NativeMenuRequest(origin, plan, gesture = gesture, current = current, onAction = { commands += it },
      onTiming = onTiming, onDismiss = { dismissals += it })

  private fun host() = NativeMenus.host(activity)

  private fun content() = activity.findViewById<ViewGroup>(android.R.id.content)

  /** A tap at ([x], [y]) in the content view, dispatched to the window as a finger's. */
  private fun tapAt(x: Float, contentY: Float) {
    val top = IntArray(2).also(content()::getLocationInWindow)[1]
    val y = top + contentY
    val now = SystemClock.uptimeMillis()
    val root = activity.window.decorView
    root.dispatchTouchEvent(MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, x, y, 0))
    root.dispatchTouchEvent(MotionEvent.obtain(now, now + 10, MotionEvent.ACTION_UP, x, y, 0))
    settle()
  }

  @Test fun oneHostPerActivityIsReusedWithoutAnyDialogWindow() {
    val host = host()
    repeat(5) {
      assertTrue(host.show(request(plan())))
      settle()
      assertTrue(host.isShowing)
      host.cancel()
    }
    assertSame(host, NativeMenus.host(activity))
    assertSame(host, NativeMenus.hostOf(origin))
    assertEquals(2, content().childCount)
    assertNull(ShadowDialog.getLatestDialog())
    assertTrue(ShadowDialog.getShownDialogs().isEmpty())
  }

  @Test fun rowsComeFromABoundedPoolReusedAcrossPlans() {
    val host = host()
    host.show(request(plan(size = 5)))
    settle()
    val first = host.rowFor("action0")
    host.cancel()
    host.show(request(plan(revision = 2, size = 3)))
    settle()
    assertSame(first, host.rowFor("action0"))
    assertEquals(5, host.pooledRows)
    assertNull(host.rowFor("action4"))
    host.show(request(plan(revision = 3, size = NativeMenuPlan.MAX_ROWS)))
    assertEquals(NativeMenuPlan.MAX_ROWS, host.pooledRows)
    assertFalse(host.show(request(plan(revision = 4, size = NativeMenuPlan.MAX_ROWS + 1))))
    assertEquals(NativeMenuPlan.MAX_ROWS, host.pooledRows)
  }

  @Test fun anActionRunsTheRealActionDirectlyWithItsRevision() {
    val host = host()
    val gesture = NativeGestures.next()
    host.show(request(plan(), gesture = gesture))
    settle()
    assertTrue(host.rowFor("action1")!!.performClick())
    assertEquals(listOf(NativeMenuCommand("song:1", 1, "action1", gesture)), commands)
    assertFalse(host.isShowing)
    assertEquals(listOf(true), dismissals)
  }

  @Test fun aStaleRevisionIsRefusedAndTheNewerPlanDrawnInPlace() {
    val host = host()
    var current = plan(revision = 1)
    host.show(request(plan(revision = 1), current = { current }))
    settle()
    current = plan(revision = 2, size = 2)
    host.rowFor("action1")!!.performClick()
    assertTrue(commands.isEmpty())
    assertTrue(host.isShowing)
    assertEquals(2L, host.showing?.revision)
    settle()
    host.rowFor("action1")!!.performClick()
    assertEquals(2L, commands.single().revision)
    // The item gone: the tap is refused and the menu closes.
    host.show(request(plan(revision = 3), current = { null }))
    settle()
    host.rowFor("action0")!!.performClick()
    assertEquals(1, commands.size)
    assertFalse(host.isShowing)
    // An older plan never replaces the one showing.
    host.show(request(plan(revision = 5)))
    assertFalse(host.update(plan(revision = 4)))
    assertFalse(host.update(plan(revision = 6, item = "song:2")))
  }

  @Test fun duplicateTapsRunOnceAndAGestureNeverRunsTwice() {
    val host = host()
    val gesture = NativeGestures.next()
    host.show(request(plan(), gesture = gesture))
    settle()
    val row = host.rowFor("action0")!!
    row.performClick()
    row.performClick()
    host.rowFor("action2")?.performClick()
    assertEquals(1, commands.size)
    assertFalse(host.show(request(plan(), gesture = gesture)))
  }

  @Test fun rowsAreNotActionableBeforeTheSheetIsLaidOut() {
    val host = host()
    host.show(request(plan()))
    host.rowFor("action0")!!.performClick()
    assertTrue(commands.isEmpty())
  }

  @Test fun rapidHoldAndCancelBurstsLeaveOneCleanHost() {
    val host = host()
    val before = screen.importantForAccessibility
    repeat(60) { round ->
      assertTrue(host.show(request(plan(revision = round + 1L, size = 1 + round % 7))))
      if (round % 3 == 0) settle()
      when (round % 4) {
        0 -> host.cancel()
        1 -> host.dismiss(origin)
        2 -> activity.onBackPressedDispatcher.onBackPressed()
        else -> Unit // superseded by the next hold
      }
    }
    host.dismiss()
    settle()
    assertFalse(host.isShowing)
    assertEquals(2, content().childCount)
    assertEquals(View.GONE, host.view.visibility)
    assertEquals(7, host.pooledRows)
    assertEquals(before, screen.importantForAccessibility)
    assertFalse(activity.onBackPressedDispatcher.hasEnabledCallbacks())
    assertTrue(commands.isEmpty())
    assertTrue(dismissals.none { it })
  }

  @Test fun backDismissesTheMenuFirstAndRestoresFocusToTheOrigin() {
    var screenBack = 0
    activity.onBackPressedDispatcher.addCallback(object : androidx.activity.OnBackPressedCallback(true) {
      override fun handleOnBackPressed() { screenBack++ }
    })
    origin.requestFocus()
    val host = host()
    host.show(request(plan()))
    settle()
    assertTrue(host.rowFor("action0")!!.isFocused)
    activity.onBackPressedDispatcher.onBackPressed()
    assertFalse(host.isShowing)
    assertEquals(0, screenBack)
    assertTrue(origin.isFocused)
    assertEquals(listOf(false), dismissals)
    activity.onBackPressedDispatcher.onBackPressed()
    assertEquals(1, screenBack)
  }

  @Test fun talkBackReachesOnlyVisibleEnabledActionsAndNothingBeneath() {
    val host = host()
    val before = screen.importantForAccessibility
    host.show(request(plan(size = 4, waiting = setOf(0))))
    // Nothing is focusable before the sheet is laid out.
    assertFalse(host.rowFor("action1")!!.isFocusable)
    settle()
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS, screen.importantForAccessibility)
    assertEquals(ViewGroup.FOCUS_BLOCK_DESCENDANTS, screen.descendantFocusability)
    val waiting = host.rowFor("action0")!!
    assertFalse(waiting.isFocusable)
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO, waiting.importantForAccessibility)
    val first = host.rowFor("action1")!!
    assertTrue(first.isFocused)
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_YES, first.importantForAccessibility)
    assertEquals(Button::class.java.name, first.accessibilityClassName)
    waiting.performClick()
    assertTrue(commands.isEmpty())
    host.cancel()
    assertEquals(before, screen.importantForAccessibility)
    assertEquals(ViewGroup.FOCUS_BEFORE_DESCENDANTS, screen.descendantFocusability)
    // Rows of a closed menu are out of reach.
    assertFalse(first.isFocusable)
  }

  @Test fun touchesNeverReachTheAppBeneathAndTheVeilCancels() {
    val host = host()
    assertTrue(host.show(request(plan(size = 2))))
    settle()
    tapAt(20f, 20f)
    assertEquals(0, beneathTaps)
    assertFalse(host.isShowing)
    assertTrue(commands.isEmpty())
    tapAt(20f, 300f)
    assertEquals(1, beneathTaps)
    // A touch on the sheet's own empty space neither cancels nor reaches beneath.
    host.show(request(plan(size = 2)))
    settle()
    val sheet = (host.view as ViewGroup).getChildAt(0)
    tapAt(sheet.width - 2f, sheet.top + 2f)
    assertTrue(host.isShowing)
    assertEquals(1, beneathTaps)
  }

  @Test
  @Config(qualifiers = "w640dp-h240dp", fontScale = 2f)
  fun aShortWindowAtLargeFontScrollsAndInsetsKeepTheSheetOnScreen() {
    val host = host()
    host.show(request(plan(size = 12)))
    val density = activity.resources.displayMetrics.density
    val bars = WindowInsets.Builder()
      .setInsets(WindowInsets.Type.systemBars(), Insets.of(0, (24 * density).toInt(), 0, (48 * density).toInt()))
      .build()
    host.view.dispatchApplyWindowInsets(bars)
    settle()
    val overlay = host.view as ViewGroup
    val sheet = overlay.getChildAt(0) as ScrollView
    assertEquals((48 * density).toInt(), overlay.paddingBottom)
    assertTrue(sheet.height <= overlay.height - overlay.paddingTop - overlay.paddingBottom)
    assertTrue(sheet.getChildAt(0).height > sheet.height)
    val first = host.rowFor("action0")!!
    val last = host.rowFor("action11")!!
    assertTrue(first.isEnabled)
    assertFalse(last.isEnabled)
    assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO, last.importantForAccessibility)
    sheet.scrollTo(0, sheet.getChildAt(0).height)
    settle()
    assertTrue(last.isEnabled)
    assertNotNull(RuntimeEnvironment.getApplication())
  }

  @Test fun aFinishingActivityOrDetachedOriginOpensNothing() {
    val host = host()
    screen.removeView(origin)
    assertFalse(host.show(request(plan())))
    screen.addView(origin)
    (activity as Activity).finish()
    assertFalse(host.show(request(plan())))
  }

  @Test fun aSlowFirstLayoutNeverDismissesTheMenuWithOrWithoutTiming() {
    val host = host()
    for (timed in listOf(true, false)) {
      val timings = mutableListOf<NativeMenuTiming>()
      // A weak phone's cold first hold: the window lays nothing out for two seconds.
      content().visibility = View.GONE
      assertTrue(host.show(request(plan(), onTiming = if (timed) ({ timings += it }) else null)))
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
      assertTrue(host.isShowing)
      content().visibility = View.VISIBLE
      settle()
      assertTrue(host.isShowing)
      assertTrue(host.rowFor("action0")!!.isEnabled)
      host.rowFor("action0")!!.performClick()
      assertFalse(host.isShowing)
      if (timed) assertTrue(timings.any { it is NativeMenuTiming.Phase && it.name == "focus" })
    }
    assertEquals(2, commands.size)
  }

  @Test fun aSheetLaidOutWithNoRoomClosesInsteadOfLeavingAVeil() {
    val host = host()
    assertTrue(host.show(request(plan())))
    // Bars and keyboard leave the sheet no height at all.
    val bars = WindowInsets.Builder()
      .setInsets(WindowInsets.Type.systemBars(), Insets.of(0, content().height, 0, content().height))
      .build()
    host.view.dispatchApplyWindowInsets(bars)
    settle()
    assertFalse(host.isShowing)
    assertEquals(View.GONE, host.view.visibility)
    assertEquals(listOf(false), dismissals)
    assertFalse(activity.onBackPressedDispatcher.hasEnabledCallbacks())
    tapAt(20f, 300f)
    assertEquals(1, beneathTaps)
  }

  @Test fun aMenuWhoseOriginLeavesTheWindowCloses() {
    val host = host()
    assertTrue(host.show(request(plan())))
    screen.removeView(origin)
    assertFalse(host.isShowing)
    assertEquals(View.GONE, host.view.visibility)
    assertEquals(listOf(false), dismissals)
    // Settled too: an origin leaving an actionable menu closes it.
    screen.addView(origin)
    assertTrue(host.show(request(plan())))
    settle()
    screen.removeView(origin)
    assertFalse(host.isShowing)
    // A closed menu stops listening to its origin.
    screen.addView(origin)
    screen.removeView(origin)
    assertEquals(listOf(false, false), dismissals)
  }

  @Test fun followKeepsTheOriginsMenuOnItsItemsNewestPlan() {
    val host = host()
    val other = Button(activity)
    screen.addView(other)
    assertFalse(host.follow(origin, plan()))
    host.show(request(plan(revision = 1)))
    settle()
    // Another origin's binding never touches this menu.
    assertFalse(host.follow(other, null))
    assertTrue(host.isShowing)
    assertTrue(host.follow(origin, plan(revision = 2, size = 2)))
    assertEquals(2L, host.showing?.revision)
    assertTrue(host.follow(origin, plan(revision = 1)))
    assertEquals(2L, host.showing?.revision)
    assertFalse(host.follow(origin, plan(revision = 3, item = "song:2")))
    assertFalse(host.isShowing)
    host.show(request(plan(revision = 4)))
    assertFalse(host.follow(origin, null))
    assertFalse(host.isShowing)
  }

  @Test fun aTimingIsOneBridgeEventShapeForEveryCaller() {
    assertEquals(mapOf("phase" to "open", "gesture" to 7.0, "atMs" to 12.5, "binding" to "song:1"),
      NativeMenuTiming.Phase(7, "open", 12.5).event(inputMs = 3.0, binding = "song:1"))
    assertEquals(mapOf("inputMs" to 3.0, "readyMs" to 20.0, "gesture" to 7.0, "drawMs" to 30.0),
      NativeMenuTiming.Presented(7, 20.0, 30.0).event(inputMs = 3.0))
    assertEquals(mapOf("inputMs" to 3.0, "readyMs" to 20.0, "gesture" to 7.0),
      NativeMenuTiming.Presented(7, 20.0, null).event(inputMs = 3.0))
  }

  @Test fun aViewOutsideAnActivityFindsTheFallbackActivitysHost() {
    val loose = View(RuntimeEnvironment.getApplication())
    assertNull(NativeMenus.hostOf(loose))
    assertSame(host(), NativeMenus.hostOf(loose, activity))
    assertSame(host(), NativeMenus.hostOf(origin, null))
    (activity as Activity).finish()
    assertNull(NativeMenus.hostOf(loose, activity))
  }

  @Test fun oneGestureSequenceNumbersEveryNativeGesture() {
    val first = NativeGestures.next()
    assertEquals(first + 1, NativeGestures.next())
  }
}
