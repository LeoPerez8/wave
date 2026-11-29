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

  @Test fun aSwitchTheUiThreadMadeCountsFromItsOwnStampNotACommit() {
    // A mount scheduled later (JS catching up) doesn't move it: the frame begun at the stamp draws it.
    frames.frame(90.0, 100.0)
    frames.scheduled(300.0)
    frames.awaitBegun(4, 116.0)
    assertTrue(reports.isEmpty())
    frames.frame(116.0, 131.0)
    frames.frame(320.0, 700.0)
    assertEquals(listOf(4 to 131.0), reports)
  }

  @Test fun aUiSwitchsFrameDrawnBeforeTheQuestionStillAnswersIt() {
    frames.frame(116.0, 131.0)
    frames.awaitBegun(5, 116.0)
    frames.awaitBegun(5, 200.0)
    assertEquals(listOf(5 to 131.0), reports)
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

  @Test fun theCommitCountsFromWhenItsMountWasScheduledAfterJsStampedIt() {
    // Stamped at 100 in the mutation phase; React's commit scheduled its mount at 140.
    frames.scheduled(90.0)
    frames.scheduled(140.0)
    frames.scheduled(180.0)
    frames.await(6, 100.0)
    // Begun after the stamp but before the mount was scheduled: it can't draw the commit.
    frames.frame(106.0, 328.0)
    assertTrue(reports.isEmpty())
    frames.frame(141.0, 520.0)
    assertEquals(listOf(6 to 520.0), reports)
  }

  @Test fun withNoMountScheduledAfterTheStampTheStampCounts() {
    frames.scheduled(90.0)
    frames.await(7, 100.0)
    frames.frame(106.0, 328.0)
    assertEquals(listOf(7 to 328.0), reports)
  }

  @Test fun unstampedItCountsFromTheLastMountScheduledSinceTheStepBegan() {
    // The step began at 50; its commit's mount was scheduled at 140, before the layout effect
    // asked at 150. The surface's own effect commits again at 270.
    frames.scheduled(40.0)
    frames.scheduled(140.0)
    frames.await(8, 150.0, 50.0)
    frames.scheduled(270.0)
    frames.frame(145.0, 300.0)
    frames.frame(280.0, 420.0)
    assertEquals(listOf(8 to 300.0), reports)
  }

  @Test fun unstampedWithNoMountSinceTheStepBeganItCountsFromTheQuestion() {
    frames.scheduled(40.0)
    frames.await(9, 150.0, 50.0)
    frames.frame(100.0, 140.0)
    frames.frame(160.0, 200.0)
    assertEquals(listOf(9 to 200.0), reports)
  }
}
