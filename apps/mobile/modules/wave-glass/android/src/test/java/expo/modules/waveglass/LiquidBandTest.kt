package expo.modules.waveglass

import org.junit.Assert.*
import org.junit.Test

class LiquidBandTest {
  @Test fun curvedStripsTileThePosterInBothDirections() {
    // Include a bend which goes past the side of the poster during a reversal.
    for (edge in listOf(floatArrayOf(-4f, 1f, 7f), floatArrayOf(100f, 75f, 81f))) {
      val strips = mutableListOf<List<Pair<Float, Float>>>()
      val width = 2f
      val mask = mutableListOf<Pair<Float, Float>>()
      var contours = 0
      liquidBands(edge, 200f, 100f, 8f, { x, y, first ->
        if (first) {
          mask.clear()
          contours++
        }
        mask += x to y
      }) { _, offset ->
        strips += mask.map { (x, y) -> (x + offset) to y }
      }
      assertEquals(3, contours)
      assertEquals(10, strips.size)
      for (row in edge.indices) {
        val y = row * 100f
        val boundaries = strips.map { points -> points.filter { it.second == y }.map { it.first } }
        for (index in 0..8) {
          val shared = edge[row] + (index - 4) * width
          assertTrue(shared in boundaries[index])
          assertTrue(shared in boundaries[index + 1])
        }
      }
      for (strip in strips.subList(1, 9)) {
        assertEquals(
          listOf(0f, 100f, 200f, 200f, 100f, 0f),
          strip.map { it.second },
        )
        assertEquals(width + edge.max() - edge.min(), strip.maxOf { it.first } - strip.minOf { it.first }, .001f)
      }
      assertTrue(0f to 0f in strips.first())
      assertTrue(0f to 200f in strips.first())
      assertTrue(100f to 0f in strips.last())
      assertTrue(100f to 200f in strips.last())
    }
  }
}
