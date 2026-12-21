package dev.wave.spike;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;

final class Timing {
  static final int RATE = 48000;

  static final class Clicks {
    final List<Long> frames = new ArrayList<>();
    long next;
    void accept(ByteBuffer pcm, int channels) {
      ByteBuffer b = pcm.duplicate().order(ByteOrder.LITTLE_ENDIAN);
      if (channels < 1 || b.remaining() % (2 * channels) != 0) throw new IllegalArgumentException();
      while (b.hasRemaining()) {
        int peak = 0;
        for (int i = 0; i < channels; i++) peak = Math.max(peak, Math.abs((int)b.getShort()));
        if (peak >= 8192 && (frames.isEmpty() || next - frames.get(frames.size()-1) > RATE / 4))
          frames.add(next);
        next++;
      }
    }
  }

  record Stamp(long frame, long ns) {}

  // Interpolate only between actual presentation timestamps, including speed changes.
  static double timeMs(List<Stamp> samples, long frame) {
    for (int i = 1; i < samples.size(); i++) {
      Stamp a = samples.get(i-1), b = samples.get(i);
      if (a.frame <= frame && frame <= b.frame && b.frame > a.frame && b.ns > a.ns
          && b.ns - a.ns <= 200_000_000L)
        return (a.ns + (double)(frame-a.frame) * (b.ns-a.ns) / (b.frame-a.frame)) / 1e6;
    }
    return Double.NaN;
  }

  static double speed(double lateMs) {
    return 1 + Math.max(-.02, Math.min(.02, lateMs / 500));
  }

  static double medianAbs(List<Double> errors) {
    double[] a = errors.stream().mapToDouble(Math::abs).sorted().toArray();
    return (a[a.length/2] + a[(a.length-1)/2])/2;
  }

  static double settledMs(List<Double> errors) {
    int first = errors.size();
    while (first > 0 && Math.abs(errors.get(first-1)) <= 20) first--;
    return first == errors.size() ? Double.NaN : first * 500.;
  }
}
