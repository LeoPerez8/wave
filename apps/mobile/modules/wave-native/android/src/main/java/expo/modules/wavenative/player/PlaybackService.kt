package expo.modules.wavenative.player

import expo.modules.wavenative.locale.NativeText
import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.car.app.connection.CarConnection
import androidx.core.content.ContextCompat
import androidx.lifecycle.LiveData
import androidx.lifecycle.Observer
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import expo.modules.wavenative.launcher.LauncherIconSwitcher
import expo.modules.wavenative.log.WaveLog
import expo.modules.wavenative.net.AndroidConnectivity
import expo.modules.wavenative.recognize.RecognizeFavoriteService
import expo.modules.wavenative.recognize.RecognizeNotifications
import expo.modules.wavenative.recognize.RecognizePlayForeground
import expo.modules.wavenative.yt.YtAudioCache
import expo.modules.wavenative.yt.AndroidYtClient
import expo.modules.wavenative.yt.YtDataSource
import expo.modules.wavenative.yt.YtMedia
import expo.modules.wavenative.yt.YtStreamFailure

/**
 * Hosts the player. Media3 provides the media notification, lock-screen and
 * Bluetooth/headset controls through the session, and the player handles
 * audio focus and pauses when headphones disconnect (becoming noisy). The
 * notification shows Wave's two waves in the chosen primary
 * ([WaveNotificationProvider]).
 *
 * It is a media library service so Android Auto can browse Wave: the root is
 * answered here, and other browse requests go to JS over [AutoLibrary.bridge],
 * starting the JS runtime headless first when Wave isn't running ([JsRuntime]).
 * A page JS answers only after Auto gave up on it is reloaded in Auto
 * ([AutoLibrary.onChildrenRecovered]). Auto's play requests
 * go to JS too, whose queue engine answers with the items to play
 * ([SessionCallback.onSetMediaItems]).
 *
 * The player's state is kept on disk ([ResumeStore]), so after Wave's process
 * died, Auto and the system media controls can resume the last queue before
 * JS is up ([SessionCallback.onPlaybackResumption]).
 *
 * While Auto is connected and its Lyrics toggle is on, the session's title and
 * artist show the lyrics JS sends ([AutoLyrics], [LyricsTextPlayer]).
 *
 * With Crossfade on, the next song opens on a second player ahead of the
 * overlap; at the handoff that player becomes the session's, and the one it
 * replaces fades the outgoing song out ([Crossfade], [promoteNext]).
 */
class PlaybackService : MediaLibraryService() {
  private var session: MediaLibrarySession? = null

  /** Controllers browsing the library (Auto); JS is kept running while there are any. */
  private val browsers = mutableSetOf<MediaSession.ControllerInfo>()
  /** Built in [onCreate]: a Service has no context while its fields are built (#2571). */
  private lateinit var partyHost: expo.modules.wavenative.party.PartyHost
  private var exoPlayer: ExoPlayer? = null
  private val main = Handler(Looper.getMainLooper())

  /** Answers a song that ended paused for a crossfade: its pause runs, or playback goes on. */
  private val songEndListener = object : Player.Listener {
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      noteLoading()
      if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) {
        silencePause.goingOnByItself()
        // Not armed: a crossfade asked for this stop and called it off too late.
        if (smartPauseArmed) crossfade.pausedAtEnd() else exoPlayer?.play()
      }
    }
  }

  private val runtimeLetGo: Runnable = Runnable { runtimeHold.pauseOver() }

  /** Holds Wave's JS runtime while the player plays, so the Magic Queue fills with the screen off. */
  private val runtimeHold: PlaybackRuntimeHold = PlaybackRuntimeHold(
    object : RuntimeHoldHost {
      override fun hold() {
        WaveLog.i(JsRuntime.LOG_TAG, "Playback holds the JS runtime")
        JsRuntime.ensureStarted(this@PlaybackService, PlaybackRuntimeHold.OWNER)
      }

      override fun letGo() {
        WaveLog.i(JsRuntime.LOG_TAG, "Playback let the JS runtime go")
        JsRuntime.release(PlaybackRuntimeHold.OWNER)
      }

      override fun scheduleLetGo(delayMs: Long) {
        main.removeCallbacks(runtimeLetGo)
        main.postDelayed(runtimeLetGo, delayMs)
      }

      override fun cancelLetGo() {
        main.removeCallbacks(runtimeLetGo)
      }
    },
  )

  /** Whether [player] plays, or would but for buffering: what [runtimeHold] holds the runtime for. */
  private fun playsOrWantsTo(player: Player) =
    player.playWhenReady &&
      (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING)

  private fun notePlaying(player: Player, moved: Boolean) = PlayerListening.session.update(
    player.currentMediaItem?.mediaId,
    player.isPlaying,
    moved,
    over = player.playbackState == Player.STATE_ENDED ||
      (player.playbackState == Player.STATE_IDLE && !StreamReconnectLink.waitingForConnection),
    System.currentTimeMillis(),
  )

  /**
   * Tells [runtimeHold] when the session's player starts and stops playing, [PlayerListening] for
   * how long it does, and [Repeats] of each lap.
   */
  private val runtimeListener = object : Player.Listener {
    private var repeated = false

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      repeated = reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT
    }

    override fun onEvents(player: Player, events: Player.Events) {
      val moved = events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)
      if (events.containsAny(*RUNTIME_EVENTS)) runtimeHold.update(playsOrWantsTo(player))
      notePlaying(player, moved)
      Repeats.session.update(player.currentMediaItem?.mediaId, moved, repeated, player.isPlaying)
      partyHost.onPlayback(player, events)
    }
  }

  /** When the session's player last paused or was held, for how long the app log says it lasted. */
  private var pausedAtMs: Long? = null
  private var heldAtMs: Long? = null

  /** What the session's player was playing, for the app log's pause lines. */
  private fun songOf(player: Player): PauseLog.Song? =
    player.currentMediaItem?.let { PauseLog.Song(streams(it), player.currentPosition, player.duration) }

  /** Writes why the session's player paused, was held or ran out, and who played it again ([PauseLog]). */
  private val pauseListener = object : Player.Listener {
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      val player = exoPlayer ?: return
      val now = SystemClock.elapsedRealtime()
      val by = PauseLog.causes.take(now)
      if (!playWhenReady && crossfade.inPause) return
      if (!playWhenReady) {
        pausedAtMs = now
        WaveLog.i(PauseLog.LOG_TAG, PauseLog.pausedLine(reason, by, songOf(player)))
      } else {
        val since = pausedAtMs ?: return
        pausedAtMs = null
        WaveLog.i(PauseLog.LOG_TAG, PauseLog.playedLine(reason, by, now - since))
      }
    }

    override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) {
      val player = exoPlayer ?: return
      val now = SystemClock.elapsedRealtime()
      if (PauseLog.logsHold(playbackSuppressionReason)) {
        if (heldAtMs == null) heldAtMs = now
        WaveLog.i(PauseLog.LOG_TAG, PauseLog.heldLine(playbackSuppressionReason, songOf(player)))
      } else {
        val since = heldAtMs ?: return
        heldAtMs = null
        WaveLog.i(PauseLog.LOG_TAG, PauseLog.releasedLine(now - since))
      }
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      val player = exoPlayer ?: return
      if (playbackState == Player.STATE_ENDED) WaveLog.i(PauseLog.LOG_TAG, PauseLog.endedLine(songOf(player)))
    }
  }

  /** Keeps the resume snapshot up to date with the player. */
  private val resumeListener = object : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      if (events.contains(Player.EVENT_TIMELINE_CHANGED)) {
        ResumeStore.savePlayer(player, withItems = true)
      } else if (events.containsAny(*RESUME_EVENTS)) {
        ResumeStore.savePlayer(player, withItems = false)
      }
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      main.removeCallbacks(resumePositionSave)
      if (isPlaying) main.postDelayed(resumePositionSave, RESUME_SAVE_INTERVAL_MS)
    }
  }

  /** Whether playback paused because a YT Music song couldn't stream; moving on plays again. */
  private var pausedOnStreamFailure = false

  /** The entry that was playing when its stream failed, until something plays, moves on or the owner pauses: its file goes on by itself ([playReplaced]). */
  private var stoppedEntry: String? = null

  private fun playReplaced(failedKey: String) {
    if (stoppedEntry != failedKey) return
    stoppedEntry = null
    // The pause let audio focus go, so an app that plays since keeps it.
    if (otherAudioPlaying()) return
    playByItself()
  }

  /** Plays with nobody asking for it, which the volume at 0 still pauses ([SilencePause]). */
  private fun playByItself() {
    val player = exoPlayer ?: return
    if (!player.playWhenReady) silencePause.goingOnByItself()
    player.play()
  }

  private val silenceCheck: Runnable = Runnable { silencePause.check() }

  /** Pauses while the media volume is at 0, and plays on when it rises in time. */
  private val silencePause: SilencePause = SilencePause(
    object : SilencePauseHost {
      private val audio by lazy { getSystemService(AudioManager::class.java) }

      override val nowMs get() = SystemClock.elapsedRealtime()
      override val playing get() = exoPlayer?.isPlaying == true
      override val key get() = exoPlayer?.currentMediaItem?.mediaId
      override val silent
        get() = !audio.isVolumeFixed && audio.getStreamVolume(AudioManager.STREAM_MUSIC) == 0
      override val outputs
        get() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
          .filter { StreamReconnectPolicy.privateOutput(it.type) }
          .map { it.id }.toSet()
      override val otherAudio get() = otherAudioPlaying()

      override fun pause() {
        PauseLog.causes.note("Wave: the media volume is at 0", nowMs)
        exoPlayer?.pause()
      }

      override fun resume() {
        PauseLog.causes.note("Wave: the media volume rose", nowMs)
        exoPlayer?.play()
      }

      override fun schedule(delayMs: Long?) {
        main.removeCallbacks(silenceCheck)
        if (delayMs != null) main.postDelayed(silenceCheck, delayMs)
      }

      override fun gaveUp() {
        WaveLog.i(PauseLog.LOG_TAG, "Stays paused: no longer waiting for the media volume")
        // Swiped away, Wave leaves nothing to keep the service for.
        if (getSystemService(ActivityManager::class.java)?.appTasks?.isEmpty() == true) stopSelf()
      }
    },
  )

  private val silenceListener = object : Player.Listener {
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      if (playWhenReady) silencePause.played()
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) = silencePause.check()

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) silencePause.movedOn()
      silencePause.check()
    }
  }

  private val volumeReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = silencePause.check()
  }

  private val volumeOutputs = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = silencePause.check()

    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = silencePause.check()
  }

  /** Android has no public volume callback; Media3 follows these same system broadcasts. */
  private fun watchVolume() {
    val filter = IntentFilter().apply { VOLUME_ACTIONS.forEach(::addAction) }
    ContextCompat.registerReceiver(this, volumeReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    getSystemService(AudioManager::class.java)?.registerAudioDeviceCallback(volumeOutputs, main)
  }

  private fun unwatchVolume() {
    unregisterReceiver(volumeReceiver)
    getSystemService(AudioManager::class.java)?.unregisterAudioDeviceCallback(volumeOutputs)
    main.removeCallbacks(silenceCheck)
  }

  private var reconnectWait: ReconnectWait? = null
  /** Keeps the first deadline while preparation is trying to get this same listen going. */
  private var reconnectAttempt: ReconnectWait? = null
  private var stopConnectivity: (() -> Unit)? = null
  private var stopWaitingLine: (() -> Unit)? = null
  private val reconnectTimeout = Runnable { checkReconnectDeadline() }

  /** Wave was swiped away while this wait or its retry was on; the service outlived the task for it. */
  private var taskRemovedInWait = false

  /** While a wait lasts: unplugged headphones or a lost Bluetooth link end it ([StreamReconnectPolicy.outputLost]). */
  private var outputWatch: AudioDeviceCallback? = null

  private fun checkReconnectDeadline() {
    val result = StreamReconnectPolicy.timeout(reconnectWait ?: reconnectAttempt, SystemClock.elapsedRealtime())
    if (result.waiting == null) {
      if (reconnectAttempt != null) {
        PauseLog.causes.note("Wave: the connection didn't come back in time", SystemClock.elapsedRealtime())
        exoPlayer?.pause()
      }
      applyReconnect(result)
    } else {
      scheduleReconnectTimeout()
    }
  }

  /**
   * The paused player holds no audio focus and ignores a lost output, so the wait watches
   * the outputs itself; other apps' audio is checked when the network returns ([reconnectIfOnline]).
   * A device callback rather than ACTION_AUDIO_BECOMING_NOISY, which Android leaves out
   * while no app holds audio focus.
   */
  private fun watchOutput(waiting: Boolean) {
    if (waiting == (outputWatch != null)) return
    val audio = getSystemService(AudioManager::class.java) ?: return
    if (!waiting) {
      outputWatch?.let(audio::unregisterAudioDeviceCallback)
      outputWatch = null
      return
    }
    val watch = object : AudioDeviceCallback() {
      override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
        val outputs = removed.filter { it.isSink }.map { it.type }
        if (reconnectWait != null && StreamReconnectPolicy.outputGone(outputs)) {
          applyReconnect(StreamReconnectPolicy.outputLost(reconnectWait))
        }
      }
    }
    audio.registerAudioDeviceCallback(watch, main)
    outputWatch = watch
  }

  /** A wait that gave up after Wave was swiped away leaves nothing to keep the service for. */
  private fun stopIfLeftBehind(gaveUp: Boolean) {
    if (reconnectWait != null || reconnectAttempt != null) return
    val removed = taskRemovedInWait
    taskRemovedInWait = false
    if (!gaveUp || !removed) return
    // Wave opened again since: its screen shows the offline notice, as for any failed song.
    if (getSystemService(ActivityManager::class.java)?.appTasks?.isNotEmpty() == true) return
    PauseLog.causes.note("Wave: the connection didn't come back after Wave was swiped away", SystemClock.elapsedRealtime())
    exoPlayer?.pause()
    stopSelf()
  }

  private fun cancelReconnect() = applyReconnect(ReconnectResult(null))

  private fun scheduleReconnectTimeout() {
    main.removeCallbacks(reconnectTimeout)
    (reconnectWait ?: reconnectAttempt)?.let {
      main.postDelayed(reconnectTimeout, maxOf(0L, it.expiresAtMs - SystemClock.elapsedRealtime()))
    }
  }

  /** Resume with the queue intact, through the player's normal audio-focus path. */
  private fun applyReconnect(result: ReconnectResult) {
    reconnectWait = result.waiting
    reconnectAttempt = result.resume
    scheduleReconnectTimeout()
    result.resume?.let { resume ->
      val player = exoPlayer ?: return@let
      if (player.currentMediaItem?.mediaId == resume.key) {
        player.seekTo(player.currentMediaItemIndex, resume.positionMs)
        player.prepare()
        // The session player handles audio focus, just as for a manual play.
        playByItself()
      }
    }
    watchOutput(reconnectWait != null)
    StreamReconnectLink.setWaiting(reconnectWait != null, resuming = reconnectAttempt != null, ranOut = result.gaveUp)
    stopIfLeftBehind(result.gaveUp)
  }

  /** Wave's own player is paused or released when this is asked, so what plays now is another app's. */
  private fun otherAudioPlaying(): Boolean {
    val playing = getSystemService(AudioManager::class.java)?.activePlaybackConfigurations ?: return false
    return StreamReconnectPolicy.otherAudio(playing.map { it.audioAttributes.usage })
  }

  private fun reconnectIfOnline() {
    if (reconnectWait == null) return
    applyReconnect(StreamReconnectPolicy.connection(
      reconnectWait, exoPlayer?.currentMediaItem?.mediaId,
      AndroidConnectivity.cache(this).current.online, SystemClock.elapsedRealtime(),
      otherAudio = otherAudioPlaying(),
    ))
  }

  /**
   * Streaming: keeps Wi-Fi awake while a YT Music song plays, and pauses on
   * one that can't stream (offline, YT Music off, a song YouTube won't serve)
   * instead of sitting idle as if playing; JS shows why. Skipping on (from
   * Wave, the notification, Bluetooth) plays the next song, Library or not.
   */
  private val streamListener = object : Player.Listener {
    override fun onPlayerError(error: PlaybackException) {
      val player = exoPlayer ?: return
      val code = YtStreamFailure.codeOf(error.cause?.message)
      val previous = reconnectWait ?: reconnectAttempt
      val retried = reconnectAttempt != null
      // A failure that never waits ends the wait; on the retried song it gives the wait up.
      applyReconnect(StreamReconnectPolicy.failed(
        player.currentMediaItem?.mediaId, player.currentPosition, streams(player.currentMediaItem),
        code, player.playWhenReady, SystemClock.elapsedRealtime(), previous,
      ))
      if (code == null) return
      pausedOnStreamFailure = true
      if (player.playWhenReady) stoppedEntry = player.currentMediaItem?.mediaId
      PauseLog.causes.note("Wave: the song couldn't stream ($code)", SystemClock.elapsedRealtime())
      player.pause()
      // The network may have returned during ExoPlayer's retries, before the final error arrived.
      if (!retried) main.post { reconnectIfOnline() }
    }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      // A pressed Favorite star stays on the song it was pressed on.
      AutoModes.state.playing(mediaItem?.mediaId)
      val player = exoPlayer ?: return
      if ((reconnectWait ?: reconnectAttempt)?.key != mediaItem?.mediaId) cancelReconnect()
      noteLoading(newItem = true)
      player.setWakeMode(if (streams(mediaItem)) C.WAKE_MODE_NETWORK else C.WAKE_MODE_LOCAL)
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) stoppedEntry = null
      if (pausedOnStreamFailure && reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) {
        pausedOnStreamFailure = false
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
        player.play()
      }
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      if (isPlaying) {
        pausedOnStreamFailure = false
        stoppedEntry = null
        cancelReconnect()
      }
    }

    override fun onPlaybackStateChanged(playbackState: Int) = noteLoading()

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      // While the retry loads, the player holds audio focus again: losing it, or the output,
      // ends the retry. During the wait itself the player is paused and reports neither
      // ([watchOutput]). USER_REQUEST includes our own pause above; owner commands are
      // intercepted separately.
      if (!playWhenReady && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
        applyReconnect(StreamReconnectPolicy.outputLost(reconnectWait ?: reconnectAttempt))
      }
    }
  }

  /** Plays on past Library files that won't open, and gets the player going again after one. */
  private val unplayableFiles: UnplayableFiles = UnplayableFiles(
    object : UnplayableFilesHost {
      override val player: Player? get() = exoPlayer

      override fun streams(item: MediaItem?) = this@PlaybackService.streams(item)

      override val fadingOut: Boolean get() = crossfade.fadingOut

      override fun later(block: () -> Unit) {
        main.post(block)
      }

      override fun passingTo(key: String, failed: String?, arrived: Arrival) {
        val now = SystemClock.elapsedRealtime()
        WaveLog.i(PauseLog.LOG_TAG, "Passed over: ${exoPlayer?.playerError?.errorCodeName}")
        PassedOver.moves.mark(key, failed, arrived, now)
        CrossfadeLink.causes.notePassedOver(now)
        crossfade.passedOver(key)
      }

      override fun stopping() =
        PauseLog.causes.note("Wave: no song left in the queue opens", SystemClock.elapsedRealtime())
    },
  )

  /**
   * Builds a player: the session's, or the one a crossfade opens the next song
   * on, which becomes the session's at the handoff ([takeSession]).
   */
  @OptIn(UnstableApi::class)
  private fun buildPlayer(timed: Boolean = false): ExoPlayer {
    // Library files play from storage; YT Music songs (`yt:` items) are streamed,
    // their address resolved as the player loads them (YtDataSource), their audio
    // kept in the audio cache, which both players share (YtAudioCache).
    val dataSources = YtDataSource.Factory(
      DefaultDataSource.Factory(this, DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)),
      audioCache = { YtAudioCache.get(this) },
    ) { AndroidYtClient.get(this) }
    // Normalize Volume scales each song's samples in the sink, under the crossfade's volume.
    val gain = GainStage(
      loudnessOf = SongGains::loudnessOf,
      onSongStart = { WaveLog.i(NormalizeVolume.LOG_TAG, NormalizeVolume.logLine(it)) },
    )
    val clock = OutputClock()
    val factory = WaveRenderersFactory(this, { clock.track = it }, timed, listOf(gain, MuteStage()))
    return ExoPlayer.Builder(this, factory)
      // Keeps the Buffer setting's streamed audio ahead (StreamBuffer).
      .setLoadControl(StreamLoadControl())
      .setMediaSourceFactory(DefaultMediaSourceFactory(dataSources))
      // Only the session's player holds audio focus ([takeSession]); the other follows it.
      .setAudioAttributes(MUSIC, /* handleAudioFocus = */ false)
      .setWakeMode(C.WAKE_MODE_NONE)
      .build().also {
        clocks[it] = clock
        it.addListener(object : Player.Listener {
          override fun onIsPlayingChanged(isPlaying: Boolean) = clock.song.reset()

          override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) = clock.song.reset()
        })
      }
  }

  private val clocks = java.util.WeakHashMap<ExoPlayer, OutputClock>()

  /** The session's player's listeners, which move with the role at a crossfade's handoff. */
  private val sessionListeners: List<Player.Listener>
    get() = listOf(
      songEndListener, resumeListener, streamListener, unplayableFiles, crossfadeListener, runtimeListener,
      pauseListener, silenceListener,
    )

  /**
   * Makes [player] the session's player: audio focus, becoming noisy, the wake
   * lock and the service's listeners. [from] is the one it replaces, which
   * gives them up first, so the two never compete for audio focus.
   */
  private fun takeSession(player: ExoPlayer, from: ExoPlayer?) {
    from?.let { old ->
      sessionListeners.forEach(old::removeListener)
      old.setAudioAttributes(MUSIC, /* handleAudioFocus = */ false)
      old.setHandleAudioBecomingNoisy(false)
      old.setWakeMode(C.WAKE_MODE_NONE)
    }
    player.setAudioAttributes(MUSIC, /* handleAudioFocus = */ true)
    player.setHandleAudioBecomingNoisy(true)
    player.setWakeMode(if (streams(player.currentMediaItem)) C.WAKE_MODE_NETWORK else C.WAKE_MODE_LOCAL)
    sessionListeners.forEach(player::addListener)
    exoPlayer = player
    unplayableFiles.handedOver()
    // A crossfade's handoff gives the session a player that already plays.
    partyHost.onPlayback(player)
    runtimeHold.update(playsOrWantsTo(player))
    notePlaying(player, moved = true)
    Repeats.session.update(player.currentMediaItem?.mediaId, moved = true, repeated = false, player.isPlaying)
    // Posted, so a pause never lands in the middle of a crossfade's handoff.
    silencePause.handedOver()
    // A crossfade's handoff changes the song without a transition on this player.
    AutoModes.state.playing(player.currentMediaItem?.mediaId)
  }

  /** Whether [item] is a streamed YT Music song. */
  private fun streams(item: MediaItem?) = YtMedia.videoIdOf(item?.localConfiguration?.uri?.toString() ?: "") != null

  /** The player the media session shows ([LyricsTextPlayer] over [exoPlayer]). */
  private var shown: LyricsTextPlayer? = null

  private fun showOnSession(player: ExoPlayer): LyricsTextPlayer =
    LyricsTextPlayer(player, AutoLyrics.state::textFor) { StreamReconnectLink.waitingForConnection }
      .also { shown = it }

  /** When the session's player began buffering to play, or null while it isn't ([NetworkSignalPolicy]). */
  private var loadingSinceMs: Long? = null
  /** The network signal the notification last showed. */
  private var shownSignal = NetworkSignal.PLAYING
  private val signalRecheck = Runnable { refreshNetworkSignal() }

  /** Core's networkSignal for the playing song, as the notification shows it (Ghost wave, #1498). */
  private fun networkSignal(): NetworkSignal {
    val player = exoPlayer ?: return NetworkSignal.PLAYING
    return NetworkSignalPolicy.signal(
      StreamReconnectLink.waitingForConnection,
      loadingSinceMs,
      YtStreamFailure.codeOf(player.playerError?.cause?.message) == "ytOffline",
      StreamReconnectLink.waitRanOut,
      AndroidConnectivity.cache(this).current.online,
      SystemClock.elapsedRealtime(),
    )
  }

  /** Notes whether the session's player is loading to play; another song starts its own time. */
  private fun noteLoading(newItem: Boolean = false) {
    val player = exoPlayer ?: return
    val loading = player.playbackState == Player.STATE_BUFFERING && player.playWhenReady
    loadingSinceMs = if (!loading) null else (if (newItem) null else loadingSinceMs) ?: SystemClock.elapsedRealtime()
    refreshNetworkSignal()
  }

  /** Brings the notification's sub text up to date, and looks again when the grace before Slow ends. */
  private fun refreshNetworkSignal() {
    main.removeCallbacks(signalRecheck)
    val signal = networkSignal()
    if (signal != shownSignal) {
      shownSignal = signal
      // Before the session is built there is no notification to update.
      if (session != null) triggerNotificationUpdate()
    }
    val player = exoPlayer ?: return
    NetworkSignalPolicy.recheckInMs(
      StreamReconnectLink.waitingForConnection, loadingSinceMs,
      YtStreamFailure.codeOf(player.playerError?.cause?.message) == "ytOffline",
      SystemClock.elapsedRealtime(),
    )?.let { main.postDelayed(signalRecheck, it) }
  }

  /** "No internet" or "Slow connection" under the notification's app name, while it applies. */
  private fun networkSubText(): String? = NetworkSignalPolicy.subTextKey(networkSignal())?.let(NativeText::get)

  /**
   * A crossfade's handoff: the second player, already playing the next song,
   * becomes the session's player with no seek. It gets the rest of the queue
   * around its song (inserting around the playing item doesn't interrupt it),
   * the repeat mode, audio focus and the listeners; the media session, and so
   * the notification, Auto and Wave's own controller, switch to it. The player it replaces keeps only the
   * outgoing song, so it stops at its end, and becomes the second player.
   */
  private fun promoteNext(): ExoPlayer? {
    val old = exoPlayer ?: return null
    val incoming = secondPlayer ?: return null
    val next = old.nextMediaItemIndex
    if (next == C.INDEX_UNSET) return null
    val count = old.mediaItemCount
    incoming.addMediaItems(0, (0 until next).map(old::getMediaItemAt))
    incoming.addMediaItems((next + 1 until count).map(old::getMediaItemAt))
    incoming.repeatMode = old.repeatMode
    incoming.shuffleModeEnabled = old.shuffleModeEnabled
    incoming.pauseAtEndOfMediaItems = old.pauseAtEndOfMediaItems
    takeSession(incoming, from = old)
    // This handoff bypasses the session listener's onMediaItemTransition.
    BeatWindows.clear()
    val current = old.currentMediaItemIndex
    old.repeatMode = Player.REPEAT_MODE_OFF
    old.removeMediaItems(current + 1, count)
    old.removeMediaItems(0, current)
    secondPlayer = old
    incoming.currentMediaItem?.mediaId?.let { CrossfadeLink.handoff.mark(it, SystemClock.elapsedRealtime()) }
    session?.player = showOnSession(incoming)
    ResumeStore.savePlayer(incoming, withItems = true)
    main.removeCallbacks(resumePositionSave)
    main.postDelayed(resumePositionSave, RESUME_SAVE_INTERVAL_MS)
    return old
  }

  /**
   * The player [player] gives each time, as [Crossfade] drives it: a fixed
   * one, or whichever is the session's (a handoff changes it). With none, it
   * stands still and silent.
   */
  private fun deckOf(player: () -> ExoPlayer?): CrossfadeDeck =
    object : CrossfadeDeck {
      override val output get() = clocks[player()]?.sample()
      override fun adjustSpeed(speed: Float) {
        player()?.setPlaybackSpeed(speed)
        clocks[player()]?.song?.reset()
      }
      override val positionMs: Long
        get() {
          val playing = player() ?: return 0L
          val clock = clocks[playing]
          return clock?.song?.at(playing.currentPosition, clock.sample()?.elapsedMs, SystemClock.elapsedRealtime(), playing.isPlaying)
            ?: playing.currentPosition
        }
      override val isPlaying get() = player()?.isPlaying == true
      override val ended get() = player()?.playbackState == Player.STATE_ENDED
      override val ready get() = player()?.playbackState == Player.STATE_READY
      override val buffering get() = player()?.playbackState == Player.STATE_BUFFERING

      override fun setVolume(volume: Float) {
        player()?.volume = volume
      }

      override fun setPlaying(playing: Boolean) {
        player()?.playWhenReady = playing
      }
    }

  /**
   * A crossfade's second player: the next song's, waiting for the handoff,
   * then the outgoing song's as it fades out; null otherwise.
   */
  private var secondPlayer: ExoPlayer? = null

  private var smartPauseArmed = false

  private fun cancelSmartPause() {
    crossfade.cancelPause()
    scheduleCrossfade()
  }

  private val crossfade: Crossfade = Crossfade(
    object : CrossfadeHost {
      // Whichever player is the session's: a handoff changes it.
      override val main: CrossfadeDeck = deckOf { exoPlayer }

      override val mainDurationMs: Long?
        get() = exoPlayer?.duration?.takeIf { it != C.TIME_UNSET && it > 0 }

      override val mainWantsToPlay: Boolean
        get() = exoPlayer?.let {
          it.playWhenReady && it.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE
        } == true

      override val mainPlayWhenReady: Boolean
        get() = exoPlayer?.playWhenReady == true

      override val mainPausedForSearch: Boolean
        get() = CrossfadeLink.pausedForSearch

      override val movesOnNaturally: Boolean
        get() {
          val player = exoPlayer ?: return false
          val next = player.nextMediaItemIndex
          return player.repeatMode != Player.REPEAT_MODE_ONE &&
            next != C.INDEX_UNSET && next != player.currentMediaItemIndex
        }

      override var pauseAtEnd: Boolean
        get() = smartPauseArmed
        set(value) {
          if (value == smartPauseArmed) return
          smartPauseArmed = value
          exoPlayer?.pauseAtEndOfMediaItems = value
        }

      override val currentKey: String?
        get() = exoPlayer?.currentMediaItem?.mediaId

      override val nextKey: String?
        get() {
          val player = exoPlayer ?: return null
          val next = player.nextMediaItemIndex
          return if (next == C.INDEX_UNSET) null else player.getMediaItemAt(next).mediaId
        }

      // A window keeps its uid until its item is taken out, a new cover included.
      override val nextLoaded: Any?
        get() {
          val player = exoPlayer ?: return null
          val next = player.nextMediaItemIndex
          return if (next == C.INDEX_UNSET) null else player.currentTimeline.getWindow(next, Timeline.Window()).uid
        }

      // Preloads the next playlist item on the session's player too, so a song
      // change without an overlap stays gapless: a YT Music song's address is
      // resolved (YtDataSource) and its start buffered. Off again once the
      // player moves (crossfadeListener).
      @OptIn(UnstableApi::class)
      override fun prefetchNext() {
        exoPlayer?.preloadConfiguration = ExoPlayer.PreloadConfiguration(Util.msToUs(PRELOAD_MS))
      }

      override fun prepareBeats() {
        exoPlayer?.let(BeatWindows::prepare)
      }

      override val nowMs: Long
        get() = SystemClock.elapsedRealtime()

      override val nextSearching: Boolean
        get() = searchingNext()

      override fun outcome(outcome: CrossfadeOutcome) {
        WaveLog.i(CROSSFADE_LOG_TAG, CrossfadeLog.line(outcome, deckState(exoPlayer), deckState(secondPlayer)))
      }

      override fun transition(duration: Long, beats: Int): TransitionPlan {
        val player = exoPlayer
        val index = player?.nextMediaItemIndex ?: C.INDEX_UNSET
        if (player != null && index != C.INDEX_UNSET && BeatWindows.matches(player.currentMediaItem, player.getMediaItemAt(index))) {
          return smartTransition(duration, beats, BeatWindows.tail, BeatWindows.head)
        }
        return smartTransition(duration, beats)
      }

      override fun openNext(fromMs: Long): CrossfadeDeck {
        closeSecond()
        val player = exoPlayer
        val next = player?.nextMediaItemIndex ?: C.INDEX_UNSET
        val incoming = buildPlayer(timed = CrossfadeLink.smartBeats != null)
        if (player != null && next != C.INDEX_UNSET) {
          if (fromMs > 0) incoming.setSeekParameters(androidx.media3.exoplayer.SeekParameters.EXACT)
          incoming.setMediaItem(player.getMediaItemAt(next), fromMs)
        }
        incoming.volume = 0f
        incoming.playWhenReady = false
        incoming.prepare()
        secondPlayer = incoming
        return deckOf { incoming }
      }

      override fun promote(): CrossfadeDeck? = promoteNext()?.let { old -> deckOf { old } }

      override fun closeSecond() {
        secondPlayer?.release()
        secondPlayer = null
      }

      override fun fadeStarted(lengthMs: Long, beatInMs: Double?, periodMs: Double?) {
        CrossfadeLink.onFadeStarted?.invoke(
          CrossfadeStart(currentKey, CrossfadeLink.handoff.fade, SystemClock.uptimeMillis(), lengthMs, beatInMs, periodMs),
        )
      }

      override fun fadeEnded(key: String?) {
        CrossfadeLink.onFadeEnded?.invoke(key, CrossfadeLink.handoff.fade, System.currentTimeMillis())
        unplayableFiles.fadeEnded()
      }
    },
  )

  /** A player's state for a crossfade line in the app log. */
  private fun deckState(player: Player?): CrossfadeLog.DeckState? =
    player?.let {
      CrossfadeLog.DeckState(it.currentPosition, it.playbackState, it.playWhenReady, it.isPlaying, it.playbackSuppressionReason)
    }

  /**
   * How the app log names [controller], when it moves or seeks the player:
   * null for Wave's own (JS names its moves itself, [CrossfadeLink.causes]).
   */
  private fun describeController(session: MediaSession, controller: MediaSession.ControllerInfo): String? =
    when {
      session.isMediaNotificationController(controller) -> "the notification"
      session.isAutoCompanionController(controller) || session.isAutomotiveController(controller) -> "Android Auto"
      controller.packageName == packageName -> null
      else -> controller.packageName
    }

  private val crossfadeTick: Runnable = Runnable { scheduleCrossfade(crossfade.tick()) }

  /** Whether JS is still searching the song after the one playing (`CrossfadeLink.searchingAfter`). */
  private fun searchingNext(): Boolean {
    val after = CrossfadeLink.searchingAfter ?: return false
    return after == exoPlayer?.currentMediaItem?.mediaId
  }

  /** Runs the crossfade's next tick after [delayMs] (null: none until playback changes). */
  private fun scheduleCrossfade(delayMs: Long? = 0L) {
    main.removeCallbacks(crossfadeTick)
    if (delayMs != null) main.postDelayed(crossfadeTick, delayMs)
  }

  /**
   * Hands the crossfade play and pause, and every move of the player: one to
   * another song than the one being faded into (skip, previous, picking a
   * song, the next song replaced), a seek or an error switches at once, while
   * the crossfade's own move and queue syncs around it don't. Ticks are
   * posted, never run inside a listener, so the crossfade's own move is
   * reported before the next tick.
   */
  private val crossfadeListener = object : Player.Listener {
    override fun onRepeatModeChanged(repeatMode: Int) {
      scheduleCrossfade()
    }

    override fun onTimelineChanged(timeline: Timeline, reason: Int) {
      if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) scheduleCrossfade()
    }

    @OptIn(UnstableApi::class)
    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      // The song after this one is preloaded only once this one nears its overlap; a queue sync
      // reporting the same song again keeps a preload already asked for.
      val restarted = reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT
      val cause = CrossfadeLink.causes.move(reason, SystemClock.elapsedRealtime())
      if (crossfade.moved(mediaItem?.mediaId, restarted, cause)) {
        BeatWindows.clear()
        exoPlayer?.preloadConfiguration = ExoPlayer.PreloadConfiguration.DEFAULT
      }
      scheduleCrossfade()
    }

    override fun onPositionDiscontinuity(
      oldPosition: Player.PositionInfo,
      newPosition: Player.PositionInfo,
      reason: Int,
    ) {
      val within = PlayerEvents.isSeekWithinItem(reason, oldPosition.mediaItem?.mediaId, newPosition.mediaItem?.mediaId)
      if (within) crossfade.interrupt(CrossfadeEnd.Seek, CrossfadeLink.causes.seek(SystemClock.elapsedRealtime()))
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      if (playWhenReady) CrossfadeLink.pausedForSearch = false
      crossfade.onPlayingChanged()
      scheduleCrossfade()
    }

    override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) {
      crossfade.onPlayingChanged()
      scheduleCrossfade()
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      scheduleCrossfade()
    }

    override fun onPlayerError(error: PlaybackException) {
      // The song fading out plays on while the queue passes over the one that failed.
      if (crossfade.fadingOut && unplayableFiles.passesOver(error)) return
      crossfade.interrupt(CrossfadeEnd.Error)
    }
  }

  /** Brings the snapshot's position up to date while playing, should the process die. */
  private val resumePositionSave: Runnable = object : Runnable {
    override fun run() {
      val player = exoPlayer ?: return
      ResumeStore.savePlayer(player, withItems = false)
      if (player.isPlaying) main.postDelayed(this, RESUME_SAVE_INTERVAL_MS)
    }
  }

  @OptIn(UnstableApi::class)
  override fun onCreate() {
    super.onCreate()
    partyHost = expo.modules.wavenative.party.PartyHost(this) { exoPlayer }
    expo.modules.wavenative.party.PartyHost.current = partyHost
    ActiveWaveAudio.count = { listOf(exoPlayer, secondPlayer).count { it?.isPlaying == true } }
    ResumeStore.init(this)
    // The stored Buffer setting and Normalize Volume switch, before JS (if any) sends them again.
    StreamBuffer.init(this)
    NormalizeVolume.init(this)
    val player = buildPlayer()
    takeSession(player, from = null)
    watchVolume()
    StreamReconnectLink.onOwnerCommand = { moving ->
      silencePause.ownerCommand()
      if (crossfade.inPause) {
        cancelSmartPause()
        if (moving) exoPlayer?.play()
      }
      if (!moving) {
        pausedOnStreamFailure = false
        stoppedEntry = null
        unplayableFiles.ownerPlayedOrPaused()
      }
      cancelReconnect()
    }
    StreamReconnectLink.onPaused = silencePause::paused
    StreamReconnectLink.onReplaced = ::playReplaced
    StreamReconnectLink.onCheck = ::checkReconnectDeadline
    stopWaitingLine = StreamReconnectLink.listen { _ ->
      shown?.refresh()
      refreshNetworkSignal()
    }
    stopConnectivity = AndroidConnectivity.cache(this).listen {
      main.post {
        reconnectIfOnline()
        refreshNetworkSignal()
      }
    }
    CrossfadeLink.init(this)
    crossfade.overlapMs = CrossfadeLink.overlapMs
    crossfade.smartBeats = CrossfadeLink.smartBeats
    CrossfadeLink.onOverlapChanged = { overlapMs ->
      crossfade.overlapMs = overlapMs
      crossfade.smartBeats = CrossfadeLink.smartBeats
      if (crossfade.smartBeats == null) BeatWindows.clear()
      scheduleCrossfade()
    }
    CrossfadeLink.fadePlaying = { crossfade.fadePlaying }
    NotificationAccent.init(this)
    setMediaNotificationProvider(WaveNotificationProvider(this, ::networkSubText))
    stopAccent = NotificationAccent.state.listen { triggerNotificationUpdate() }
    AutoLyrics.state.init(PreferencesLyricsToggleStore(this))
    session = MediaLibrarySession.Builder(this, showOnSession(player), SessionCallback())
      .setBitmapLoader(
        CacheBitmapLoader(DataSourceBitmapLoader.Builder(this).setMaximumOutputDimension(640).build()),
      )
      .apply { openAppIntent()?.let(::setSessionActivity) }
      .build()
    expo.modules.wavenative.locale.NativeLanguage.init(this)
    stopLanguage = NativeText.listen {
      shown?.refresh()
      showModes(AutoModes.state.shown)
      triggerNotificationUpdate()
      for (parent in languageParents.toList()) session?.notifyChildrenChanged(parent, Int.MAX_VALUE, null)
    }
    showModes(AutoModes.state.shown)
    var savedModes = AutoModes.state.current
    stopModes = AutoModes.state.listen { modes ->
      showModes(modes)
      // Repeat All on a long queue leaves the player's repeat off, so no player event saves it.
      if (modes.shuffle != savedModes.shuffle || modes.repeat != savedModes.repeat) {
        exoPlayer?.let { ResumeStore.savePlayer(it, withItems = false) }
      }
      savedModes = modes
    }
    stopLyrics = AutoLyrics.state.listen {
      shown?.refresh()
      showModes(AutoModes.state.shown)
    }
    carConnection = CarConnection(this).type.also { it.observeForever(carConnectionObserver) }
    AutoLibrary.onChildrenRecovered = { parentId ->
      // The count is unknown here; Auto asks for the pages again.
      main.post { session?.notifyChildrenChanged(parentId, Int.MAX_VALUE, null) }
    }
  }

  private val languageParents = mutableSetOf("root", "tab/home", "tab/playlists", "tab/albums", "tab/artists")
  private var stopLanguage: (() -> Unit)? = null

  /** Stops following JS's shuffle, repeat and star ([AutoModes.state]). */
  private var stopModes: (() -> Unit)? = null

  /** Stops following the Lyrics toggle and text ([AutoLyrics.state]). */
  private var stopLyrics: (() -> Unit)? = null

  /** Whether Android Auto is connected (projected on a car's screen, or Android Automotive). */
  private var carConnection: LiveData<Int>? = null
  private val carConnectionObserver = Observer<Int> { type ->
    AutoLyrics.state.setCarConnected(type != CarConnection.CONNECTION_TYPE_NOT_CONNECTED)
    silencePause.outputChanged()
  }

  /** Stops redrawing the notification when the primary changes ([NotificationAccent.state]). */
  private var stopAccent: (() -> Unit)? = null

  /** The notification takes the primary's tone for the scheme, so a scheme change redraws it. */
  @OptIn(UnstableApi::class)
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    triggerNotificationUpdate()
  }

  /**
   * Shows the queue's shuffle and the playing song's star on the mode buttons
   * (the media notification shows these two beside the transport; Auto's player
   * screen shares them), with More from this artist and the Lyrics toggle after them.
   */
  private fun showModes(modes: PlaybackModes) {
    session?.setMediaButtonPreferences(
      AutoModesSession.buttons(modes) + MoreFromArtistSession.button +
        AutoLyricsSession.button(AutoLyrics.state.on),
    )
  }

  /**
   * The controllers that show the shuffle and Favorite buttons: Auto, and the
   * media notification, whose buttons legacy controllers (Auto on a phone) share.
   */
  private fun showsModeButtons(session: MediaSession, controller: MediaSession.ControllerInfo) =
    session.isAutoCompanionController(controller) ||
      session.isAutomotiveController(controller) ||
      session.isMediaNotificationController(controller)

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

  /** The match notification's Play taps hold the foreground until JS has played. */
  private val recognizePlay = RecognizePlayForeground()
  private val recognizePlayGiveUp = Runnable { settleRecognizePlay() }

  /** The tap settled with the placeholder perhaps still posted ([dropLeftPlaceholder]). */
  private var placeholderLeft = false

  /**
   * A Play tap on Recognize's match notification starts this service in the foreground
   * (`RecognizeFavoriteService.play`). Android allows that only around the tap, and JS may need
   * many seconds (a headless start, the match's lookup) before it plays, so the service goes
   * foreground now and hands the tap on; the media notification takes the foreground over once
   * the song plays. Every other start is Media3's.
   */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != RecognizeFavoriteService.PLAY_ACTION) {
      return super.onStartCommand(intent, flags, startId)
    }
    try {
      holdForRecognizePlay()
      RecognizeFavoriteService.forward(this, intent)
    } catch (e: IllegalStateException) {
      // ForegroundServiceStartNotAllowedException among them: the tap's play is lost.
      WaveLog.w(JsRuntime.LOG_TAG, "Recognize Play: couldn't start: $e")
      settleRecognizePlay()
    }
    return START_STICKY
  }

  @OptIn(UnstableApi::class)
  private fun holdForRecognizePlay() {
    val media = getSystemService(NotificationManager::class.java).activeNotifications.firstOrNull {
      it.id == DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID &&
        it.notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0
    }
    when (recognizePlay.tap(foreground = media != null)) {
      RecognizePlayForeground.Start.KeepCurrent -> startForeground(
        media!!.id,
        media.notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
      )
      RecognizePlayForeground.Start.Placeholder -> startForeground(
        RECOGNIZE_PLAY_NOTIFICATION,
        RecognizeNotifications.startingPlayback(this),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
      )
    }
    RecognizeFavoriteService.onSettled = ::settleRecognizePlay
    main.removeCallbacks(recognizePlayGiveUp)
    main.postDelayed(recognizePlayGiveUp, RECOGNIZE_PLAY_TIMEOUT_MS)
  }

  /**
   * Media3 leaves the foreground on any update while nothing plays yet, which would drop the
   * placeholder before JS has played. While it holds, Media3's updates wait until the player
   * buffers or plays, and then take the foreground over with the media notification.
   */
  @OptIn(UnstableApi::class)
  override fun onUpdateNotificationAsync(
    session: MediaSession,
    startInForegroundRequired: Boolean,
  ): ListenableFuture<Void?> {
    if (!recognizePlay.holding) {
      val update = super.onUpdateNotificationAsync(session, startInForegroundRequired)
      if (placeholderLeft) update.addListener(::dropLeftPlaceholder) { main.post(it) }
      return update
    }
    val state = session.player.playbackState
    if (state != Player.STATE_READY && state != Player.STATE_BUFFERING) return Futures.immediateVoidFuture()
    return super.onUpdateNotificationAsync(session, true)
  }

  /**
   * Media3 replacing the foreground's notification takes the placeholder away; leaving the
   * foreground instead would leave it posted, so it goes once it no longer holds the foreground.
   */
  private fun dropLeftPlaceholder() {
    val manager = getSystemService(NotificationManager::class.java)
    val left = manager.activeNotifications.firstOrNull { it.id == RECOGNIZE_PLAY_NOTIFICATION }
    if (left != null && left.notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0) return
    placeholderLeft = false
    manager.cancel(RECOGNIZE_PLAY_NOTIFICATION)
  }

  /** Every Play tap is answered: the placeholder goes, and the foreground too unless it plays. */
  private fun settleRecognizePlay() {
    main.removeCallbacks(recognizePlayGiveUp)
    val playing = session?.player?.let(::playsOrWantsTo) == true
    val manager = getSystemService(NotificationManager::class.java)
    when (recognizePlay.settled(playing)) {
      RecognizePlayForeground.Settle.Nothing -> return
      RecognizePlayForeground.Settle.LeaveForeground -> {
        // Only while the placeholder is what holds the foreground, never the media notification.
        val holding = manager.activeNotifications.any {
          it.id == RECOGNIZE_PLAY_NOTIFICATION && it.notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0
        }
        if (holding) stopForeground(STOP_FOREGROUND_REMOVE)
      }
      RecognizePlayForeground.Settle.ClearPlaceholder -> Unit
    }
    placeholderLeft = true
    dropLeftPlaceholder()
    // Media3's updates waited while the placeholder held.
    triggerNotificationUpdate()
  }

  /** Logs bind times for the Auto spike's measurements (docs/auto-spike.md). */
  override fun onBind(intent: Intent?): IBinder? {
    Log.i(
      JsRuntime.LOG_TAG,
      "Bound (${intent?.action}) at ${SystemClock.elapsedRealtime()} ms; " +
        "process started at ${Process.getStartElapsedRealtime()} ms",
    )
    return super.onBind(intent)
  }

  /** Starts JS (headless if needed) and keeps it running while [controller] browses. */
  private fun keepJsFor(controller: MediaSession.ControllerInfo) {
    browsers += controller
    JsRuntime.ensureStarted(this)
  }

  /** Keeps playing after Wave is swiped away; otherwise there's nothing to keep the service for. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    partyHost.end()
    val player = session?.player
    if (reconnectWait != null || reconnectAttempt != null) {
      // Stops once the wait gives up ([stopIfLeftBehind]).
      taskRemovedInWait = true
      return
    }
    // Stops once the wait for the volume gives up.
    if (silencePause.waiting) return
    if (player == null || !player.playWhenReady || player.mediaItemCount == 0 ||
      player.playbackState == Player.STATE_ENDED
    ) {
      stopSelf()
    }
  }

  override fun onDestroy() {
    if (expo.modules.wavenative.party.PartyHost.current === partyHost)
      expo.modules.wavenative.party.PartyHost.current = null
    partyHost.close()
    main.removeCallbacks(recognizePlayGiveUp)
    RecognizeFavoriteService.onSettled = null
    stopConnectivity?.invoke()
    stopConnectivity = null
    StreamReconnectLink.onOwnerCommand = null
    StreamReconnectLink.onPaused = null
    StreamReconnectLink.onReplaced = null
    StreamReconnectLink.onCheck = null
    stopWaitingLine?.invoke()
    stopWaitingLine = null
    main.removeCallbacks(signalRecheck)
    cancelReconnect()
    unwatchVolume()
    ActiveWaveAudio.count = { 0 }
    stopLanguage?.invoke()
    stopLanguage = null
    stopModes?.invoke()
    stopModes = null
    stopAccent?.invoke()
    stopAccent = null
    stopLyrics?.invoke()
    stopLyrics = null
    carConnection?.removeObserver(carConnectionObserver)
    carConnection = null
    AutoLyrics.state.setCarConnected(false)
    AutoLibrary.onChildrenRecovered = null
    browsers.clear()
    JsRuntime.release()
    JsRuntime.release(RESUME_JS_OWNER)
    runtimeHold.stop()
    main.removeCallbacks(resumePositionSave)
    main.removeCallbacks(crossfadeTick)
    BeatWindows.clear()
    CrossfadeLink.onOverlapChanged = null
    CrossfadeLink.fadePlaying = null
    crossfade.interrupt(CrossfadeEnd.Stopped)
    exoPlayer?.let { ResumeStore.savePlayer(it, withItems = false) }
    exoPlayer = null
    session?.run {
      player.release()
      release()
    }
    session = null
    super.onDestroy()
  }

  /**
   * Tapping the notification opens Wave. It points at MainActivity rather than
   * the launcher icon's alias, which a theme change can turn off.
   */
  private fun openAppIntent(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    launch.component?.let { launch.component = LauncherIconSwitcher.launchTarget(packageManager, it) }
    return PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }

  @OptIn(UnstableApi::class)
  private inner class SessionCallback : MediaLibrarySession.Callback {
    /**
     * Auto gets the default library commands, and its connection starts JS
     * right away, ahead of its first browse request. Any other controller (a
     * watch, another app's media controls) gets at least [RemoteControls]'
     * transport commands, and its first connection writes a line to the app log.
     */
    override fun onConnect(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
    ): MediaSession.ConnectionResult {
      val result = MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
      if (controller.packageName == packageName) {
        result.setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS)
      } else if (session.isAutoCompanionController(controller) || session.isAutomotiveController(controller)) {
        Log.i(JsRuntime.LOG_TAG, "Auto connected at ${SystemClock.elapsedRealtime()} ms")
        keepJsFor(controller)
      }
      // Shuffle and repeat are custom commands for JS's queue engine; the player's own stay unused.
      if (showsModeButtons(session, controller)) {
        result
          .setAvailableSessionCommands(
            AutoLyricsSession.withCommand(MoreFromArtistSession.withCommand(AutoModesSession.sessionCommands)),
          )
          .setAvailablePlayerCommands(AutoModesSession.playerCommands)
      } else if (controller.packageName != packageName) {
        // A watch or another app's media controls: Next, Previous and play/pause even when Media3 can't verify it.
        val commands =
          if (controller.isTrusted) {
            MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS
          } else {
            RemoteControls.untrustedPlayerCommands.also(result::setAvailablePlayerCommands)
          }
        if (RemoteControls.firstConnection(controller.packageName)) {
          val legacy = controller.controllerVersion == MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION
          WaveLog.i(
            RemoteControls.LOG_TAG,
            RemoteControls.connectedLine(controller.packageName, legacy, controller.isTrusted, commands::contains),
          )
        }
      }
      return result.build()
    }

    /**
     * Notes who moves or seeks the player, for the app log's crossfade lines:
     * the notification, Android Auto, the system's media controls. Changes nothing.
     * Deprecated, but still asked before each controller's command in Media3
     * 1.11; nothing else names the controller before the player moves.
     */
    @Suppress("OVERRIDE_DEPRECATION", "DEPRECATION")
    override fun onPlayerCommandRequest(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      playerCommand: Int,
    ): Int {
      val from = describeController(session, controller)
      if (playerCommand == Player.COMMAND_PLAY_PAUSE || playerCommand == Player.COMMAND_STOP) {
        StreamReconnectLink.onOwnerCommand?.invoke(false)
        if (from != null) PauseLog.causes.noteUnlessFresh(from, SystemClock.elapsedRealtime())
      } else if (playerCommand in MOVING_COMMANDS && playerCommand != Player.COMMAND_CHANGE_MEDIA_ITEMS) {
        StreamReconnectLink.onOwnerCommand?.invoke(true)
      }
      if (playerCommand in MOVING_COMMANDS && from != null) CrossfadeLink.causes.noteSession(from, SystemClock.elapsedRealtime())
      // Play or pause from anywhere but the app: no longer the app's pause for a search.
      if (playerCommand == Player.COMMAND_PLAY_PAUSE && from != null) {
        CrossfadeLink.pausedForSearch = false
        silencePause.paused(forSearch = false)
      }
      return super.onPlayerCommandRequest(session, controller, playerCommand)
    }

    /** Notes a media button (a headset, the notification's buttons) the same way; the session handles it as before. */
    override fun onMediaButtonEvent(
      session: MediaSession,
      controllerInfo: MediaSession.ControllerInfo,
      intent: Intent,
    ): Boolean {
      val from = describeController(session, controllerInfo) ?: controllerInfo.packageName
      CrossfadeLink.causes.noteMediaButton(from, SystemClock.elapsedRealtime())
      @Suppress("DEPRECATION")
      val key = intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)?.keyCode
      if (key in PLAY_PAUSE_KEYS || key == KeyEvent.KEYCODE_MEDIA_STOP) {
        StreamReconnectLink.onOwnerCommand?.invoke(false)
        PauseLog.causes.note("a media button from $from", SystemClock.elapsedRealtime())
      } else if (key == KeyEvent.KEYCODE_MEDIA_NEXT || key == KeyEvent.KEYCODE_MEDIA_PREVIOUS) {
        StreamReconnectLink.onOwnerCommand?.invoke(true)
      }
      if (key in PLAY_PAUSE_KEYS) {
        CrossfadeLink.pausedForSearch = false
        silencePause.paused(forSearch = false)
      }
      return super.onMediaButtonEvent(session, controllerInfo, intent)
    }

    override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
      if (browsers.remove(controller) && browsers.isEmpty()) JsRuntime.release()
    }

    override fun onGetLibraryRoot(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<MediaItem>> {
      Log.i(JsRuntime.LOG_TAG, "Root requested at ${SystemClock.elapsedRealtime()} ms by ${browser.packageName}")
      keepJsFor(browser)
      return AutoLibrary.root(params)
    }

    /**
     * Accepts every subscription without asking JS (the default asks [onGetItem]):
     * a subscription failing on a cold start would stop
     * [AutoLibrary.onChildrenRecovered] from reaching Auto.
     */
    override fun onSubscribe(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      parentId: String,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<Void>> {
      languageParents += parentId
      keepJsFor(browser)
      return Futures.immediateFuture(LibraryResult.ofVoid(params))
    }

    override fun onGetChildren(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      parentId: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?,
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
      languageParents += parentId
      keepJsFor(browser)
      return AutoLibrary.children(parentId, page, pageSize, params)
    }

    override fun onGetItem(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      mediaId: String,
    ): ListenableFuture<LibraryResult<MediaItem>> {
      keepJsFor(browser)
      return AutoLibrary.item(mediaId)
    }

    /**
     * Wave's own controller sets items it built itself (see [onAddMediaItems]).
     * Anything else (Auto playing a node of the browse tree) names a media ID:
     * JS starts that queue through its queue engine and answers with the
     * player items. A request JS can't serve sends Auto its message and
     * changes nothing.
     */
    override fun onSetMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>,
      startIndex: Int,
      startPositionMs: Long,
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      if (controller.packageName == packageName) {
        return super.onSetMediaItems(mediaSession, controller, mediaItems, startIndex, startPositionMs)
      }
      val requested = mediaItems.getOrNull(startIndex) ?: mediaItems.firstOrNull()
        ?: return Futures.immediateFailedFuture(AutoPlayException(NativeText.get("nothingToPlay")))
      keepJsFor(controller)
      // JS may search the song first, longer than a note waits: the move its answer makes keeps
      // the controller's name in the app log's crossfade lines.
      val cause = CrossfadeLink.causes.held(SystemClock.elapsedRealtime())
      val answer = Futures.transform(
        AutoLibrary.play(requested.mediaId),
        { items -> items.also { CrossfadeLink.causes.noteAgain(cause, SystemClock.elapsedRealtime()) } },
        mainExecutor,
      )
      return answer.alsoReportFailure(mediaSession, controller, "play ${requested.mediaId}")
    }

    /**
     * Sends [controller] the message of a failed play or add request, so Auto
     * shows it; the session itself changes nothing.
     */
    private fun <T> ListenableFuture<T>.alsoReportFailure(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      what: String,
    ): ListenableFuture<T> {
      Futures.addCallback(
        this,
        object : FutureCallback<T> {
          override fun onSuccess(result: T) = Unit

          override fun onFailure(error: Throwable) {
            WaveLog.w(JsRuntime.LOG_TAG, "Couldn't $what", error)
            mediaSession.sendError(
              controller,
              SessionError(SessionError.ERROR_UNKNOWN, error.message ?: AutoBridge.STILL_LOADING),
            )
          }
        },
        mainExecutor,
      )
      return this
    }

    override fun onCustomCommand(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      customCommand: SessionCommand,
      args: Bundle,
    ): ListenableFuture<SessionResult> {
      // The Lyrics toggle: JS hears of it and sends the lyrics while it's on.
      if (customCommand.customAction == AutoLyrics.TOGGLE_ACTION) {
        AutoLyrics.state.toggle()
        return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
      }
      // A shuffle or Favorite button: JS changes the mode or the star and reports it back.
      // More from this artist: JS's queue engine adds the songs.
      val action = customCommand.customAction
      (AutoModes.request(action) ?: MoreFromArtist.request(action))?.let { request ->
        if (session.isAutoCompanionController(controller) || session.isAutomotiveController(controller)) {
          keepJsFor(controller)
        }
        val answer = AutoLibrary.command(request)
        if (action == AutoModes.FAVORITE_ACTION) {
          // The star flips now. JS's report of the toggled star is posted to the main thread
          // before its answer, so posting the answer there too keeps the two in order.
          val press = AutoModes.state.pressStar()
          answer.addListener({ AutoModes.state.starAnswered(press) }, mainExecutor)
        }
        return answer
      }
      return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
    }

    /**
     * Resumes the last queue from the snapshot ([ResumeStore]) when a
     * controller asks to play with nothing loaded: Auto or the system media
     * controls after Wave's process died, before JS is up. The queue JS saved
     * with it is kept for JS to adopt, and a resume that plays starts JS to do
     * so whoever asked: the snapshot may hold only a window of the queue, and
     * only JS moves it on (see [QueueSnapshot]).
     */
    override fun onPlaybackResumption(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      isForPlayback: Boolean,
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
      val byAuto = mediaSession.isAutoCompanionController(controller) ||
        mediaSession.isAutomotiveController(controller)
      if (byAuto) keepJsFor(controller)
      return Futures.transform(
        ResumeStore.load(),
        { snapshot ->
          val resumption = PlaybackResumption.plan(
            snapshot, byAuto, streamsOff = !AndroidYtClient.get(this@PlaybackService).enabled,
          ) {
            PlayerMediaItems.build(it.id, it.path, it.title, it.artist, it.album, it.artworkPath, it.disc)
          } ?: throw UnsupportedOperationException("Nothing to resume")
          if (isForPlayback) {
            mediaSession.player.repeatMode = resumption.repeatMode
            mediaSession.player.shuffleModeEnabled = false
            // Auto's buttons show the resumed modes before JS is up to publish them.
            snapshot?.let { saved ->
              AutoModes.fromJs(saved.shuffle, saved.repeat, AutoModes.state.current.starred)
                ?.let(AutoModes.state::publish)
            }
            QueueSnapshot.json = snapshot?.queueJson
            QueueSnapshot.index = snapshot?.queueIndex
            QueueSnapshot.metadata = snapshot?.queueMetadata
            QueueSnapshot.source = resumption.source
            QueueSnapshot.resumed = true
            JsRuntime.ensureStarted(this@PlaybackService, RESUME_JS_OWNER)
          }
          Log.i(JsRuntime.LOG_TAG, "Resuming ${resumption.items.size} items at ${resumption.startIndex}")
          MediaSession.MediaItemsWithStartPosition(resumption.items, resumption.startIndex, resumption.positionMs)
        },
        mainExecutor,
      )
    }

    /**
     * Items from Wave's own controller may arrive without their local
     * configuration; Wave puts the file URI in the request metadata so the
     * session can rebuild it. Anything else (Auto adding a node of the browse
     * tree to the queue) names media IDs: JS adds them through its queue
     * engine, which puts them on the player itself, so the session adds
     * nothing here. A request JS can't serve sends Auto its message.
     */
    override fun onAddMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>,
    ): ListenableFuture<MutableList<MediaItem>> {
      if (controller.packageName != packageName) {
        keepJsFor(controller)
        val mediaIds = mediaItems.map { it.mediaId }
        return AutoLibrary.add(mediaIds).alsoReportFailure(mediaSession, controller, "add $mediaIds")
      }
      return Futures.immediateFuture(
        mediaItems.mapTo(mutableListOf()) { item ->
          val uri: Uri? = item.localConfiguration?.uri ?: item.requestMetadata.mediaUri
          if (item.localConfiguration != null || uri == null) item else item.buildUpon().setUri(uri).build()
        },
      )
    }
  }

  private companion object {
    /** Holds JS for a resume, whoever asked for it, as long as the service runs. */
    const val RESUME_JS_OWNER = "resume"
    /** The placeholder's id, apart from Recognize's own (771 to 774) and Media3's. */
    const val RECOGNIZE_PLAY_NOTIFICATION = 775
    /** RecognizeFavoriteService gives up after a minute; this is the backstop if it never ran. */
    const val RECOGNIZE_PLAY_TIMEOUT_MS = 75_000L

    /** Player changes that move the snapshot's current item or position. */
    val RESUME_EVENTS = intArrayOf(
      Player.EVENT_MEDIA_ITEM_TRANSITION,
      Player.EVENT_IS_PLAYING_CHANGED,
      Player.EVENT_POSITION_DISCONTINUITY,
    )

    const val RESUME_SAVE_INTERVAL_MS = 10_000L

    /** Player changes that start or stop playing, for [runtimeHold]. */
    val RUNTIME_EVENTS = intArrayOf(
      Player.EVENT_PLAY_WHEN_READY_CHANGED,
      Player.EVENT_PLAYBACK_STATE_CHANGED,
    )

    val MUSIC: AudioAttributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()

    /** The media volume changed, was muted, or music moved to another output with its own volume. */
    val VOLUME_ACTIONS = listOf(
      "android.media.VOLUME_CHANGED_ACTION",
      "android.media.STREAM_MUTE_CHANGED_ACTION",
      "android.media.STREAM_DEVICES_CHANGED_ACTION",
    )

    const val CROSSFADE_LOG_TAG = "WaveCrossfade"

    /** How much of the next song a crossfade preloads. */
    const val PRELOAD_MS = 10_000L

    /** The player commands that move the player to another song or seek it, whose controller the app log names. */
    val MOVING_COMMANDS = setOf(
      Player.COMMAND_SEEK_TO_NEXT,
      Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
      Player.COMMAND_SEEK_TO_PREVIOUS,
      Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
      Player.COMMAND_SEEK_TO_MEDIA_ITEM,
      Player.COMMAND_SEEK_TO_DEFAULT_POSITION,
      Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
      Player.COMMAND_SEEK_BACK,
      Player.COMMAND_SEEK_FORWARD,
      Player.COMMAND_SET_MEDIA_ITEM,
      Player.COMMAND_CHANGE_MEDIA_ITEMS,
    )

    /** The media buttons that play or pause. */
    val PLAY_PAUSE_KEYS = setOf(
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
      KeyEvent.KEYCODE_MEDIA_PLAY,
      KeyEvent.KEYCODE_MEDIA_PAUSE,
      KeyEvent.KEYCODE_HEADSETHOOK,
    )
  }
}
