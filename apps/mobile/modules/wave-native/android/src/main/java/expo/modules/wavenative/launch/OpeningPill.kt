package expo.modules.wavenative.launch

/**
 * What the mini player says of itself in its `nativeID` while the opening may land on it
 * (`openingPill.ts`): the colour of the screen it floats over and its own. It says nothing while
 * another screen covers it, so losing the id mid-way is that screen arriving.
 */
internal data class OpeningPill(val ground: Int, val surface: Int) {
  companion object {
    private val ID = Regex("^opening-pill:#([0-9a-fA-F]{6}):#([0-9a-fA-F]{6})$")

    fun parse(nativeId: String?): OpeningPill? {
      val (ground, surface) = ID.matchEntire(nativeId ?: return null)?.destructured ?: return null
      return OpeningPill(opaque(ground), opaque(surface))
    }

    private fun opaque(hex: String): Int = (0xFF000000 or hex.toLong(16)).toInt()
  }
}

/** The splash as Android drew it, and the ground its style says it has. */
internal data class SplashGround(val drawn: Int?, val styled: Int?)

/** What decides how Wave opens (#3325). */
internal data class Opening(
  val animations: Boolean,
  /** The action of the intent that started the activity. */
  val action: String?,
  val splash: SplashGround,
  val pill: OpeningPill?,
  /** The pill is laid out where it rests, and shows. */
  val pillPlaced: Boolean,
) {
  /** Why the splash fades as it always did; null when its logo becomes the mini player. */
  fun fadesFor(): String? = when {
    !animations -> "animations are removed"
    action != ACTION_MAIN -> "a link or a request opened Wave"
    pill == null -> "no mini player in sight"
    !pillPlaced -> "the mini player isn't placed"
    // Another ground means another style than the one the inks come from.
    splash.drawn == null || splash.drawn != splash.styled -> "the splash isn't the saved one"
    isDark(splash.drawn) != isDark(pill.ground) -> "the splash and Home differ in light and dark"
    else -> null
  }

  companion object {
    /** `Intent.ACTION_MAIN`: the icon, Recents or the player's notification. */
    const val ACTION_MAIN = "android.intent.action.MAIN"

    fun isDark(color: Int): Boolean {
      val red = color shr 16 and 0xFF
      val green = color shr 8 and 0xFF
      val blue = color and 0xFF
      return red * 299 + green * 587 + blue * 114 < 128 * 1000
    }
  }
}
