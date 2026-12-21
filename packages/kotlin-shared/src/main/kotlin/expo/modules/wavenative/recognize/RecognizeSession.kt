package expo.modules.wavenative.recognize

import expo.modules.wavenative.log.WaveLog

/**
 * What a session listens to: 16 kHz mono 16-bit PCM. The microphone is one
 * ([MicrophoneAudio]); the phone's own audio (#771) is another.
 */
interface RecognizeAudio {
  /**
   * Fills [buffer] with the next samples, blocking until some come: how many, or a
   * negative number once the audio has stopped (after [stop], or on its own).
   */
  fun read(buffer: ShortArray): Int

  /** Makes [read] return; safe from any thread. */
  fun stop()

  /** Lets the audio go. The capture thread calls it once, after its last [read]. */
  fun release()
}

/**
 * One Recognize session's native half: it captures [audio] on a thread of its own
 * into a [RecognizeWindow], reports how much it has heard every [HEARD_STEP_MS], and
 * on [ask] sends the signature of the latest audio through [recognize]. When to ask,
 * how much audio to cover and what an answer means for the session are Core's
 * (`stepRecognize`). The window goes with the session.
 */
class RecognizeSession(
  private val audio: RecognizeAudio,
  private val recognize: (ShazamSignature, ShazamCancellation) -> RecognizeOutcome,
  private val onHeard: (heardMs: Int, audible: Boolean) -> Unit,
  private val onCaptureFailed: () -> Unit,
) {
  private val window = RecognizeWindow(HELD_MS * SAMPLES_PER_MS)
  private val cancellation = ShazamCancellation()
  private var capturedSamples = 0
  private var lastSound = -1
  // Only the ask worker touches these. Capture never waits for an FFT or HTTP.
  private var generator: SignatureGenerator? = null
  private var signedFrom = -1
  private var signedTo = 0
  private var cachedSignature: ShazamSignature? = null
  @Volatile private var stopped = false

  /** Starts capturing. */
  fun start() {
    Thread(::capture, "wave-recognize").apply { isDaemon = true }.start()
  }

  /**
   * Append only new samples while the window grows. Once its left edge moves,
   * sign afresh so no peaks from discarded audio survive. Last asks freeze
   * the capture before signing and their retries reuse the encoded signature.
   */
  @Synchronized
  fun ask(last: Boolean, windowMs: Int): RecognizeOutcome {
    if (cancellation.isCancelled) throw RecognizeSessionEnded()
    val started = System.nanoTime()
    val (from, to, samples) = synchronized(window) {
      if (last) stopped = true
      val to = capturedSamples
      val from = to - minOf(to, windowMs.coerceAtMost(HELD_MS) * SAMPLES_PER_MS)
      val fresh = if (lastSound < from) null else window.latest(to - if (signedFrom == from) signedTo else from)
      Triple(from, to, fresh)
    }
    if (last) audio.stop()
    if (samples == null) return RecognizeOutcome.SilentWindow
    if (signedFrom != from || signedTo != to) {
      val signer = if (signedFrom == from) checkNotNull(generator) else SignatureGenerator()
      signer.append(samples)
      cachedSignature = signer.signature()
      generator = signer
      signedFrom = from
      signedTo = to
    }
    val signature = checkNotNull(cachedSignature)
    if (cancellation.isCancelled) throw RecognizeSessionEnded()
    WaveLog.i("WaveRecognize", "signMs=" + (System.nanoTime() - started) / 1_000_000)
    return recognize(signature, cancellation)
  }

  /** End the session including any request, even after the final capture. */
  fun stop() {
    stopped = true
    cancellation.cancel()
    audio.stop()
  }

  private fun capture() {
    val buffer = ShortArray(BUFFER)
    var samples = 0L
    var reported = 0L
    var audible = false
    try {
      while (!stopped) {
        val count = audio.read(buffer)
        if (count < 0) break
        val sound = (count - 1 downTo 0).firstOrNull { buffer[it] != 0.toShort() }
        if (sound != null) audible = true
        synchronized(window) {
          if (stopped) return
          window.append(buffer, count)
          if (sound != null) lastSound = capturedSamples + sound
          capturedSamples += count
        }
        samples += count
        val steps = samples / SAMPLES_PER_STEP
        while (reported < steps) {
          reported++
          onHeard((reported * HEARD_STEP_MS).toInt(), audible)
        }
      }
    } catch (_: Exception) {
      // Projection revocation or a device disconnect may make AudioRecord.read throw.
      // The controller still needs the capture-failed event to finish its session.
    } finally {
      audio.release()
    }
    if (!stopped) onCaptureFailed()
  }

  companion object {
    /** How often the session says how much it has heard: the schedule's resolution. */
    const val HEARD_STEP_MS = 250
    /** The most audio an ask can cover: ShazamIO warns Shazam returns no matches at 15 seconds. */
    private const val HELD_MS = 14_000
    private const val SAMPLE_RATE = 16_000
    private const val SAMPLES_PER_MS = SAMPLE_RATE / 1000
    private const val SAMPLES_PER_STEP = SAMPLE_RATE * HEARD_STEP_MS / 1000L
    /** 100 ms of audio per read. */
    private const val BUFFER = SAMPLE_RATE / 10
  }
}
