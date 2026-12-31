package expo.modules.wavenative.launch

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.view.animation.LinearInterpolator
import android.window.SplashScreenView
import expo.modules.wavenative.log.WaveLog
import java.time.Duration
import java.time.Instant
import kotlin.math.abs

/**
 * Plays [OpeningWave] over Home, on the main thread alone: once started it asks nothing of JS. The
 * lines are drawn in the window's overlay, which takes no touch and asks for no layout, and the
 * mini player is hidden by `transitionAlpha`, a property React Native never writes.
 */
internal class OpeningWaveMotion private constructor(
  private val splash: SplashScreenView,
  private val decor: ViewGroup,
  private val logo: SplashLogo,
  private val pill: View,
  private val pillTag: Int,
  /** How far through its sweep the splash's logo is now. */
  private val sweepNow: () -> Float,
  private val inks: IntArray,
  private val surface: Int,
) {
  private val main = Handler(Looper.getMainLooper())
  private val lines = LinesDrawable()
  private val spot = IntArray(2)
  private val landing = LandingBox(pillBox())
  private var animator: ValueAnimator? = null
  private var progress = 0f
  private var sweep = 0f
  private var splashGone = false
  /** When another screen came over the mini player, in progress; the lines fade from there. */
  private var leftAt: Float? = null
  private var finished = false

  private fun start(scale: Float) {
    // Whatever stops the motion, the splash and the lines go and the mini player shows.
    main.postDelayed(::finish, (OpeningWave.DURATION_MS * scale).toLong() + END_WITHIN_MS)
    pill.transitionAlpha = 0f
    lines.setBounds(0, 0, decor.width, decor.height)
    decor.overlay.add(lines)
    // One logo at every moment, however long the next frame takes. The icon has a surface of its
    // own, over the window: from 13 Android takes it away with the window's next frame, the one that
    // first has the lines. Android 12 and 12L take it at once, so there the lines come first.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      splash.iconView?.visibility = View.INVISIBLE
      move()
    } else {
      decor.viewTreeObserver.registerFrameCommitCallback {
        main.post {
          if (!finished) guarded {
            splash.iconView?.visibility = View.INVISIBLE
            move()
          }
        }
      }
      decor.invalidate()
    }
  }

  private fun move() {
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = OpeningWave.DURATION_MS
      interpolator = LinearInterpolator()
      addUpdateListener { guarded { frame(it.animatedValue as Float) } }
      addListener(object : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) = finish()
      })
      start()
    }
  }

  private fun frame(at: Float) {
    if (finished) return
    progress = at
    if (at < OpeningWave.VEIL_ENDS) splash.alpha = OpeningWave.veil(at) else clearSplash()
    if (leftAt == null && (!pill.isShown || OpeningPill.parse(pill.getTag(pillTag) as? String) == null)) {
      leftAt = at
    }
    if (leftAt != null || at >= OpeningWave.LANDS) pill.transitionAlpha = 1f
    if (leftAt?.let { at - it >= LEAVES_WITHIN } == true && splashGone) finish() else lines.invalidateSelf()
  }

  private fun pillBox(): PillBox {
    pill.getLocationInWindow(spot)
    return PillBox(spot[0].toFloat(), spot[1].toFloat(), pill.width.toFloat(), pill.height.toFloat())
  }

  /** Out of sight and of touch. Taking it out of the window lays it out again: that waits for the end. */
  private fun clearSplash() {
    if (splashGone) return
    splashGone = true
    splash.visibility = View.INVISIBLE
  }

  fun finish() {
    if (finished) return
    finished = true
    main.removeCallbacksAndMessages(null)
    // Each on its own: one that fails can't keep the others from happening.
    quietly { pill.transitionAlpha = 1f }
    quietly { splash.remove() }
    quietly { decor.overlay.remove(lines) }
    quietly { animator?.cancel() }
  }

  private inline fun guarded(run: () -> Unit) {
    try {
      run()
    } catch (error: RuntimeException) {
      WaveLog.w(TAG, "The opening wave failed", error)
      // Not from inside a draw, which can't take views away.
      main.post(::finish)
    }
  }

  private inner class LinesDrawable : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()

    override fun draw(canvas: Canvas) = guarded {
      if (finished) return@guarded
      // In step with the splash's own logo until the lines leave its place.
      if (progress == 0f) sweep = sweepNow()
      // Where it is now: the insets can move it as the splash goes.
      val box = landing.follow(leftAt == null && pill.isAttachedToWindow, ::pillBox)
      val now = OpeningWave.lines(progress, logo, box, sweep)
      val left = leftAt?.let { 1 - ((progress - it) / LEAVES_WITHIN).coerceIn(0f, 1f) } ?: 1f
      val alpha = (255 * left * OpeningWave.barAlpha(progress)).toInt()
      if (alpha <= 0) return@guarded
      paint.strokeWidth = now.stroke
      stroke(canvas, now, top = true, alpha)
      if (!now.joined) stroke(canvas, now, top = false, alpha)
    }

    private fun stroke(canvas: Canvas, now: WaveLines, top: Boolean, alpha: Int) {
      paint.color = mix(inks[if (top) 0 else 1], surface, OpeningWave.tint(progress))
      paint.alpha = alpha
      if (now.joined) {
        canvas.drawLine(now.centreX - now.half, now.centreY, now.centreX + now.half, now.centreY, paint)
        return
      }
      path.rewind()
      for (step in 0..STEPS) {
        val along = -1f + 2f * step / STEPS
        val x = now.centreX + along * now.half
        if (step == 0) path.moveTo(x, now.y(top, along)) else path.lineTo(x, now.y(top, along))
      }
      canvas.drawPath(path, paint)
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(filter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
  }

  companion object {
    private const val TAG = "WaveLaunch"
    private const val STEPS = 48
    /** How long past its end the motion may hold anything. */
    private const val END_WITHIN_MS = 500L
    /** The lines' fade when another screen comes, as a share of the motion: 120 ms. */
    private const val LEAVES_WITHIN = 0.2f
    private const val SPLASH_STYLE = "Theme.App.SplashScreen"

    /** Starts the motion, or answers false having changed nothing: the splash then fades. */
    fun start(activity: Activity, splash: SplashScreenView): Boolean {
      var motion: OpeningWaveMotion? = null
      return try {
        val scale = animatorScale(activity)
        motion = prepare(activity, splash, scale) ?: return false
        motion.start(scale)
        WaveLog.i(TAG, "The splash becomes the mini player")
        true
      } catch (error: RuntimeException) {
        WaveLog.w(TAG, "The opening wave couldn't start", error)
        // Undoes what it began, the splash included.
        motion?.finish()
        motion != null
      }
    }

    private fun prepare(activity: Activity, splash: SplashScreenView, scale: Float): OpeningWaveMotion? {
      val decor = activity.window.decorView as? ViewGroup ?: return null
      val tag = activity.resources.getIdentifier("view_tag_native_id", "id", activity.packageName)
      val found = if (tag == 0) null else findPill(decor, tag)
      val view = found?.first
      val logo = splash.iconView?.let(::logoIn)
      val style = found?.let { SplashStyle.of(activity) }
      val fades = Opening(
        animations = ValueAnimator.areAnimatorsEnabled(),
        action = activity.intent?.action,
        splash = SplashGround((splash.background as? ColorDrawable)?.color, style?.ground),
        pill = found?.second,
        pillPlaced = view != null && placed(view, decor),
      ).fadesFor() ?: if (logo == null) "the splash has no logo Wave can follow" else null
      if (fades != null || view == null || logo == null || style == null) {
        WaveLog.i(TAG, "The splash fades: $fades")
        return null
      }
      val started = splash.iconAnimationStart
      val stops = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
      val sweepNow = {
        val elapsed = started?.let { Duration.between(it, Instant.now()).toMillis() } ?: 0
        OpeningWave.sweep(elapsed, scale, stops)
      }
      return OpeningWaveMotion(splash, decor, logo, view, tag, sweepNow, style.inks, found.second.surface)
    }

    private fun logoIn(icon: View): SplashLogo? {
      val at = IntArray(2).also(icon::getLocationInWindow)
      return SplashLogo.of(
        at[0], at[1], icon.width, icon.height,
        density = icon.resources.displayMetrics.density,
        drawn = 1 + 2 * AdaptiveIconDrawable.getExtraInsetFraction(),
      )
    }

    /** Laid out in the window and at rest: one already rising has its own motion. */
    private fun placed(pill: View, decor: View): Boolean {
      val at = IntArray(2).also(pill::getLocationInWindow)
      return pill.isShown && pill.width > pill.height && pill.height > 0 &&
        pill.alpha == 1f && abs(pill.translationY) < 1f &&
        at[0] >= 0 && at[1] > 0 && at[1] + pill.height <= decor.height
    }

    /** Last child first: the mini player floats over the screens, so it comes before their rows. */
    private fun findPill(view: View, tag: Int): Pair<View, OpeningPill>? {
      if (view.visibility != View.VISIBLE) return null
      OpeningPill.parse(view.getTag(tag) as? String)?.let { return view to it }
      if (view is ViewGroup) {
        for (i in view.childCount - 1 downTo 0) findPill(view.getChildAt(i), tag)?.let { return it }
      }
      return null
    }

    private fun animatorScale(activity: Activity): Float =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ValueAnimator.getDurationScale()
      else Settings.Global.getFloat(activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)

    private fun mix(from: Int, to: Int, at: Float): Int {
      fun channel(shift: Int): Int {
        val start = from shr shift and 0xFF
        return (start + ((to shr shift and 0xFF) - start) * at).toInt() shl shift
      }
      return (0xFF shl 24) or channel(16) or channel(8) or channel(0)
    }

    private inline fun quietly(run: () -> Unit) {
      try {
        run()
      } catch (error: RuntimeException) {
        WaveLog.w(TAG, "Couldn't put the opening away", error)
      }
    }
  }

  /** The colours of the splash style Android opened Wave with ([LaunchThemeStore.applySplash]). */
  private class SplashStyle(val ground: Int, val inks: IntArray) {
    companion object {
      fun of(activity: Activity): SplashStyle? {
        val resources = activity.resources
        fun id(name: String, type: String) = resources.getIdentifier(name, type, activity.packageName)
        // Android 12 can't switch the style: it always draws the manifest's.
        val chosen =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) LaunchThemeStore.load(activity)?.splashTheme
          else null
        val style = chosen?.let { id(it, "style") }?.takeIf { it != 0 } ?: id(SPLASH_STYLE, "style")
        if (style == 0) return null
        val theme = resources.newTheme().apply { applyStyle(style, true) }
        fun color(attribute: Int): Int? {
          val value = TypedValue()
          if (attribute == 0 || !theme.resolveAttribute(attribute, value, true)) return null
          return value.data.takeIf { value.type in TypedValue.TYPE_FIRST_COLOR_INT..TypedValue.TYPE_LAST_COLOR_INT }
        }
        return SplashStyle(
          color(android.R.attr.windowSplashScreenBackground) ?: return null,
          intArrayOf(
            color(id("waveLaunchPrimary", "attr")) ?: return null,
            color(id("waveLaunchSecondary", "attr")) ?: return null,
          ),
        )
      }
    }
  }
}
