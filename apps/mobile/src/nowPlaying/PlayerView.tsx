import { ArtistStack } from "./ArtistStack";
import { FavoriteSparks } from "./FavoriteSparks";
import { useReducedMotion } from "@/motion/motionDuration";
import { useRenderCost } from "@/lib/renderCost";
import {
  currentEntry,
  networkSignalHoldsUp,
  nowPlayingRelatedChevronShown,
  playerNotice,
  MOTION_MS,
  type NetworkSignal,
  SPRINGS,
  ICON,
} from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import { beginTiming, activeTiming, noteTimingLinkFailure } from "@/lib/timing";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconMusic from "@tabler/icons-react-native/IconMusic";
import IconStar from "@tabler/icons-react-native/IconStar";
import IconStarFilled from "@tabler/icons-react-native/IconStarFilled";
import {
  artistLink,
  COVERED_PATH,
  createStarPop,
  largeCoverRadius,
  parseTrackId,
  playingStarSubject,
  spokenWithAdder,
  ytAlbumLink,
} from "@wave/core";
import { Image } from "expo-image";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  lazy,
  Suspense,
} from "react";
import { PixelRatio, View } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { useSongArtwork } from "@/catalog/songArtwork";
import { HELD_UP_EASE_MS, useHeldUpTitleStyle } from "@/catalog/WavyUnderline";
import { Text } from "@/components/Text";
import { BODY_SIZE, TITLE3_SIZE } from "@/components/textVariants";
import { artworkUri } from "@wave/client/artworkUri";
import {
  playingStream,
  playingThumbnail,
  subscribeQueueAndTracks,
} from "@/playback/playingThumbnail";
import { followArtistLink, followStreamedArtistLink } from "@/library/ArtistChoice";
import { useScopedSongStarred } from "@/library/favorites";
import { useLinkRows } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import { type TrackDetails } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { showError } from "@/overlay/alert";
import { openStreamedSongAlbum } from "@/library/pageOpening";
import { openAlbum } from "@/library/routes";
import { Crossfade } from "@/motion/Crossfade";
import { MotionGlyph } from "@/motion/MotionGlyph";
import { Press } from "@/motion/Press";
import { IconButton } from "@/components/IconButton";
import { useRenderCount } from "@/perf/perf";
import { useFollowWhileShown } from "./closedFollow";
import { CoverPress } from "./CoverPress";
import { CoverSwap } from "./CoverSwap";
import { MotionSlot, enterContent, leaveContent } from "@/motion/MotionSlot";
import { PartyCoverScreen, useParty, type PartyOn } from "@/party/party";
import { MINI_ART } from "@/playback/miniPlayerShape";
import { networkSignalState } from "@/playback/networkSignal";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { playerTrouble } from "@/playback/playbackStores";
import { queueState } from "@/playback/Queue";
import {
  ArrivingPart,
  CoverShadow,
  MorphingPart,
  useCoverCorner,
  useCoverDrawn,
  useSongDrawn,
  useTurnsToQueue,
} from "./playerMorph";
import { queueTracks, type QueueTrack } from "@/playback/queueTracks";
import { useStreamedAlbumCover } from "@/playback/streamedAlbumCover";
import { useCoverGestures } from "@/settings/coverGestures";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";
import { useStreamedArtistLink } from "@/ytmusic/streamedArtist";

import { AlbumDeparture, flyToAlbum } from "./albumDeparture";
import { nowPlayingLibraryArtistLink } from "./artistLink";
import { usePlayingYtSong } from "./hooks";
import { MarqueeText, useMarqueeGroup, type MarqueeGroup } from "./Marquee";
import { usePlayingAdder } from "./playingAdder";
import { Carried } from "./playerCarry";
import { MemberCircle } from "@/catalog/MemberCircle";
import { openRelated } from "./openRelated";
import {
  nowPlayingSongActions,
  songActionFailed,
  usePlayingStarAnswer,
  usePlayingSongTarget,
} from "./playingSong";
import { closeNowPlayingForLink, failNowPlayingLink, useNowPlayingShown } from "./sheet";

/** The party's QR code loads only once a party starts (#48). */
const PartyQrCover = lazy(() =>
  import("@/party/PartyQr").then((module) => ({ default: module.PartyQrCover })),
);

/**
 * How the artwork loses its colour while the network holds the song up (Ghost
 * wave, #1498): saturation and brightness, Offline and Slow. It keeps its full
 * size: the song isn't paused. Playing and Back keep their whole colour.
 */
const HELD_UP_LOOK: Record<NetworkSignal, { saturate: number; brightness: number }> = {
  offline: { saturate: 0.25, brightness: 0.85 },
  slow: { saturate: 0.6, brightness: 1 },
  playing: { saturate: 1, brightness: 1 },
  back: { saturate: 1, brightness: 1 },
};

/**
 * The artwork's space as last measured, so the player view coming back (from
 * the Queue or Lyrics) draws the artwork at its size straight away.
 */
let lastBox = { width: 0, height: 0 };

type ArtworkProps = {
  /** The player item whose cover it is. */
  song: string;
  shown: boolean;
  uri: string | null;
  /** The network signal: Offline and Slow keep the full size and take the colour away. */
  signal: NetworkSignal;
  /**
   * A streamed song's own cover: its player item's key, which the full-size
   * image is keyed to so it never shows the previous song's picture, and its
   * small thumbnail (cached by the list rows), shown until the full-size one
   * loads, and for good if that fails. Null for a Library track.
   */
  streamed: StreamedCover | null;
  /** The cover's own scale (Cover gestures), which its shadow follows outside the swap. */
  step: SharedValue<number>;
};

/**
 * The cover with Cover gestures on (`CoverPress`): the star it adds to is Now Playing's own.
 */
function GestureCover({
  step,
  size,
  shown,
  heldUp,
  children,
}: {
  step: SharedValue<number>;
  size: number;
  shown: boolean;
  heldUp: boolean;
  children: ReactNode;
}) {
  const { favorite, disabled, star } = useNowPlayingStar();
  return (
    <CoverPress
      step={step}
      size={size}
      shown={shown}
      heldUp={heldUp}
      starred={favorite}
      canStar={!disabled}
      addFavorite={() => star(true)}
    >
      {children}
    </CoverPress>
  );
}

/** Kept decoded, as `Artwork` does, so the copy that flies to Lyrics or a card has it at once. */
const coverCache = (uri: string) => (uri.startsWith("content://") ? "memory" : "memory-disk");

/**
 * Album art at the largest square the space allows. With Cover gestures off
 * it's only a picture, the same size playing or paused: a tap does nothing,
 * and a drag down closes Now Playing through the sheet. With it on, a tap,
 * a double-tap and a hold act on the song (`GestureCover`).
 */
function NowPlayingArtwork({ song, uri, signal, streamed, shown, step }: ArtworkProps) {
  const { strings } = useLocalisation();
  const gestures = useCoverGestures();
  const [box, setBox] = useState(lastBox);
  const reduceMotion = useReducedMotion();
  const [fill, tertiary] = useThemeColor(["fill", "tertiary"]);
  const look = HELD_UP_LOOK[signal];
  const saturate = useSharedValue(look.saturate);
  const brightness = useSharedValue(look.brightness);
  const previous = useRef({ shown, uri });
  // A cover that changed behind the closed sheet must replace the old bitmap on open.
  // oxlint-disable-next-line react/refs -- compare against the last committed cover.
  const catchUp = shown && !previous.current.shown && previous.current.uri !== uri;
  useEffect(() => {
    const animate = previous.current.shown && shown;
    previous.current = { shown, uri };
    const ease = (to: number) =>
      reduceMotion || !animate ? to : withTiming(to, { duration: HELD_UP_EASE_MS });
    saturate.set(ease(look.saturate));
    brightness.set(ease(look.brightness));
  }, [look.saturate, look.brightness, reduceMotion, saturate, brightness, shown, uri]);

  const style = useAnimatedStyle(() => {
    const s = saturate.get();
    const b = brightness.get();
    return {
      // No filter at all while the colour is whole.
      filter: s === 1 && b === 1 ? [] : [{ saturate: s }, { brightness: b }],
    };
  });
  const size = Math.max(0, Math.min(box.width, box.height));
  // The mini player's own picture of it, already in memory, lies under it until it loads (#3358).
  const small =
    streamed === null
      ? artworkUri(uri, PixelRatio.getPixelSizeForLayoutSize(MINI_ART))
      : (streamed.thumb ?? undefined);
  const under = small === uri ? undefined : small;
  const drawn = useCoverDrawn(under ?? uri);
  // A large cover's corner, from the thumbnail's.
  const corner = useCoverCorner(size);
  // A party's QR code takes the cover's place until Show Cover (#48).
  const party = useParty();

  const qr = shown && party?.qrShown === true;
  useTurnsToQueue(!qr);
  const cover = (
    <Animated.View
      // With the gestures on, the press around it is what screen readers read.
      accessible={!gestures}
      accessibilityRole="image"
      accessibilityLabel={strings.playbackText.cover}
      style={[
        {
          width: size,
          height: size,
          backgroundColor: fill,
          overflow: "hidden",
        },
        style,
        corner,
      ]}
    >
      {under !== undefined ? (
        <Image
          key={`thumb-${streamed?.key ?? under}`}
          source={{ uri: under }}
          cachePolicy={coverCache(under)}
          onLoad={drawn}
          style={{ position: "absolute", width: size, height: size }}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      ) : uri === null || streamed !== null ? (
        <View className="absolute inset-0 items-center justify-center">
          <IconMusic size={size / 4} color={tertiary} strokeWidth={1.25} />
        </View>
      ) : null}
      {uri === null ? null : (
        <Image
          // A new song's full-size cover starts over from its own thumbnail.
          key={streamed?.key}
          source={{ uri }}
          cachePolicy={coverCache(uri)}
          style={{ width: size, height: size }}
          contentFit="cover"
          transition={catchUp ? 0 : 240}
          onLoad={drawn}
          onError={drawn}
          recyclingKey={uri}
          accessibilityIgnoresInvertColors
        />
      )}
    </Animated.View>
  );

  return (
    <View
      // The cover sits on the title block: spare height goes above it, not between the two.
      className="flex-1 items-center justify-end"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        // Hidden behind the Queue or Lyrics, the view may be laid out empty: keep the last size.
        if (width === 0 || height === 0) return;
        lastBox = { width, height };
        setBox(lastBox);
      }}
    >
      <Carried
        part="cover"
        song={song}
        draw={qr || uri === null ? null : { image: uri }}
        radius={largeCoverRadius(size)}
        step={gestures ? step : undefined}
        style={{ width: size, height: size }}
      >
        <View
          pointerEvents={qr ? "none" : "auto"}
          importantForAccessibility={qr ? "no-hide-descendants" : "auto"}
        >
          {gestures ? (
            <GestureCover
              step={step}
              size={size}
              shown={shown && !qr}
              heldUp={networkSignalHoldsUp(signal)}
            >
              {cover}
            </GestureCover>
          ) : (
            cover
          )}
        </View>
        <QrLayer party={qr ? party : null} size={size} />
      </Carried>
    </View>
  );
}

/** The party's QR code over the cover. It follows the turn itself, so the artwork doesn't. */
function QrLayer({ party, size }: { party: PartyOn | null; size: number }) {
  const reduceMotion = useReducedMotion();
  const moving = useContext(PartyCoverScreen) === "player" && !reduceMotion;
  return (
    <LayoutAnimationConfig skipEntering>
      {party !== null && (
        <Suspense fallback={null}>
          <Animated.View
            className="absolute inset-0"
            entering={moving ? enterContent : undefined}
            exiting={moving ? leaveContent : undefined}
          >
            <PartyQrCover party={party} size={size} />
          </Animated.View>
        </Suspense>
      )}
    </LayoutAnimationConfig>
  );
}

/**
 * `Crossfade` and `MotionSlot` while the player is in front: behind the Queue or a closed sheet
 * the next song just lands. Each follows the turn itself, so a turn renders these frames and not
 * the player whose words they hold (#3451).
 */
function PlayerCrossfade(props: Omit<ComponentProps<typeof Crossfade>, "active">) {
  const active = useContext(PartyCoverScreen) === "player";
  return <Crossfade {...(props as ComponentProps<typeof Crossfade>)} active={active} />;
}

function PlayerSlot(props: Omit<ComponentProps<typeof MotionSlot>, "active">) {
  return <MotionSlot {...props} active={useContext(PartyCoverScreen) === "player"} />;
}

/** `CoverSwap` at the song's place in the queue, which an edit before it moves with no new song. */
function QueuedCoverSwap(props: Omit<ComponentProps<typeof CoverSwap>, "order">) {
  const order = useFollowWhileShown(
    queueState.subscribe,
    () => queueState.get().index,
    props.shown,
  );
  return <CoverSwap {...props} order={order} />;
}

type LinkProps = {
  label: string;
  /** Opens the screen; artist credits can be read on the tap. */
  open: (() => void) | null;
  hint: string;
  timingKind: "artistLink" | "albumLink";
  /** The scrolling lines it belongs to, and its place among them. */
  marquee: MarqueeGroup;
  line: number;
  /** What TalkBack reads, when more than [label]: the artist line ends with who added the song. */
  spoken?: string;
  /** Wraps the words alone, as the artist's do to be carried to another screen. */
  wrap?: ((words: ReactNode) => ReactNode) | undefined;
  /** Sends what the player shows to that screen, in the tap and before the sheet leaves. */
  fly?: (() => void) | undefined;
};

/** A line of metadata that opens its album or artist screen; a long one scrolls. */
function MetaLink({ label, open, hint, timingKind, marquee, line, spoken, wrap, fly }: LinkProps) {
  const words = (
    <MarqueeText
      text={label}
      group={marquee}
      index={line}
      kind="detail"
      standalone={open === null && spoken === undefined}
    />
  );
  const text = wrap ? wrap(words) : words;
  if (open === null) {
    return spoken === undefined ? (
      text
    ) : (
      <View accessible accessibilityLabel={spoken}>
        {text}
      </View>
    );
  }
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={spoken ?? label}
      accessibilityHint={hint}
      // The screen opens under Now Playing on this tap, while the sheet slides away.
      onPress={() => {
        beginTiming(timingKind, label);
        fly?.();
        closeNowPlayingForLink(open);
      }}
      haptic="selection"
      depth={0.015}
      hitSlop={{ top: CELL / 2, bottom: CELL / 2 }}
      style={{ alignSelf: "flex-start", maxWidth: "100%" }}
    >
      {text}
    </Press>
  );
}

/** Whether the star beside the title pops as it fills (Core's `createStarPop`). */
const starPop = createStarPop();

/**
 * The star shows the song's stars as this phone holds them, on its first frame
 * too (Core's `playingStarSubject`); an early toggle acquires the actual saved
 * state. A star that fills here (a tap on the empty star, or the cover's
 * double-tap adding the song) asks for the star's pop.
 */
const useVisibleTrackId = (shown: boolean) =>
  useFollowWhileShown(
    queueState.subscribe,
    () => currentEntry(queueState.get())?.trackId ?? null,
    shown,
  );

function useNowPlayingStar(): {
  trackId: string | null;
  song: string | null;
  favorite: boolean;
  disabled: boolean;
  star: (addOnly?: boolean) => void;
} {
  const shown = useNowPlayingShown();
  const trackId = useVisibleTrackId(shown);
  const ytSong = usePlayingYtSong(trackId, shown);
  const target = usePlayingSongTarget(trackId, ytSong);
  const subject = playingStarSubject(trackId, usePlayingStarAnswer(target, shown));
  const favorite = useScopedSongStarred(subject.track, subject.video, subject.saved, shown);
  const star = (addOnly = false): void => {
    if (target === null) return;
    if (addOnly || !favorite) starPop.ask(target.trackId);
    void nowPlayingSongActions.star(target, addOnly).catch(songActionFailed);
  };
  return { trackId, song: target?.trackId ?? null, favorite, disabled: target === null, star };
}

/** How small the star starts its pop from as it fills. */
const STAR_POP_FROM = 0.6;

/**
 * Stars or unstars the current track (`useNowPlayingStar`), in the secondary
 * colour either way: only its fill changes. Filling from a tap pops it; under
 * reduce motion it just fills.
 */
function FavoriteStar({ title }: { title: string }) {
  const { strings } = useLocalisation();
  const reduceMotion = useReducedMotion();
  const { trackId, song, favorite, disabled, star } = useNowPlayingStar();
  const sparks = useRef<() => void>(null);
  const scale = useSharedValue(1);
  useEffect(() => {
    // Told every song and fill the star shows, so a fill asked for is forgotten with its song.
    if (!starPop.show(song, favorite) || reduceMotion) return;
    sparks.current?.();
    scale.set(STAR_POP_FROM);
    scale.set(withSpring(1, { ...SPRINGS.pop, reduceMotion: ReduceMotion.Never }));
  }, [song, favorite, reduceMotion, scale]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <IconButton
      label={
        favorite
          ? strings.playbackText.removeValueFromFavorites(title)
          : strings.playbackText.favoriteValue(title)
      }
      accessibilityState={{ selected: favorite, disabled }}
      tone="highlight"
      disabledTone="highlight"
      size={CHEVRON}
      hitSlop={CHEVRON_SLOP}
      disabled={disabled}
      onPress={() => star()}
      haptic="impact"
    >
      {(highlight) => (
        <View>
          {favorite && !reduceMotion && (
            <FavoriteSparks key={song} color={highlight} ref={sparks} />
          )}
          <Animated.View style={popStyle}>
            <MotionGlyph
              icon={favorite ? IconStarFilled : IconStar}
              size={ICON.button.size}
              color={highlight}
              swapKey="star"
              blend={favorite ? "covers" : "uncovers"}
              // The next song's star shows at once: only this song's own star fades (#3358).
              owner={trackId ?? undefined}
              strokeWidth={ICON.button.stroke}
            />
          </Animated.View>
        </View>
      )}
    </IconButton>
  );
}

type StreamedCover = {
  key: string;
  thumb: string | null;
  /** The square album cover the song's video is filed under (#2451), asked at playback's size. */
  album: string | null;
  /** The album's name: a song queued without one has it once `startPlayingAlbum` finds it. */
  albumName: string | null;
};

/**
 * A streamed song's cover for Now Playing: the player item [itemKey]'s key and
 * its song's small thumbnail (the cached one, else the list's cover, which
 * the rows cached), and its album's name, found by the queue entry the item is;
 * null for a Library track.
 */
const useStreamedCover = (
  itemKey: string,
  shown: boolean,
  enabled: boolean,
): StreamedCover | null => {
  const track = useFollowWhileShown(
    subscribeQueueAndTracks,
    () => playingStream(itemKey),
    shown,
    itemKey,
  );
  const streamed = track !== null;
  const thumb = artworkUri(playingThumbnail(track, enabled)) ?? null;
  // A song known by its video shows its album's square cover once found, as the rows do.
  const album = useStreamedAlbumCover(shown ? track : null);
  const albumName = track?.album ?? null;
  return useMemo(
    () => (streamed ? { key: itemKey, thumb, album, albumName } : null),
    [streamed, itemKey, thumb, album, albumName],
  );
};

/** The queue's details of the current track when it's a YT Music song (streamed), else null. */
const useStreamedTrack = (trackId: string | null, shown: boolean): QueueTrack | null => {
  return useFollowWhileShown(
    queueTracks.subscribe,
    () =>
      trackId !== null && parseTrackId(trackId)?.kind === "yt"
        ? (queueTracks.get().get(trackId) ?? null)
        : null,
    shown,
    trackId,
  );
};

type Props = {
  item: NonNullable<PlaybackState["item"]>;
  details: TrackDetails | null;
};

/** The Related chevron's box: the title's line height, so the line is no taller for it. */
const CHEVRON = 26;
/** The star's column at the title's end, where the artist line shows who added the song. */
const ADDER_COLUMN = CHEVRON;
/** The column of a song nobody else added: its gap goes with it. */
const NO_ADDER = { width: 0, marginLeft: -CELL } as const;
/** What its touch target gains on each side, to reach 48. */
const CHEVRON_SLOP = (48 - CHEVRON) / 2;

/**
 * The player: the artwork as large as it fits, then the title, with the
 * chevron that opens Related right after it and the favorite star at the
 * line's end, the artist and the album. The chevron shows with YouTube Music
 * on (Core's `nowPlayingRelatedChevronShown`); a long title scrolls in the
 * space before it. Artist and album open
 * their screens; a streamed song's open integrated (the Library page, else
 * the YouTube Music page) while YT Music is on.
 */
export function PlayerView({ item, details }: Props) {
  const { strings, language } = useLocalisation();
  useRenderCount("PlayerView");
  useRenderCost("PlayerView");
  const title = item.title ?? strings.playbackText.unknownTitle;
  const shown = useNowPlayingShown();
  useSongDrawn("player", item.id);
  const gestures = useCoverGestures();
  const step = useSharedValue(1);
  const adder = usePlayingAdder(shown);
  const artist = details?.artist ?? item.artist ?? strings.playbackText.unknownArtist;
  const ytMusic = useYtMusicEnabled();
  const streamedCover = useStreamedCover(item.id, shown, ytMusic);
  const album =
    details?.album ?? item.album ?? streamedCover?.albumName ?? strings.playbackText.unknownAlbum;
  // Only what the player draws of each: playing, pausing and buffering change neither (#3451).
  const notice = useFollowWhileShown(
    playbackState.subscribe,
    () => playerNotice(playerTrouble(playbackState.get()), strings),
    shown,
    strings,
  );
  const signal = useFollowWhileShown(
    networkSignalState.subscribe,
    () => networkSignalState.get().signal,
    shown,
  );
  const secondary = useThemeColor("secondary");
  const titleStyle = useHeldUpTitleStyle("foreground", networkSignalHoldsUp(signal), shown);
  // Title, artist and album scroll together when too long (the notice in the album's place doesn't).
  const marquee = useMarqueeGroup([title, artist, notice === null ? album : null]);
  // Read ahead, so the screens open header-first; only while the sheet is
  // shown, so track changes behind a closed Now Playing don't pay for it.
  // Keep a single artist and the cold link live while portraits load.
  const currentTrackId = useVisibleTrackId(shown);
  const parsedTrack = currentTrackId === null ? null : parseTrackId(currentTrackId);
  const artistTo = useMemo(
    () => (details === null ? undefined : artistLink(details.artistIds, COVERED_PATH)),
    [details],
  );
  const links = useLinkRows(
    shown ? details?.albumId : undefined,
    shown && artistTo?.kind === "open" ? artistTo.artistId : undefined,
  );
  // A streamed song's artists are names (Core's `streamedArtistLink`); saved before they
  // were kept, its credit stands for them.
  const streamed = useStreamedTrack(currentTrackId, shown);
  const streamedArtists = useMemo(
    () =>
      parsedTrack?.kind === "yt"
        ? streamed?.artists?.length
          ? streamed.artists
          : [streamed?.artist || artist]
        : null,
    [streamed, parsedTrack?.kind, artist],
  );
  const streamedTo = useStreamedArtistLink(streamedArtists, shown);
  // A streamed song's album opens as its menu's Go to Album does (#3293).
  const ytSong = usePlayingYtSong(currentTrackId, shown);
  const ytAlbum = ytAlbumLink(ytSong?.albumId, undefined, ytMusic);
  const openPlayingAlbum =
    details !== null
      ? () => openAlbum(details.albumId, links.album)
      : ytSong !== null && ytAlbum !== undefined
        ? () => openStreamedSongAlbum(ytSong, ytAlbum)
        : null;
  const itemCover =
    !ytMusic && item.artworkUri && /^https?:/i.test(item.artworkUri) ? undefined : item.artworkUri;
  const missingCover = useSongArtwork(
    undefined,
    shown && !itemCover && !streamedCover ? { title, artist, album } : undefined,
    1200,
  );
  const relatedChevron = nowPlayingRelatedChevronShown("song", ytMusic);
  const openLocalArtist =
    parsedTrack?.kind !== "library"
      ? null
      : () => {
          const timingId = activeTiming()?.id;
          void nowPlayingLibraryArtistLink({
            trackId: parsedTrack.id,
            details,
            read: (id) =>
              appRuntime.runPromise(
                // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
                LibraryStore.use((store) => store.trackDetails(id)),
              ),
            follow: (link) => followArtistLink(link, links.artist),
            unavailable: (error) => {
              if (timingId !== undefined) noteTimingLinkFailure(timingId, "target gone");
              failNowPlayingLink(timingId);
              void showError(
                strings.playbackText.couldntOpenTheArtist,
                error ?? strings.playbackText.theSongIsNoLongerInTheLibrary,
              );
            },
          }).open();
        };
  const spoken = adder === undefined ? undefined : spokenWithAdder(artist, adder.name, language);
  const carryArtist = (words: ReactNode) => (
    <Carried
      part="artist"
      song={item.id}
      draw={{ text: artist, colour: secondary }}
      size={BODY_SIZE}
      style={{ alignSelf: "flex-start", maxWidth: "100%" }}
    >
      {words}
    </Carried>
  );
  const direct = (
    <MetaLink
      wrap={carryArtist}
      label={artist}
      spoken={spoken}
      open={
        openLocalArtist !== null
          ? openLocalArtist
          : streamedTo !== undefined
            ? () => followStreamedArtistLink(streamedTo)
            : null
      }
      hint={strings.playbackText.opensTheArtist}
      timingKind="artistLink"
      marquee={marquee}
      line={1}
    />
  );
  const credits =
    artistTo?.kind === "choose"
      ? { ids: artistTo.artistIds }
      : streamedTo?.kind === "choose"
        ? { targets: streamedTo.targets }
        : null;
  const swaps = { swapKey: item.id, duration: MOTION_MS.artworkSwap } as const;
  const artistCredit =
    shown && credits ? (
      <ArtistStack key={item.id} label={spoken ?? artist} fallback={direct} {...credits}>
        {carryArtist(
          <MarqueeText text={artist} group={marquee} index={1} kind="detail" standalone={false} />,
        )}
      </ArtistStack>
    ) : (
      direct
    );
  return (
    <View className="flex-1" style={{ gap: CELL * 4 }}>
      <AlbumDeparture />
      {/* Outside the swap, whose native view clips what leaves its box (#3267). */}
      <View className="flex-1">
        <CoverShadow step={gestures ? step : undefined} />
        <MorphingPart part="cover" step={gestures ? step : undefined} style={{ flex: 1 }}>
          <QueuedCoverSwap song={item.id} shown={shown}>
            <NowPlayingArtwork
              song={item.id}
              shown={shown}
              uri={streamedCover?.album ?? missingCover ?? itemCover ?? null}
              signal={signal}
              streamed={streamedCover}
              step={step}
            />
          </QueuedCoverSwap>
        </MorphingPart>
      </View>
      <View style={{ gap: CELL }}>
        <View className="flex-row items-center" style={{ gap: CELL }}>
          <View className="min-w-0 flex-1 flex-row items-center">
            {/* Shrinks to the space the chevron leaves: the title scrolls inside it. */}
            <MorphingPart part="title" style={{ flexShrink: 1, minWidth: 0 }}>
              <PlayerCrossfade {...swaps}>
                <Carried
                  part="title"
                  song={item.id}
                  draw={{ text: title, weight: 500 }}
                  size={TITLE3_SIZE}
                >
                  <MarqueeText
                    text={title}
                    group={marquee}
                    index={0}
                    standalone
                    role="header"
                    kind="title"
                    // Held up by the network, the title eases back to the secondary colour.
                    textStyle={titleStyle}
                  />
                </Carried>
              </PlayerCrossfade>
            </MorphingPart>
            {relatedChevron && (
              <ArrivingPart when="credits">
                <IconButton
                  icon={IconChevronRight}
                  label={strings.playbackText.related}
                  tone="primary"
                  size={CHEVRON}
                  iconSize={ICON.small.size}
                  strokeWidth={ICON.small.stroke}
                  hitSlop={CHEVRON_SLOP}
                  onPress={openRelated}
                />
              </ArrivingPart>
            )}
          </View>
          <ArrivingPart when="credits">
            <FavoriteStar title={title} />
          </ArrivingPart>
        </View>
        {/* Who added the song ends the artist line, in the star's column; the artist shrinks first. */}
        <View className="flex-row items-center" style={{ gap: CELL }}>
          <MorphingPart part="artist" className="min-w-0 flex-1">
            <PlayerCrossfade {...swaps}>{artistCredit}</PlayerCrossfade>
          </MorphingPart>
          <ArrivingPart
            when="credits"
            className="items-center"
            style={adder === undefined ? NO_ADDER : { width: ADDER_COLUMN }}
          >
            <PlayerCrossfade
              opaque
              swapKey={adder === undefined ? "none" : `${adder.name} ${adder.photoUrl ?? ""}`}
            >
              {adder && <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />}
            </PlayerCrossfade>
          </ArrivingPart>
        </View>
        <ArrivingPart when="album">
          <PlayerSlot swapKey={notice ?? `album ${item.id}`}>
            {notice === null ? (
              <MetaLink
                label={album}
                fly={() => flyToAlbum(item.id)}
                open={openPlayingAlbum}
                hint={strings.playbackText.opensTheAlbum}
                timingKind="albumLink"
                marquee={marquee}
                line={2}
              />
            ) : (
              // Why playback stopped, in place of the album.
              <View>
                <Text
                  numberOfLines={2}
                  accessibilityLiveRegion="polite"
                  variant="body"
                  tone="secondary"
                >
                  {notice}
                </Text>
              </View>
            )}
          </PlayerSlot>
        </ArrivingPart>
      </View>
    </View>
  );
}
