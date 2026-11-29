package expo.modules.wavenative.log

import org.junit.Assert.*
import org.junit.Test

class FirstFramesTest {
  private val reports = ArrayList<Pair<Int, Double?>>()
  private val frames = FirstFrames { id, at -> reports.add(id to at) }

  @Test fun theFirstFrameBegunAfterTheCommitCountsByWhenItFinishedDrawing() {
    frames.frame(100.0, 110.0)
    frames.await(1, 150.0)
    assertTrue(reports.isEmpty())
    frames.frame(170.0, 627.0)
    frames.frame(640.0, 650.0)
    assertEquals(listOf(1 to 627.0), reports)
    assertTrue(frames.idle)
  }

  @Test fun aFrameAlreadyDrawingAtTheCommitIsntItsHoweverLongItRuns() {
    frames.await(1, 150.0)
    // An animation's frame, begun before the commit, finishing after it (the emulator's 82 to 253).
    frames.frame(82.0, 253.0)
    assertTrue(reports.isEmpty())
    frames.frame(222.0, 475.0)
    assertEquals(listOf(1 to 475.0), reports)
  }

  @Test fun aFrameDrawnBeforeTheQuestionArrivedStillAnswersIt() {
    frames.frame(100.0, 140.0)
    frames.frame(160.0, 627.0)
    frames.await(2, 150.0)
    assertEquals(listOf(2 to 627.0), reports)
  }

  @Test fun aSecondCommitOfTheSameNavigationKeepsTheFirst() {
    frames.await(3, 150.0)
    frames.await(3, 300.0)
    frames.frame(200.0, 250.0)
    assertEquals(listOf(3 to 250.0), reports)
  }

  @Test fun aWaitThatRunsOutOrALeftScreenIsUnmeasured() {
    frames.await(4, 150.0)
    frames.expire(4)
    frames.expire(4)
    frames.await(5, 150.0)
    frames.clear()
    frames.frame(200.0, 250.0)
    assertEquals(listOf<Pair<Int, Double?>>(4 to null, 5 to null), reports)
  }
}
