package expo.modules.wavenative.launcher

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import expo.modules.wavenative.log.WaveLog
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

private const val TAG = "WaveLauncherIcon"

/** Only a successful stop consumes its request. The serial worker never replaces a newer choice. */
internal class LauncherIconRequests(private val worker: Executor, private val reconcile: (String) -> Unit) {
  private class Request(val alias: String)
  private val pending = AtomicReference<Request?>(null)
  private var verified: String? = null

  fun request(alias: String) = pending.set(Request(alias))

  fun applyPending() {
    val request = pending.get() ?: return
    worker.execute {
      if (pending.get() !== request) return@execute
      try {
        if (request.alias != verified) reconcile(request.alias)
        verified = request.alias
        pending.compareAndSet(request, null)
      } catch (error: Exception) {
        verified = null
        WaveLog.w(TAG, "Couldn't verify ${request.alias}, will retry if still requested", error)
      }
    }
  }
}

/**
 * Switches Wave's launcher icon (an activity alias, see [LauncherAliases]).
 *
 * Turning off the alias Wave's task was opened from can make the system remove
 * that task, so the switch waits until Wave leaves the screen: it's asked for
 * with [request] and applied when Wave's activity stops, unless the screen
 * just went off (Wave is still what shows on unlock) or [isBusy] (a file
 * picker Wave opened is over it). [PackageManager.DONT_KILL_APP] keeps the process,
 * and with it playback, running. [onSwitched] runs after an icon was switched.
 */
class LauncherIconSwitcher(
  private val context: Context,
  private val isBusy: () -> Boolean,
  private val onSwitched: () -> Unit = {},
) : Application.ActivityLifecycleCallbacks {
  private val packageManager: PackageManager = context.packageManager

  private val requests = LauncherIconRequests(Executors.newSingleThreadExecutor(), ::apply)
  private val preferences by lazy { LauncherIconRecord.preferences(context) }
  private val installedAt by lazy {
    @Suppress("DEPRECATION")
    packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
  }

  /** Makes [alias] (simple name) the launcher icon once Wave leaves the screen. */
  fun request(alias: String) {
    if (alias.startsWith(ALIAS_PREFIX)) requests.request(alias)
  }

  fun applyPending() = requests.applyPending()

  private fun apply(target: String) {
    val switched = LauncherIconRecord.reconcile(preferences, installedAt, target, ::enabledAliases, ::switchAliases)
    WaveLog.i(TAG, "Verified launcher icon $target switched=$switched")
    if (switched) onSwitched()
  }

  /** Only enabled entries can need disabling. Avoid reading every alias in the palette. */
  private fun enabledAliases(): Set<String> {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
    @Suppress("DEPRECATION")
    return packageManager.queryIntentActivities(intent, 0)
      .map { it.activityInfo.name.removePrefix("${context.packageName}.") }
      .filter { it.startsWith(ALIAS_PREFIX) }
      .toSet()
  }

  private fun switchAliases(changes: List<AliasChange>) {
    fun state(change: AliasChange) = if (change.enabled) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    } else {
      PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    }
    val flags = PackageManager.DONT_KILL_APP
    if (Build.VERSION.SDK_INT >= 33) {
      packageManager.setComponentEnabledSettings(changes.map {
        PackageManager.ComponentEnabledSetting(component(it.alias), state(it), flags)
      })
    } else {
      for (change in changes) {
        packageManager.setComponentEnabledSetting(component(change.alias), state(change), flags)
        // On Android 12, keep the old entry if enabling its replacement silently failed.
        if (change.enabled) check(change.alias in enabledAliases())
      }
    }
  }

  override fun onActivityStopped(activity: Activity) {
    if (activity.isChangingConfigurations || isBusy()) return
    val power = context.getSystemService(PowerManager::class.java)
    if (power != null && !power.isInteractive) return
    applyPending()
  }

  private fun component(alias: String) = ComponentName(context.packageName, "${context.packageName}.$alias")

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
  override fun onActivityStarted(activity: Activity) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  override fun onActivityDestroyed(activity: Activity) = Unit

  companion object {
    private const val ALIAS_PREFIX = "LauncherIcon_"

    /**
     * The activity that [launchComponent] opens: MainActivity behind a launcher
     * alias. Notifications point at it, so they keep opening Wave after the
     * alias they were made with is turned off.
     */
    fun launchTarget(packageManager: PackageManager, launchComponent: ComponentName): ComponentName {
      val target = runCatching {
        packageManager.getActivityInfo(launchComponent, PackageManager.MATCH_DISABLED_COMPONENTS).targetActivity
      }.getOrNull() ?: return launchComponent
      return ComponentName(launchComponent.packageName, target)
    }
  }
}
