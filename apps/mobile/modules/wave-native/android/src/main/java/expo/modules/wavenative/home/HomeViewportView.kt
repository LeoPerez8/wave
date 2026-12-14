package expo.modules.wavenative.home

import android.content.Context
import android.graphics.Color
import android.view.Gravity
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject

/** Internal performance-build viewport. Stable cards retain their native view across updates. */
class HomeViewportView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val host = HomeViewportHost()
  private val sections = LinkedHashMap<String, LinearLayout>()
  private val cards = LinkedHashMap<String, TextView>()
  private val column = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
  private val scroll = ScrollView(context).apply { addView(column) }
  private var revision = -1L

  init { addView(scroll, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }

  fun setSnapshot(json: String?) {
    if (json == null) return
    val data = JSONObject(json)
    val parsed = HomeViewportSnapshot(
      data.getLong("revision"),
      data.getJSONArray("sections").let { array -> List(array.length()) { index ->
        val section = array.getJSONObject(index)
        val rows = section.getJSONArray("cards")
        HomeViewportSection(section.getString("id"), section.getString("title"), List(rows.length()) { cardIndex ->
          val card = rows.getJSONObject(cardIndex)
          HomeViewportCard(card.getString("id"), card.getString("title"), card.optString("detail"), card.optString("artwork").takeIf(String::isNotEmpty))
        })
      } },
    )
    if (parsed.revision <= revision || host.publish(parsed) == null) return
    revision = parsed.revision
    val sectionIds = parsed.sections.map { it.id }.toSet()
    sections.keys.filter { it !in sectionIds }.forEach { id -> sections.remove(id)?.let(column::removeView) }
    val cardIds = parsed.sections.flatMap { it.cards }.map { it.id }.toSet()
    cards.keys.filter { it !in cardIds }.forEach { id ->
      cards.remove(id)?.let { card -> (card.parent as? ViewGroup)?.removeView(card) }
    }
    parsed.sections.forEachIndexed { index, section ->
      val row = sections.getOrPut(section.id) { createSection() }
      val heading = row.getChildAt(0) as TextView
      heading.text = section.title
      val shelf = (row.getChildAt(1) as HorizontalScrollView).getChildAt(0) as LinearLayout
      section.cards.forEach { card ->
        val view = cards.getOrPut(card.id) { createCard() }
        view.text = if (card.detail.isBlank()) card.title else "${card.title}\n${card.detail}"
        view.contentDescription = card.id
        view.tag = card.artwork
        val oldIndex = shelf.indexOfChild(view)
        val targetIndex = section.cards.indexOf(card)
        if (oldIndex != targetIndex) {
          (view.parent as? ViewGroup)?.removeView(view)
          shelf.addView(view, targetIndex, cardLayout())
        }
      }
      val shown = section.cards.map { it.id }.toSet()
      (0 until shelf.childCount).map(shelf::getChildAt)
        .filter { it.contentDescription?.toString() !in shown }
        .forEach(shelf::removeView)
      if (column.indexOfChild(row) != index) {
        (row.parent as? ViewGroup)?.removeView(row)
        column.addView(row, index)
      }
    }
  }

  private fun createSection() = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    addView(TextView(context).apply { textSize = 20f; setTextColor(Color.WHITE); setPadding(24, 20, 16, 8) })
    val shelf = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
    addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(shelf) })
  }

  private fun createCard() = TextView(context).apply {
    gravity = Gravity.BOTTOM or Gravity.START
    textSize = 14f
    setTextColor(Color.WHITE)
    setPadding(10, 10, 10, 10)
    setBackgroundColor(0xff303030.toInt())
    isFocusable = true
  }

  private fun cardLayout() = LinearLayout.LayoutParams((128 * resources.displayMetrics.density).toInt(), (168 * resources.displayMetrics.density).toInt()).apply {
    marginStart = (8 * resources.displayMetrics.density).toInt()
    marginEnd = (8 * resources.displayMetrics.density).toInt()
  }
}
