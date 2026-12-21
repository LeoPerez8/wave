package dev.wave.spike;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.net.Uri;
import androidx.media3.common.MediaItem;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.*;
import java.io.File;
import java.nio.ByteBuffer;
import java.util.*;

@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
final class Probe extends DefaultRenderersFactory implements TeeAudioProcessor.AudioBufferSink {
  final ExoPlayer player;
  final Timing.Clicks clicks = new Timing.Clicks();
  final List<Timing.Stamp> stamps = new ArrayList<>();
  private volatile AudioTrack track;
  private int channels;
  private final AudioTimestamp timestamp = new AudioTimestamp();
  int route = -1;
  int routeType = -1;

  Probe(Context context, File file, boolean muted) {
    super(context);
    player = new ExoPlayer.Builder(context, this).build();
    player.setVolume(muted ? 0f : .2f);
    player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)));
    player.prepare();
  }

  @Override protected AudioSink buildAudioSink(Context context, boolean floats, boolean params) {
    return new DefaultAudioSink.Builder(context)
        .setEnableFloatOutput(false)
        // Keep frame numbers in the tee and AudioTrack identical during the nudge.
        .setEnableAudioOutputPlaybackParameters(true)
        .setAudioProcessors(new AudioProcessor[]{new TeeAudioProcessor(this)})
        .setAudioTrackProvider((config, attrs, id, ctx) -> {
          if (track != null || config.sampleRate != Timing.RATE ||
              config.encoding != AudioFormat.ENCODING_PCM_16BIT || config.offload)
            throw new IllegalStateException("Unexpected output or track recreation");
          track = DefaultAudioSink.AudioTrackProvider.DEFAULT.getAudioTrack(config, attrs, id, ctx);
          return track;
        }).build();
  }

  @Override public void flush(int rate, int channels, int encoding) {
    if (rate != Timing.RATE || encoding != AudioFormat.ENCODING_PCM_16BIT)
      throw new IllegalStateException("Expected 48 kHz PCM16");
    this.channels = channels;
  }

  @Override public void handleBuffer(ByteBuffer buffer) {
    clicks.accept(buffer, channels);
  }

  // Called from the instrumentation thread. Never use the command timestamp as presentation time.
  double positionMs() {
    AudioTrack t = track;
    if (t == null || t.getPlayState() != AudioTrack.PLAYSTATE_PLAYING ||
        !t.getTimestamp(timestamp) || timestamp.framePosition <= 0) return Double.NaN;
    var device = t.getRoutedDevice();
    if (device == null) return Double.NaN;
    if (route != -1 && route != device.getId()) throw new IllegalStateException("Route changed");
    route = device.getId();
    routeType = device.getType();
    Timing.Stamp s = new Timing.Stamp(timestamp.framePosition, timestamp.nanoTime);
    if (!stamps.isEmpty()) {
      Timing.Stamp prev = stamps.get(stamps.size()-1);
      if (s.frame() < prev.frame() || s.ns() < prev.ns()) throw new IllegalStateException("Clock reset");
    }
    if (stamps.isEmpty() || s.frame() != stamps.get(stamps.size()-1).frame()) stamps.add(s);
    double age = (System.nanoTime()-s.ns())/1e6;
    if (Math.abs(age) > 200) return Double.NaN;
    return s.frame()/48. + age * t.getPlaybackParams().getSpeed();
  }
}
