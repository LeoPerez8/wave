package expo.modules.wavenative

import android.app.Activity
import android.view.View
import android.widget.FrameLayout
import android.widget.ScrollView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import expo.modules.kotlin.AppContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.mockito.Mockito.mock

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class TabScrollTest {
  private class Owner : SavedStateRegistryOwner, LifecycleOwner {
    private val lifecycleRegistry = LifecycleRegistry(this)
    private val controller = SavedStateRegistryController.create(this)
    override val lifecycle: Lifecycle get() = lifecycleRegistry
    override val savedStateRegistry: SavedStateRegistry get() = controller.savedStateRegistry
    fun restore(state: android.os.Bundle?) {
      controller.performAttach()
      controller.performRestore(state)
      lifecycleRegistry.currentState = Lifecycle.State.CREATED
    }
    fun save() = android.os.Bundle().also(controller::performSave)
  }

  private val context = RuntimeEnvironment.getApplication()
  private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

  private fun restoredPosition(y: Int) = android.os.Bundle().apply {
    putBundle("androidx.lifecycle.BundlableSavedStateRegistry.key", android.os.Bundle().apply {
      putBundle("wave.tab.positions", android.os.Bundle().apply { putInt("library", y) })
    })
  }

  private fun savedPosition(owner: Owner) = owner.save()
    .getBundle("androidx.lifecycle.BundlableSavedStateRegistry.key")
    ?.getBundle("wave.tab.positions")
    ?.getInt("library")

  private fun tree(owner: Owner): Triple<FrameLayout, ScrollView, View> {
    val root = FrameLayout(activity)
    val scroll = ScrollView(activity)
    val content = View(activity)
    scroll.addView(content, FrameLayout.LayoutParams(-1, 900))
    root.addView(scroll, FrameLayout.LayoutParams(-1, 300))
    root.setViewTreeSavedStateRegistryOwner(owner)
    activity.setContentView(root)
    root.measure(View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY))
    root.layout(0, 0, 300, 300)
    scroll.layout(0, 0, 300, 300)
    content.layout(0, 0, 300, 900)
    return Triple(root, scroll, content)
  }

  @Test fun capturesOnlyAtHideOrDetachAndUnrelatedLayoutsDoNotWrite() {
    val owner = Owner().also { it.restore(restoredPosition(11)) }
    val (root, scroll, _) = tree(owner)
    val tab = TabScroll(root, "library")
    scroll.scrollTo(0, 240)
    assertEquals(240, scroll.scrollY)
    root.viewTreeObserver.dispatchOnGlobalLayout()
    val unrelated = View(activity)
    root.addView(unrelated, FrameLayout.LayoutParams(1, 1))
    unrelated.layout(0, 0, 1, 1)
    // Hidden, the save itself captures nothing: what it reads is what the layouts wrote.
    root.visibility = View.INVISIBLE
    assertEquals(11, savedPosition(owner))
    root.visibility = View.VISIBLE
    tab.capture()
    assertEquals(240, savedPosition(owner))
    tab.dispose()
  }

  // #2250: Android may kill the backgrounded app while a tab shows. Saving state captures the
  // shown tab's offset then, with no scroll listener; a hidden tab keeps what its hide captured.
  @Test fun savingStateCapturesTheShownTabWithoutAHide() {
    val owner = Owner().also { it.restore(restoredPosition(11)) }
    val (root, scroll, _) = tree(owner)
    val tab = TabScroll(root, "library")
    scroll.scrollTo(0, 240)
    assertEquals(240, savedPosition(owner))
    root.visibility = View.INVISIBLE
    scroll.scrollTo(0, 30)
    assertEquals(240, savedPosition(owner))
    tab.dispose()
  }

  @Test fun hidingTheNativeSurfaceCapturesItsResolvedScrollContainer() {
    val owner = Owner().also { it.restore(null) }
    val surface = TabSurface(activity, mock(AppContext::class.java))
    val scroll = ScrollView(activity).apply { addView(View(activity), FrameLayout.LayoutParams(-1, 900)) }
    surface.addView(scroll, FrameLayout.LayoutParams(-1, 300))
    surface.setViewTreeSavedStateRegistryOwner(owner)
    surface.restoreRoute("library")
    activity.setContentView(surface)
    surface.measure(View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY))
    surface.layout(0, 0, 300, 300)
    scroll.layout(0, 0, 300, 300)
    scroll.getChildAt(0).layout(0, 0, 300, 900)
    surface.present(true)
    scroll.scrollTo(0, 260)
    surface.present(false)
    assertEquals(260, savedPosition(owner))
  }

  // #2250 with #2237 in TabSurface.present: the saved offset is restored once, the hide captures
  // while the tab still shows, and showing it again restores nothing over the owner's scroll.
  @Test fun aTabSurfaceRestoresOnceAndItsNextAppearanceKeepsTheOwnersScroll() {
    val owner = Owner().also { it.restore(restoredPosition(420)) }
    val surface = TabSurface(activity, mock(AppContext::class.java))
    val scroll = ScrollView(activity).apply { addView(View(activity), FrameLayout.LayoutParams(-1, 900)) }
    surface.addView(scroll, FrameLayout.LayoutParams(-1, 300))
    surface.setViewTreeSavedStateRegistryOwner(owner)
    surface.restoreRoute("library")
    activity.setContentView(surface)
    surface.measure(View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY))
    surface.layout(0, 0, 300, 300)
    scroll.layout(0, 0, 300, 300)
    val content = scroll.getChildAt(0)
    content.layout(0, 0, 300, 900)
    surface.present(true)
    assertEquals(420, scroll.scrollY)
    scroll.scrollTo(0, 120)
    surface.present(false)
    assertEquals(View.INVISIBLE, surface.visibility)
    assertEquals(120, savedPosition(owner))
    surface.present(true)
    content.layout(0, 0, 300, 950)
    assertEquals(120, scroll.scrollY)
  }

  @Test fun restoresOnceWhenTheResolvedContentCanSatisfyTheSavedOffset() {
    val owner = Owner().also { it.restore(restoredPosition(420)) }
    val (root, scroll, content) = tree(owner)
    content.layout(0, 0, 300, 400)
    val tab = TabScroll(root, "library")
    assertEquals(0, scroll.scrollY)
    content.layout(0, 0, 300, 900)
    assertEquals(420, scroll.scrollY)
    scroll.scrollTo(0, 120)
    content.layout(0, 0, 300, 950)
    assertEquals(120, scroll.scrollY)
    tab.dispose()
  }

  @Test fun anOffsetAboveTheCurrentContentWaitsForALaterLayout() {
    val anchor = TabAnchor(420)
    assertNull(anchor.restore(200))
    assertEquals(420, anchor.restore(420))
    assertNull(anchor.restore(900))
  }
}
