package expo.modules.wavenative.log

import org.junit.Assert.*
import org.junit.Test

class FirstFramesTest {
  private val reports = ArrayList<Pair<Int, Double?>>()
  private val frames = FirstFrames { id, at -> reports.add(id to at) }

  @Test fun theFirstFrameFinishedAfterTheCommitCountsByWhenItFinishedDrawing() {
    frames.frame(110.0)
    frames.await(1, 150.0)
    assertTrue(reports.isEmpty())
    frames.frame(627.0)
    frames.frame(650.0)
    assertEquals(listOf(1 to 627.0), reports)
    assertTrue(frames.idle)
  }

  @Test fun theCommitsFrameMayBeginBeforeJsTimedTheCommit() {
    frames.await(1, 150.0)
    // Begun at ~145, when React handed the tree over; its layout effects ran until 150.
    frames.frame(600.0)
    assertEquals(listOf(1 to 600.0), reports)
  }

  @Test fun aFrameDrawnBeforeTheQuestionArrivedStillAnswersIt() {
    frames.frame(140.0)
    frames.frame(627.0)
    frames.await(2, 150.0)
    assertEquals(listOf(2 to 627.0), reports)
  }

  @Test fun aSecondCommitOfTheSameNavigationKeepsTheFirst() {
    frames.await(3, 150.0)
    frames.await(3, 300.0)
    frames.frame(250.0)
    assertEquals(listOf(3 to 250.0), reports)
  }

  @Test fun aWaitThatRunsOutOrALeftScreenIsUnmeasured() {
    frames.await(4, 150.0)
    frames.expire(4)
    frames.expire(4)
    frames.await(5, 150.0)
    frames.clear()
    frames.frame(250.0)
    assertEquals(listOf<Pair<Int, Double?>>(4 to null, 5 to null), reports)
  }
}
