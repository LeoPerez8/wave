package dev.wave.spike;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.*;
import androidx.media3.common.Player;
import java.io.*;
import java.util.*;

public final class Precision extends Instrumentation {
  private String mode;
  private int attempts;
  private PrintWriter log;
  private int expectedRoute = -1;

  @Override public void onCreate(Bundle args) {
    super.onCreate(args);
    mode = args.getString("mode", "timeline");
    attempts = Integer.parseInt(args.getString("attempts", "20"));
    start();
  }

  @Override public void onStart() {
    Bundle result = new Bundle();
    File report = new File(getTargetContext().getFilesDir(), "precision-" + System.currentTimeMillis() + ".txt");
    result.putString("report", report.getName());
    boolean success = false;
    try (PrintWriter out = new PrintWriter(report)) {
      log = out;
      log.println(Build.FINGERPRINT + " mode=" + mode);
      try {
        if (mode.equals("timeline")) {
          for (String name : List.of("click-cbr.mp3", "click-vbr.mp3", "click-vbr-no-index.mp3",
              "click.flac", "click.m4a", "click.ogg")) timeline(fixture(name));
        } else if (mode.equals("joins")) {
          joins(fixture("click.flac"));
        } else throw new IllegalArgumentException("Expected timeline or joins");
        success = !log.checkError();
      } catch (Exception failure) {
        failure.printStackTrace(log);
        result.putString("error", failure.toString());
      }
    } catch (IOException failure) {
      result.putString("error", failure.toString());
    }
    finish(success ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
  }

  private File fixture(String name) throws IOException {
    File target = new File(getTargetContext().getCacheDir(), name);
    try (InputStream in = getContext().getAssets().open(name);
         OutputStream out = new FileOutputStream(target)) {
      in.transferTo(out);
    }
    return target;
  }

  private Probe open(File file, boolean mute) {
    Probe[] holder = new Probe[1];
    runOnMainSync(() -> holder[0] = new Probe(getTargetContext(), file, mute));
    return holder[0];
  }

  private void await(Probe probe, int state) throws IOException {
    long deadline = SystemClock.elapsedRealtime() + 20000;
    int[] current = new int[1];
    while (SystemClock.elapsedRealtime() < deadline) {
      runOnMainSync(() -> current[0] = probe.player.getPlayerError() == null
          ? probe.player.getPlaybackState() : -1);
      if (current[0] == state) return;
      if (state == Player.STATE_ENDED) probe.positionMs();
      if (current[0] < 0) throw new IOException("Player failed");
      SystemClock.sleep(20);
    }
    throw new IOException("Player timeout");
  }

  private void close(Probe p, String label) {
    runOnMainSync(p.player::release);
    log.println(label + " route=" + p.route + " type=" + p.routeType + " frames=" + p.clicks.frames);
    for (var s : p.stamps) log.println(label + " stamp " + s.frame() + " " + s.ns());
    log.flush();
  }

  private void timeline(File file) throws IOException {
    log.println("file " + file.getName());
    List<Long> decoded = Decoder.measure(file, log);
    Probe p = open(file, false);
    try {
      await(p, Player.STATE_READY);
      runOnMainSync(p.player::play);
      await(p, Player.STATE_ENDED);
    } finally {
      close(p, "exo");
    }
    List<Long> played = p.clicks.frames;
    if (decoded.size() != 16 || played.size() != 16) throw new IOException("Missing clicks " + decoded);
    List<Double> offsets = new ArrayList<>(), residuals = new ArrayList<>();
    for (int i = 0; i < decoded.size(); i++) {
      double grid = 250 + 500*i;
      double delta = (played.get(i) - decoded.get(i))/48.;
      offsets.add(delta);
      residuals.add(delta-offsets.get(0));
      log.println("click " + i + " decodedFrame=" + decoded.get(i) + " decodedMinusGridMs="
          + (decoded.get(i)/48.-grid) + " exoMinusGridMs=" + (played.get(i)/48.-grid) + " deltaMs=" + delta);
    }
    log.println("firstDeltaMs=" + offsets.get(0));
    summary("offset", offsets);
    summary("residual", residuals);
  }

  private void summary(String label, List<Double> errors) {
    log.println(label + " valid=" + errors.size() + " medianAbsMs=" + Timing.medianAbs(errors)
        + " worstAbsMs=" + errors.stream().mapToDouble(Math::abs).max().orElseThrow());
  }

  private void joins(File file) throws IOException {
    List<Double> plain = new ArrayList<>(), adjusted = new ArrayList<>();
    for (int i = 0; i < attempts; i++) {
      for (boolean nudge : new boolean[]{false, true}) {
        log.println("trial " + i + " nudge=" + nudge);
        double error = trial(file, nudge);
        log.println("joinMs=" + error);
        if (Double.isFinite(error)) (nudge ? adjusted : plain).add(error);
        log.flush();
      }
    }
    if (!plain.isEmpty()) summary("plain", plain);
    if (!adjusted.isEmpty()) summary("adjusted", adjusted);
    if (plain.size() < 20 || adjusted.size() < 20) throw new IOException("Insufficient valid joins");
  }

  private double trial(File file, boolean nudge) throws IOException {
    Probe a = open(file, false), b = open(file, nudge);
    boolean adjusted = false, released = false;
    try {
      await(a, Player.STATE_READY);
      await(b, Player.STATE_READY);
      runOnMainSync(a.player::play);
      boolean started = false;
      long nextUpdate = 0, deadline = SystemClock.elapsedRealtime() + 10000;
      while (SystemClock.elapsedRealtime() < deadline) {
        double at = a.positionMs();
        if (!started && at >= (nudge ? 1000 : 3000)) {
          runOnMainSync(b.player::play);
          started = true;
        }
        double bt = started ? b.positionMs() : Double.NaN;
        if (nudge && !released && at >= 3000) {
          runOnMainSync(() -> {
            b.player.setPlaybackSpeed(1f);
            b.player.setVolume(.2f);
          });
          released = at < 3200 && bt >= 1800 && bt < 2200;
          if (!released) break;
        } else if (nudge && !released && at >= nextUpdate && Double.isFinite(bt)) {
          float speed = (float)Timing.speed(at - 1000 - bt);
          runOnMainSync(() -> b.player.setPlaybackSpeed(speed));
          adjusted = true;
          log.println("nudge atMs=" + at + " phaseMs=" + (at-1000-bt) + " speed=" + speed);
          nextUpdate = (long)at + 100;
        }
        if (at >= 4000) break;
        SystemClock.sleep(5);
      }
    } finally {
      close(a, "A");
      close(b, "B");
    }
    if (nudge && (!adjusted || !released)) return Double.NaN;
    if (a.route < 0 || b.route != a.route) return Double.NaN;
    if (expectedRoute < 0) expectedRoute = a.route;
    if (expectedRoute != a.route) throw new IOException("Route changed between trials");
    List<Double> phase = new ArrayList<>();
    for (int i = nudge ? 2 : 6; i <= 7; i++) {
      int j = i - (nudge ? 2 : 6);
      if (a.clicks.frames.size() <= i || b.clicks.frames.size() <= j) return Double.NaN;
      double error = Timing.timeMs(b.stamps, b.clicks.frames.get(j))
          - Timing.timeMs(a.stamps, a.clicks.frames.get(i));
      phase.add(error);
    }
    log.println("phaseMs=" + phase + " settledFromFirstClickMs=" + Timing.settledMs(phase));
    if (!Double.isFinite(phase.get(0)) || !Double.isFinite(phase.get(phase.size()-1)))
      return Double.NaN;
    return phase.get(phase.size()-2);
  }
}
