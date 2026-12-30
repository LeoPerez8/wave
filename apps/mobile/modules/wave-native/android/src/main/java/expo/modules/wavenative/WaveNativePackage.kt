package expo.modules.wavenative

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import expo.modules.core.interfaces.ReactActivityHandler
import androidx.core.app.OnNewIntentProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import expo.modules.wavenative.launch.LaunchIntents
import expo.modules.wavenative.launch.LaunchSplashExit
import expo.modules.wavenative.launch.LauncherShortcutInbox
import expo.modules.wavenative.launch.OpenedLinkInbox
import expo.modules.wavenative.log.NativeLog
import expo.modules.wavenative.log.WindowLifecycleState
import expo.modules.wavenative.log.windowLifecycleLine
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.recognize.RecognizeInbox
import expo.modules.wavenative.share.ShareShortcut
import expo.modules.wavenative.share.SharedTextInbox
import expo.modules.wavenative.timing.FrameOrTimerChoreographer

/** Hooks Wave's own handling into the application's and the main activity's lifecycle. */
class WaveNativePackage : Package {
  override fun createApplicationLifecycleListeners(
    context: Context,
  ): List<ApplicationLifecycleListener> = listOf(
    object : ApplicationLifecycleListener {
      // Early in every process start (the app, Android Auto, a download worker), before JS runs:
      // native warnings, crashes and freezes go in the app log from here on.
      override fun onCreate(application: Application) {
        NativeLog.start(application)
        // Before React Native starts: its JS timers keep firing with the screen off (#1596).
        FrameOrTimerChoreographer.install()
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
          // Before MainActivity drops its saved state: non-null when Android restores it.
          override fun onActivityPreCreated(activity: Activity, savedInstanceState: Bundle?) {
            LaunchIntents.shared.preCreated(activity, restored = savedInstanceState != null)
          }
          override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) =
            logWindowState(activity, "created")
          override fun onActivityStarted(activity: Activity) = logWindowState(activity, "started")
          override fun onActivityResumed(activity: Activity) = logWindowState(activity, "resumed")
          override fun onActivityPaused(activity: Activity) = logWindowState(activity, "paused")
          override fun onActivityStopped(activity: Activity) = logWindowState(activity, "stopped")
          override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
          override fun onActivityDestroyed(activity: Activity) = logWindowState(activity, "destroyed")

          private fun logWindowState(activity: Activity, event: String) {
            if (activity.javaClass.simpleName != "MainActivity") return
            val decor = activity.window?.decorView
            val content = activity.findViewById<View>(android.R.id.content)
            val state = WindowLifecycleState(
              decorAttached = decor?.isAttachedToWindow == true,
              decorVisible = decor?.let { it.visibility == View.VISIBLE && it.isShown } == true,
              decorWidth = decor?.width ?: 0,
              decorHeight = decor?.height ?: 0,
              contentAttached = content?.isAttachedToWindow == true,
              contentVisible = content?.let { it.visibility == View.VISIBLE && it.isShown } == true,
              contentWidth = content?.width ?: 0,
              contentHeight = content?.height ?: 0,
              contentChildren = (content as? android.view.ViewGroup)?.childCount ?: 0,
              hasWindowFocus = activity.hasWindowFocus(),
            )
            WaveLog.i("WaveWindow", windowLifecycleLine(event, state))
          }
        })
      }
    },
  )

  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> =
    listOf(object : ReactActivityHandler {
      override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean =
        keyCode == KeyEvent.KEYCODE_BACK && !event.isCanceled && TabSurface.hardwareBack(activityContext)
    })

  override fun createReactActivityLifecycleListeners(
    activityContext: Context,
  ): List<ReactActivityLifecycleListener> = listOf(
    object : ReactActivityLifecycleListener {
      // Runs inside MainActivity's super.onCreate, after expo-splash-screen registered its
      // splash handling, so the launch splash leaves the way LaunchSplashExit times it.
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        LaunchSplashExit.install(activity)
        // A share or link that started Wave. A restored activity carries the same intent, already handled.
        val fromHistory = (activity.intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
        if (LaunchIntents.shared.launchIsNew(activity, fromHistory)) receive(activity.intent)
        // Expo drops a new intent until the app has loaded, as on a cold start from a notification.
        (activity as? OnNewIntentProvider)?.addOnNewIntentListener { receive(it) }
        // Wave in the share sheet's direct-share row, published again in case it's gone.
        ShareShortcut.publish(activity)
      }

      // A share with Wave already open (the main activity is singleTask).
      override fun onNewIntent(intent: Intent): Boolean {
        receive(intent)
        return false
      }
    },
  )

  private fun receive(intent: Intent) {
    if (!LaunchIntents.shared.firstDelivery(intent)) return
    SharedTextInbox.receive(intent)
    OpenedLinkInbox.shared.receive(intent.action, intent.dataString)
    LauncherShortcutInbox.shared.receive(
      intent.action,
      fromHistory = (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0,
    )
    receiveRecognize(intent)
  }

  private fun receiveRecognize(intent: Intent?) {
    RecognizeInbox.receive(
      intent?.action,
      match = intent?.getStringExtra(RecognizeInbox.MATCH_EXTRA),
      session = intent?.getIntExtra(RecognizeInbox.SESSION_EXTRA, 0) ?: 0,
      fromHistory = ((intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0,
    )
  }
}
