package expo.modules.wavenative.home

import expo.modules.wavenative.menu.NativeMenuPlan
import expo.modules.wavenative.menu.NativeMenuTheme
import org.json.JSONObject

/** The JavaScript shelf's snapshot, decoded on Home's decoder thread, never while drawing. */
internal object HomeViewportJson {
  fun decode(json: String): HomeViewportSnapshot? = try {
    val data = JSONObject(json)
    val palette = data.getJSONObject("colors")
    val colors = HomeViewportColors(palette.color("background"), palette.color("fill"), palette.color("foreground"),
      palette.color("secondary"), palette.color("accent"))
    val section = data.getJSONObject("section")
    val rows = section.getJSONArray("cards")
    val cards = List(rows.length()) { index -> card(rows.getJSONObject(index)) ?: return null }
    HomeViewportSnapshot(
      data.getLong("revision"),
      colors,
      HomeViewportSection(section.getString("id"), section.getString("presentation"), cards,
        section.optInt("columns", 3), section.optInt("start"), section.optInt("total", rows.length())),
      data.optLong("longPressDelayMs", 500L).coerceIn(50L, 500L),
      data.optJSONObject("menuTheme")?.let(NativeMenuTheme::fromJson) ?: NativeMenuTheme.DEFAULT,
    )
  } catch (_: Exception) { null }

  /** A card, or null when its menu is there and not a plan the host can draw. */
  private fun card(card: JSONObject): HomeViewportCard? {
    val menu = card.optJSONObject("menu")?.let { NativeMenuPlan.fromJson(it) ?: return null }
    return HomeViewportCard(card.getString("id"), card.getString("presentation"), card.getString("title"),
      card.optString("detail"), card.text("artwork"), card.getString("accessibilityLabel"), card.getString("pressLabel"),
      menu, card.text("menuLabel"), card.optBoolean("selected"), card.optBoolean("selecting"), card.optInt("width", 104),
      card.optJSONObject("ticket")?.let { ticket -> HomeViewportTicket(
        ticket.getString("day"), ticket.getString("month"), ticket.getString("weekday"), ticket.text("time"),
        ticket.getString("city"), ticket.getString("venue"), ticket.getInt("cardWidth"), ticket.getInt("stubWidth"), ticket.text("more"),
      ) }, card.text("artworkRevision"))
  }

  private fun JSONObject.text(key: String): String? = if (isNull(key)) null else optString(key).takeUnless { it.isEmpty() }

  /** `processColor`'s ARGB, signed or not. */
  private fun JSONObject.color(key: String): Int = getLong(key).toInt()
}
