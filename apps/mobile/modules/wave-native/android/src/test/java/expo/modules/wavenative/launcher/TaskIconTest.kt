package expo.modules.wavenative.launcher

import android.app.Activity
import android.app.ActivityManager.TaskDescription
import android.content.ComponentName
import android.os.Looper
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
@Suppress("DEPRECATION")
class TaskIconTest {
  class RecordingActivity : Activity() {
    var description: TaskDescription? = null

    override fun setTaskDescription(value: TaskDescription) {
      description = value
    }
  }

  @Test
  fun returningToTheSameActivityRestoresTheIconWithoutRedrawing() {
    val activity = Robolectric.buildActivity(RecordingActivity::class.java).setup().get()
    val component = ComponentName(activity.packageName, "${activity.packageName}.Custom")
    shadowOf(activity.packageManager).addActivityIfNotPresent(component)
    val icon = TaskIcon(activity.applicationContext)
    fun awaitIcon(): android.graphics.Bitmap? {
      val main = shadowOf(Looper.getMainLooper())
      val deadline = System.nanoTime() + 2_000_000_000L
      while (activity.description?.icon == null && System.nanoTime() < deadline) {
        Thread.sleep(5)
        main.idle()
      }
      return activity.description?.icon
    }
    try {
      icon.show("Custom", activity)
      assertNotNull(awaitIcon())
      // A second lookup would fail. Android may copy the bitmap into the description.
      shadowOf(activity.packageManager).removeActivity(component)
      activity.setTaskDescription(TaskDescription())
      icon.applyTo(activity)
      assertNotNull(awaitIcon())
    } finally {
      icon.close()
    }
  }
}
