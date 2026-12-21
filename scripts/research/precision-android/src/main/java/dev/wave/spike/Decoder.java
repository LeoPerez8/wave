package dev.wave.spike;

import android.media.*;
import android.os.SystemClock;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.List;

final class Decoder {
  static List<Long> measure(File file, PrintWriter log) throws IOException {
    MediaExtractor extractor = new MediaExtractor();
    try {
      extractor.setDataSource(file.getPath());
      extractor.selectTrack(0);
      MediaFormat format = extractor.getTrackFormat(0);
      log.println("extractor " + format);
      MediaCodec codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
      try {
        codec.configure(format, null, null, 0);
        codec.start();
        boolean ended = false;
        int channels = 0;
        Timing.Clicks clicks = new Timing.Clicks();
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        long deadline = SystemClock.elapsedRealtime() + 30000;
        while (SystemClock.elapsedRealtime() < deadline) {
          int input = ended ? -1 : codec.dequeueInputBuffer(5000);
          if (input >= 0) {
            int size = extractor.readSampleData(codec.getInputBuffer(input), 0);
            long pts = extractor.getSampleTime();
            log.println("sample " + pts + " " + size);
            ended = size < 0;
            codec.queueInputBuffer(input, 0, Math.max(0, size), ended ? 0 : pts,
                ended ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
            if (!ended) extractor.advance();
          }
          int output = codec.dequeueOutputBuffer(info, 5000);
          if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
            MediaFormat pcm = codec.getOutputFormat();
            log.println("output " + pcm);
            if (pcm.getInteger(MediaFormat.KEY_SAMPLE_RATE) != Timing.RATE ||
                pcm.getInteger(MediaFormat.KEY_PCM_ENCODING, 2) != AudioFormat.ENCODING_PCM_16BIT)
              throw new IOException("Expected 48 kHz PCM16");
            channels = pcm.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
          }
          if (output < 0) continue;
          log.println("buffer " + info.presentationTimeUs + " " + info.offset + " " + info.size + " " + info.flags);
          if (info.size > 0) {
            ByteBuffer buffer = codec.getOutputBuffer(output);
            buffer.position(info.offset).limit(info.offset + info.size);
            clicks.accept(buffer, channels);
          }
          codec.releaseOutputBuffer(output, false);
          if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return clicks.frames;
        }
        throw new IOException("Decoder timeout");
      } finally {
        codec.release();
      }
    } finally {
      extractor.release();
    }
  }
}
