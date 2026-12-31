import { largeCoverRadius, MOTION_MS } from "@wave/core";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  LISTENING_WAVE,
  recognizeCardActionLabels,
  recognizeCardView,
  type RecognizeCard as RecognizeCardState,
  type RecognizeCardAction,
  type RecognizeResultAction,
  type RecognizeSource,
  type RecognizeMatch,
  SPRINGS,
  ICON,
} from "@wave/core";
import { use, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import IconStar from "@tabler/icons-react-native/IconStar";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import { AppState, Linking, PixelRatio, View } from "react-native";
import Animated, {
  ReduceMotion,
  Easing,
  LayoutAnimationConfig,
  cancelAnimation,
  createAnimatedComponent,
  useAnimatedStyle,
  useAnimatedProps,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { ClipPath, Defs, Image as SvgImage, Rect } from "react-native-svg";

import { MotionGlyph } from "@/motion/MotionGlyph";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import { recognizedCoverCanReveal, recognizedCoverClipRect } from "@/motion/discoveryMotion";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { Artwork } from "@/catalog/Artwork";
import { useSongArtwork } from "@/catalog/songArtwork";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { NativeWaveUnderline } from "@/glass/waveGlass";
import type { SongRow } from "@wave/client";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { recognizeNative } from "@/native/waveRecognize";
import { showError } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { openSearch } from "@/search/queryRequest";
import { MenuRow } from "@/overlay/MenuRow";
import { playSongs, playYtSongs, playNext, playYtNext } from "@/playback/actions";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useLoadedInLibrary } from "@/ytmusic/libraryFinder";
import { cancelYtDownload, downloadYtSong, useYtDownloadStatus } from "@/ytmusic/YtDownloads";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { openOverlay, OverlayId, whenOverlayCloses } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { resolveRecognitionSave } from "./resolveRecognitionSave";
import { hasMicrophone } from "./microphone";
import { createRecognizeEntry } from "./recognizeEntry";
import { recognizeDeps } from "./recognizeDeps";
import {
  finishRecognizeGrowth,
  foldRecognize,
  recognizeGrowing,
  RecognizeLanding,
} from "./RecognizeGrowth";
import {
  startRecognizeSession,
  type RecognizeNative,
  type RecognizeRun,
} from "@wave/client/recognizeSession";
import {
  recognizedSong,
  starRecognized,
  useRecognizedStarred,
  type RecognizedSong,
} from "./recognizedStar";
import {
  cancelRecognizeTile,
  recognizeTileSessionOpens,
  logRecognizeTileDrop,
  followRecognizeTileSession,
  trackCardSession,
  recognizeTileResult,
} from "./startRecognizeTile";
import {
  isRecognizedSongAction,
  keepsCardOpen,
  prepareRecognizedDetails,
  recognizedGoTo,
  runRecognizedSongAction,
  openRecognizedSongs,
} from "./recognizedSongActions";

const COVER = CELL * 9;
const AnimatedRect = createAnimatedComponent(Rect);

/**
 * What isn't a menu row: the card's own buttons, Listen Again (a button under the rows) and the
 * star, which sits beside the title.
 */
const NOT_ROWS: ReadonlySet<RecognizeCardAction> = new Set<RecognizeCardAction>([
  "cancel",
  "done",
  "close",
  "tryAgain",
  "openSettings",
  "useMicrophone",
  "listenAgain",
  "favorite",
  "unfavorite",
]);

/** One row's steps: it changes in place from one to the next. */
const DOWNLOAD_STEPS: ReadonlySet<RecognizeCardAction> = new Set<RecognizeCardAction>([
  "download",
  "cancelDownload",
  "retryDownload",
]);

/** The result's actions shown as menu rows, in Core's order. */
type RowAction = Exclude<RecognizeResultAction, "listenAgain" | "favorite" | "unfavorite">;
const isRowAction = (action: RecognizeCardAction): action is RowAction => !NOT_ROWS.has(action);
const WAVE_HEIGHT = LISTENING_WAVE.amplitude * 2 + LISTENING_WAVE.stroke;

/** Whether this build can recognize (its APK has the native half). */
export const recognizeAvailable = recognizeNative !== null;

/**
 * Opens the Recognize card, already listening (docs/spec.md, "Recognize"). The
 * Search field's Recognize Song button opens it; so can anything else that should
 * start listening at once (the tile and the app shortcut, #772). Closing the card,
 * by Cancel, Back or a tap outside, ends the session.
 */
const entry = createRecognizeEntry<NativeYtSong>({
  foreground: () => AppState.currentState === "active",
  cancelTile: cancelRecognizeTile,
  // A cancelled or forgotten session opens no card, rather than one that closes at once.
  sessionOpens: recognizeTileSessionOpens,
  dropped: logRecognizeTileDrop,
  show: (opening, closed) => {
    const match = opening.kind === "match" ? opening.match : null;
    const tileTap = opening.kind === "session" ? opening.tap : null;
    const source = opening.kind === "capture" ? opening.source : "auto";
    const native = recognizeNative;
    if (native === null) return closed();
    const flight = recognizeGrowing();
    const handle = openOverlay({
      ...(flight === undefined ? {} : { flight }),
      label: currentLocalisation().strings.playbackText.recognizeSong,
      render: (close) => (
        <RecognizeCard
          native={native}
          source={source}
          match={match}
          tileTap={tileTap}
          grows={flight !== undefined}
          close={close}
          onClosed={closed}
        />
      ),
    });
    return handle.close;
  },
});

export const openRecognize = entry.request;
/** Flushes a launch request once Android has brought Wave into the foreground. */
export const resumeRecognizeEntry = entry.resume;

/**
 * The glass card: "Listening…" over the moving wave with Cancel, then the song
 * (cover, title, artist, album) or why there's none, with what can be done about it.
 * Each attempt (Try Again, or coming back from Android's settings with the
 * microphone allowed) runs a new session; leaving the card cancels the one running.
 */
function RecognizeCard({
  native,
  source: initialSource,
  match,
  tileTap,
  grows,
  close,
  onClosed,
}: {
  native: RecognizeNative;
  source: RecognizeSource | "auto";
  match: RecognizeMatch<NativeYtSong> | null;
  /** The tile session the Listening notification handed over, which the card follows. */
  tileTap: number | null;
  /** It grows from Search's button, and goes back into it. */
  grows: boolean;
  close: () => void;
  onClosed: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState(initialSource);
  const [activeSource, setActiveSource] = useState<RecognizeSource | null>(
    initialSource === "auto" ? null : initialSource,
  );
  // The card for this attempt; an earlier attempt's end never shows over a new one.
  const [shown, setShown] = useState<{
    attempt: number;
    card: RecognizeCardState<SongRow, NativeYtSong>;
  }>({
    attempt: 0,
    card: match === null ? { kind: "listening" } : { kind: "resolving", song: match.song },
  });
  const run = useRef<RecognizeRun | null>(null);
  const closeFromEffect = useEffectEvent(close);

  useEffect(() => onClosed, [onClosed]);

  useEffect(() => {
    if (AppState.currentState !== "active") {
      closeFromEffect();
      return;
    }
    if (attempt === 0 && match !== null) {
      let current = true;
      void recognizeTileResult(match).then((result) => {
        if (current) setShown({ attempt, card: { kind: "resolved", result } });
      });
      return () => {
        current = false;
      };
    }
    if (attempt === 0 && tileTap !== null) {
      let current = true;
      const showCard = (card: RecognizeCardState<SongRow, NativeYtSong>): void => {
        if (!current) return;
        if (card.kind === "listening" && card.source !== undefined) setActiveSource(card.source);
        setShown({ attempt, card });
      };
      const handover = followRecognizeTileSession(tileTap, {
        show: showCard,
        close: () => {
          if (current) closeFromEffect();
        },
      });
      if (handover.kind === "none") {
        closeFromEffect();
        return;
      }
      showCard(handover.card);
      if (handover.kind === "show") return;
      run.current = handover.run;
      trackCardSession(handover.run);
      return () => {
        current = false;
        handover.run.cancel();
      };
    }
    // Listen Again and source changes on a result card also replace tile capture.
    if (attempt > 0) cancelRecognizeTile();
    const session = startRecognizeSession(
      recognizeDeps(native),
      source,
      (card) => {
        if (card.kind === "listening" && card.source !== undefined) setActiveSource(card.source);
        setShown({ attempt, card });
      },
      // The session cancelled itself because Wave was hidden as its capture stopped.
      () => closeFromEffect(),
    );
    run.current = session;
    trackCardSession(session);
    return () => session.cancel();
  }, [native, source, attempt, match, tileTap]);

  const card: RecognizeCardState<SongRow, NativeYtSong> =
    shown.attempt === attempt ? shown.card : { kind: "listening" };

  const pickSource = (picked: RecognizeSource): void => {
    run.current?.cancel();
    setSource(picked);
    setActiveSource(picked);
    setAttempt((n) => n + 1);
  };

  // Leaving Wave stops capture, but Android's permission and consent dialogs only pause
  // it. A denied card stays for the settings round trip below.
  const listening = card.kind === "listening";
  const id = use(OverlayId);
  useEffect(
    () => (grows && id !== undefined ? whenOverlayCloses(id, foldRecognize) : undefined),
    [grows, id],
  );
  useEffect(() => {
    if (grows && !listening) finishRecognizeGrowth();
  }, [grows, listening]);
  useEffect(() => {
    if (!listening) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      if (run.current?.cancelOnBackground() === false) return;
      closeFromEffect();
    });
    return () => subscription.remove();
  }, [listening]);

  // Back from Android's settings with the microphone allowed: listen at once.
  const denied = card.kind === "denied";
  useEffect(() => {
    if (!denied) return undefined;
    let current = true;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void hasMicrophone().then((granted) => {
        if (current && granted) setAttempt((n) => n + 1);
      });
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [denied]);

  return (
    <RecognizeCardContent
      card={card}
      activeSource={activeSource}
      pickSource={pickSource}
      close={close}
      cancel={() => run.current?.cancel()}
      retry={() => setAttempt((n) => n + 1)}
    />
  );
}

/** The card follows the session without owning capture or restarting it when a match arrives. */
export function RecognizeCardContent({
  card,
  activeSource,
  pickSource,
  close,
  cancel,
  retry,
}: {
  card: RecognizeCardState<SongRow, NativeYtSong>;
  activeSource: RecognizeSource | null;
  pickSource: (source: RecognizeSource) => void;
  close: () => void;
  cancel: () => void;
  retry: () => void;
}) {
  const { strings } = useLocalisation();
  const ytMusic = useYtMusicEnabled();
  const result = card.kind === "resolved" ? card.result : null;
  useEffect(() => {
    if (result !== null) prepareRecognizedDetails(result);
  }, [result]);
  const status = useYtDownloadStatus(result?.kind === "stream" ? result.song.videoId : "");
  const inLibrary = useLoadedInLibrary(result?.kind === "stream");
  const song = recognizedSong(result);
  const starred = useRecognizedStarred(song);
  const labels = recognizeCardActionLabels(strings);
  const view = recognizeCardView(
    card,
    {
      ytMusic,
      status,
      inLibrary: result?.kind === "stream" && inLibrary(result.song),
      starred,
      ...(result === null ? {} : recognizedGoTo(result)),
    },
    strings,
  );
  // Core offers the star only for a song Wave can play; it sits beside the title, not in the rows.
  const star =
    song !== null && (view.actions.includes("favorite") || view.actions.includes("unfavorite"))
      ? song
      : null;

  const press = (action: RecognizeCardAction): void => {
    if (action === "searchInWave" && card.kind === "resolving" && view.searchQuery !== undefined) {
      cancel();
      close();
      openSearch(view.searchQuery);
      return;
    }
    switch (action) {
      case "cancel":
      case "done":
      case "close":
        cancel();
        close();
        return;
      case "listenAgain":
      case "tryAgain":
        retry();
        return;
      case "openSettings":
        void Linking.openSettings().catch(() => undefined);
        return;
      case "useMicrophone":
        pickSource("microphone");
        return;
      default:
        if (result === null || !view.actions.includes(action)) return;
        // The song menu's own entries, as that kind of song's menu runs them.
        if (isRecognizedSongAction(action)) {
          if (!keepsCardOpen(action)) close();
          runRecognizedSongAction(action, result);
          return;
        }
        switch (action) {
          case "addToPlaylist":
            openAddToPlaylist({
              title: result.song.title,
              songs: async () => [await resolveRecognitionSave(result)],
            });
            return;
          case "play":
            if (result.kind === "library") {
              close();
              void playSongs([result.track], 0, { kind: "search", id: null }).catch(
                (error: unknown) => showError(strings.playbackText.couldntPlayTheSong, error),
              );
            } else if (result.kind === "stream") {
              close();
              void playYtSongs([result.song], 0, { kind: "search", id: null }).catch(
                (error: unknown) => showError(strings.playbackText.couldntPlayTheSong, error),
              );
            }
            return;
          case "playNext":
            if (result.kind === "library")
              void playNext([result.track]).catch((error: unknown) =>
                showError(strings.playbackText.couldntQueueTheSong, error),
              );
            else if (result.kind === "stream")
              void playYtNext([result.song]).catch((error: unknown) =>
                showError(strings.playbackText.couldntQueueTheSong, error),
              );
            return;
          case "download":
          case "retryDownload":
            if (result.kind === "stream") downloadYtSong(result.song);
            return;
          case "cancelDownload":
            if (result.kind === "stream") cancelYtDownload(result.song.videoId);
            return;
        }
    }
  };
  return (
    <>
      <View style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}>
        <CatalogLine header className="mb-2">
          {strings.playbackText.recognizeSong}
        </CatalogLine>
        <View style={{ gap: CELL * 1.5 }}>
          <SegmentedControl
            fill
            label={strings.playbackText.recognizeSong}
            selected={activeSource}
            onSelect={pickSource}
            segments={(
              [
                ["microphone", strings.playbackText.aroundMe],
                ["playback", strings.playbackText.thisPhone],
              ] as const
            ).map(([id, label]) => ({
              id,
              label,
              hint: strings.playbackText.startsListeningAgainFromThisSource,
            }))}
          />
          <MotionSlot swapKey={card.kind === "resolving" ? "resolved" : card.kind}>
            <View style={{ gap: CELL * 1.5 }}>
              <View className="flex-row items-center" style={{ gap: CELL * 1.5 }}>
                {view.cover && <RecognizedCover uri={view.coverUrl ?? undefined} />}
                <View className="flex-1" style={{ gap: CELL / 2 }}>
                  <Text accessibilityLiveRegion="polite" numberOfLines={2} variant="title3">
                    {view.title}
                  </Text>
                  {view.lines.map((line) => (
                    <Text
                      key={line}
                      numberOfLines={view.cover ? 1 : undefined}
                      variant="subheadline"
                      tone="secondary"
                    >
                      {line}
                    </Text>
                  ))}
                </View>
                {star !== null && (
                  <RecognizedStar song={star} title={view.title} starred={starred} />
                )}
              </View>
              {view.listening && (
                <RecognizeLanding>
                  <ListeningWave />
                </RecognizeLanding>
              )}
            </View>
          </MotionSlot>
        </View>
      </View>
      <MotionSlot swapKey={card.kind}>
        {card.kind === "resolved" || card.kind === "resolving" ? (
          <>
            <CardEntries>
              <LayoutAnimationConfig skipEntering skipExiting>
                {view.actions.map((action) =>
                  !isRowAction(action) ? null : (
                    <Animated.View
                      key={DOWNLOAD_STEPS.has(action) ? "download" : action}
                      layout={rowTransition}
                      entering={enterContent}
                      exiting={leaveContent}
                    >
                      <MenuRow
                        action={action}
                        label={labels[action]}
                        onPress={() => press(action)}
                      />
                    </Animated.View>
                  ),
                )}
              </LayoutAnimationConfig>
            </CardEntries>
            <View className="flex-row items-center justify-end" style={{ gap: CELL * 3 }}>
              {card.kind === "resolved" && (
                // Quiet, at the start of the row: the match is already in Recognized songs.
                <View className="mr-auto">
                  <TextButton
                    tone="secondary"
                    label={strings.recognizedSongs.seeRecognizedSongs}
                    onPress={() => {
                      close();
                      openRecognizedSongs();
                    }}
                  />
                </View>
              )}
              {card.kind === "resolving" && (
                <TextButton label={labels.close} onPress={() => press("close")} />
              )}
              <TextButton label={labels.listenAgain} onPress={() => press("listenAgain")} />
            </View>
          </>
        ) : (
          <View className="flex-row items-center justify-end" style={{ gap: CELL * 3 }}>
            {view.actions.map((action) => (
              <TextButton key={action} label={labels[action]} onPress={() => press(action)} />
            ))}
          </View>
        )}
      </MotionSlot>
    </>
  );
}

/** One resolved cover image clipped into vertical bars that grow from the listening waveform. */
function RecognizedCover({ uri }: { uri: string | undefined }) {
  const reduced = useReducedMotion();
  const source = useSongArtwork(uri, undefined, PixelRatio.getPixelSizeForLayoutSize(COVER));
  const [artworkReadyUri, setArtworkReadyUri] = useState<string | undefined>();
  const [staticFallbackUri, setStaticFallbackUri] = useState<string | undefined>();
  const progress = useSharedValue(0);
  const reveal = recognizedCoverCanReveal({
    matched: true,
    uri: source,
    readyUri: artworkReadyUri,
    reducedMotion: reduced,
  });
  const artworkReady = source !== undefined && artworkReadyUri === source;
  const onArtworkReady = useCallback((drawn: string | undefined) => {
    setArtworkReadyUri((previous) => (previous === drawn ? previous : drawn));
    if (drawn === undefined) setStaticFallbackUri(undefined);
  }, []);
  useEffect(() => {
    if (!reveal) {
      cancelAnimation(progress);
      progress.set(0);
      return;
    }
    progress.set(
      withTiming(1, {
        ...timingConfig(motionDuration(MOTION_MS.tileCrossfade)),
        easing: Easing.out(Easing.cubic),
      }),
    );
    return () => cancelAnimation(progress);
  }, [progress, reveal]);
  useEffect(() => {
    if (!reveal || source === undefined || artworkReadyUri !== source) return;
    const timeout = setTimeout(
      () => setStaticFallbackUri(source),
      motionDuration(MOTION_MS.tileCrossfade) * 3,
    );
    return () => clearTimeout(timeout);
  }, [artworkReadyUri, reveal, source]);
  const keepArtwork = !reveal || staticFallbackUri === source;
  return (
    <View
      style={{
        width: COVER,
        height: COVER,
        borderRadius: largeCoverRadius(COVER),
        overflow: "hidden",
      }}
    >
      {keepArtwork && (
        <Artwork uri={uri} size={COVER} radius={largeCoverRadius(COVER)} onReady={onArtworkReady} />
      )}
      {source !== undefined && artworkReady && !reduced && staticFallbackUri !== source && (
        <Svg
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          width={COVER}
          height={COVER}
          viewBox={`0 0 ${COVER} ${COVER}`}
          style={{ position: "absolute", left: 0, top: 0 }}
        >
          <Defs>
            <ClipPath id="recognized-cover-reveal">
              {Array.from({ length: 33 }, (_, index) => (
                <RecognizedCoverClip key={index} index={index} progress={progress} />
              ))}
            </ClipPath>
          </Defs>
          <SvgImage
            href={{ uri: artworkReadyUri! }}
            x={0}
            y={0}
            width={COVER}
            height={COVER}
            preserveAspectRatio="xMidYMid slice"
            clipPath="url(#recognized-cover-reveal)"
          />
        </Svg>
      )}
    </View>
  );
}

function RecognizedCoverClip({
  index,
  progress,
}: {
  index: number;
  progress: ReturnType<typeof useSharedValue<number>>;
}) {
  const animatedProps = useAnimatedProps(() =>
    recognizedCoverClipRect(progress.get(), COVER, index),
  );
  return (
    <AnimatedRect
      x={index * (COVER / 33)}
      y={0}
      width={COVER / 33}
      height={0}
      animatedProps={animatedProps}
    />
  );
}

/** How small the star starts its pop from as it fills (Now Playing's). */
const STAR_POP_FROM = 0.6;

/**
 * The recognized song's star, as Now Playing's: in the highlight colour, only its fill
 * changes, and filling it pops it (it just fills under reduce motion). It confirms itself,
 * so no toast; the card stays open.
 */
function RecognizedStar({
  song,
  title,
  starred,
}: {
  song: RecognizedSong;
  title: string;
  starred: boolean;
}) {
  const { strings } = useLocalisation();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const press = (): void => {
    if (!starred && !reduceMotion) {
      scale.set(STAR_POP_FROM);
      scale.set(withSpring(1, { ...SPRINGS.pop, reduceMotion: ReduceMotion.Never }));
    }
    void starRecognized(song, !starred, "recognize").catch((error: unknown) =>
      showError(strings.playbackText.couldntUpdateTheSong, error),
    );
  };
  return (
    <IconButton
      label={
        starred
          ? strings.playbackText.removeValueFromFavorites(title)
          : strings.playbackText.favoriteValue(title)
      }
      accessibilityState={{ selected: starred }}
      tone="highlight"
      onPress={press}
      haptic="impact"
    >
      {(highlight) => (
        <Animated.View style={popStyle}>
          <MotionGlyph
            icon={starred ? IconStarFilled : IconStar}
            size={ICON.button.size}
            color={highlight}
            strokeWidth={starred ? undefined : ICON.button.stroke}
            swapKey="highlight"
            blend={starred ? "covers" : "uncovers"}
          />
        </Animated.View>
      )}
    </IconButton>
  );
}

/**
 * The moving wave, in the accent colour. It ripples on the RenderThread (a native
 * AnimatedVectorDrawable, as the playing song's underline does), so it never makes
 * the card's glass re-blur (issue #93); it lies still under reduce motion.
 */
function ListeningWave() {
  const accent = useThemeColor("accent");
  const reduceMotion = useReducedMotion();
  return (
    <NativeWaveUnderline
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      shape="listening"
      color={accent}
      animating={!reduceMotion}
      style={{ alignSelf: "stretch", height: WAVE_HEIGHT }}
    />
  );
}
