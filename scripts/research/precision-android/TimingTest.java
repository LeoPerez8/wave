package dev.wave.spike;

import java.util.List;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class TimingTest {
  public static void main(String[] args) {
    Timing.Clicks clicks = new Timing.Clicks();
    ByteBuffer stereo = ByteBuffer.allocate(25000 * 4).order(ByteOrder.LITTLE_ENDIAN);
    for (int frame : new int[]{12, 14, 24012}) stereo.putShort(frame * 4 + 2, (short)-16000);
    clicks.accept(stereo, 2);
    assert clicks.frames.equals(List.of(12L, 24012L));
    // A hardware timestamp bracket at 1.02x, rather than extrapolating at nominal speed.
    var stamps = List.of(new Timing.Stamp(1000, 0), new Timing.Stamp(5896, 100_000_000));
    assert Timing.timeMs(stamps, 3448) == 50;
    assert Double.isNaN(Timing.timeMs(stamps, 100));
    assert Double.isNaN(Timing.timeMs(stamps, 5900));
    assert Timing.speed(45) == 1.02 && Timing.speed(-45) == .98 && Timing.speed(0) == 1;
    assert Timing.medianAbs(List.of(-2., 4., 3., -9.)) == 3.5;
    assert Timing.settledMs(List.of(40., 10., -21., 3., 1.)) == 1500;
    assert Double.isNaN(Timing.settledMs(List.of(3., 25.)));
    System.out.println("Timing tests passed");
  }
}
