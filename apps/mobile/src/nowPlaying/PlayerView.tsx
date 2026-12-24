import { useRenderCost } from "@/lib/renderCost";
import {
  currentEntry,
  networkSignalHoldsUp,
  nowPlayingRelatedChevronShown,
  playerNotice,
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
  createStarPop,
  largeCoverRadius,
  parseTrackId,
  playingStarSubject,
  spokenWithAdder,
} from "@wave/core";
import { Image } from "expo-image";
import { useEffect, useMemo, useRef, useState, type ReactNode, lazy, Suspense } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { useSongArtwork } from "@/catalog/songArtwork";
import { HELD_UP_EASE_MS, useHeldUpTitleStyle } from "@/catalog/WavyUnderline";
import { Text } from "@/components/Text";
import { subscribeAll } from "@wave/client/externalStore";
import { followArtistLink, followStreamedArtistLink } from "@/library/ArtistChoice";
import { useScopedSongStarred } from "@/library/favorites";
import { useLinkRows } from "@/library/hooks";
import { LibraryStore } from "@/library/LibraryStore";
import { type TrackDetails } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { showError } from "@/overlay/alert";
import { openAlbum, useCurrentPath } from "@/library/routes";
import { Press } from "@/motion/Press";
import { IconButton } from "@/components/IconButton";
import { useRenderCount } from "@/perf/perf";
import { useFollowWhileShown } from "./closedFollow";
import { CoverPress } from "./CoverPress";
import { useParty } from "@/party/party";
import { networkSignalState } from "@/playback/networkSignal";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { playerTrouble } from "@/playback/playbackStores";
import { queueState } from "@/playback/Queue";
import { queueTracks, type QueueTrack } from "@/playback/queueTracks";
import { useStreamedAlbumCover } from "@/playback/streamedAlbumCover";
import { useCoverGestures } from "@/settings/coverGestures";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";
import { useStreamedArtistLink } from "@/ytmusic/streamedArtist";

import { nowPlayingLibraryArtistLink } from "./artistLink";
import { usePlayingYtSong } from "./hooks";
import { MarqueeText, useMarqueeGroup, type MarqueeGroup } from "./Marquee";
import { usePlayingAdder } from "./playingAdder";
import { MemberCircle } from "@/catalog/MemberCircle";
import { openRelated } from "./openRelated";
import {
  nowPlayingSongActions,
  songActionFailed,
  usePlayingStarAnswer,
  usePlayingSongTarget,
} from "./playingSong";
import {
  closeNowPlaying,
  closeNowPlayingForLink,
  failNowPlayingLink,
  revealNowPlayingLink,
  useNowPlayingShown,
} from "./sheet";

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
};

/**
 * The cover with Cover gestures on (`CoverPress`): the star it adds to is Now Playing's own.
 */
function GestureCover({
  size,
  shown,
  heldUp,
  children,
}: {
  size: number;
  shown: boolean;
  heldUp: boolean;
  children: ReactNode;
}) {
  const { favorite, disabled, star } = useNowPlayingStar();
  return (
    <CoverPress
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

/**
 * Album art at the largest square the space allows. With Cover gestures off
 * it's only a picture, the same size playing or paused: a tap does nothing,
 * and a drag down closes Now Playing through the sheet. With it on, a tap,
 * a double-tap and a hold act on the song (`GestureCover`).
 */
function NowPlayingArtwork({ uri, signal, streamed, shown }: ArtworkProps) {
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
  // PROTOTYPE: the edge-to-edge cover, for the owner to judge on the canvas. "whole" keeps the
  // square, down to the title; "fill" starts at the top of the screen and crops the sides.
  const edge = (globalThis as { __edgeCover?: "whole" | "fill" | "top" }).__edgeCover;
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const groundColour = useThemeColor("background");
  const edgeTop = insets.top + CELL * 8;
  const edgeHeight = edge === "fill" ? edgeTop + box.height + CELL * 2 : windowWidth;
  // A party's QR code takes the cover's place until Show Cover (#48).
  const party = useParty();

  const cover =
    shown && party?.qrShown === true ? (
      <Suspense fallback={null}>
        <PartyQrCover party={party} size={size} />
      </Suspense>
    ) : (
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
            // A large cover's corner.
            borderRadius: largeCoverRadius(size),
            overflow: "hidden",
          },
          style,
        ]}
      >
        {streamed !== null && streamed.thumb !== null ? (
          <Image
            key={`thumb-${streamed.key}`}
            source={{ uri: streamed.thumb }}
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
            style={{ width: size, height: size }}
            contentFit="cover"
            transition={catchUp ? 0 : 240}
            recyclingKey={uri}
            accessibilityIgnoresInvertColors
          />
        )}
      </Animated.View>
    );

  if (edge !== undefined && uri !== null)
    return (
      <View
        className="flex-1"
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          if (width > 0 && height > 0) setBox({ width, height });
        }}
      >
        <View
          accessibilityRole="image"
          accessibilityLabel={strings.playbackText.cover}
          style={{
            position: "absolute",
            top: edge !== "whole" ? -edgeTop : box.height + CELL * 2 - windowWidth,
            left: -grid.margin,
            width: windowWidth,
            height: edgeHeight,
          }}
        >
          <Image
            source={{ uri }}
            style={{ width: windowWidth, height: edgeHeight }}
            contentFit="cover"
          />
          <View
            style={{
              position: "absolute",
              inset: 0,
              backgroundImage: [
                {
                  type: "linear-gradient" as const,
                  direction: "to bottom",
                  colorStops: (edge === "top"
                    ? // The whole square from the top of the screen, its foot fading late and fast.
                      ([
                        ["99", 0],
                        ["8c", 9],
                        ["40", 15],
                        ["00", 24],
                        ["00", 72],
                        ["73", 88],
                        ["ff", 100],
                      ] as const)
                    : edge === "fill"
                      ? ([
                          // Under the top buttons' discs, only the status bar needs a shade.
                          ...((globalThis as { __edgeTop?: "discs" | "fade" }).__edgeTop === "fade"
                            ? ([
                                ["b8", 0],
                                ["a6", 12],
                                ["99", 19],
                                ["59", 27],
                                ["1f", 34],
                                ["00", 40],
                              ] as const)
                            : ([
                                ["99", 0],
                                ["8c", 7],
                                ["40", 12],
                                ["00", 19],
                              ] as const)),
                          ["00", 55],
                          ["66", 74],
                          ["d9", 90],
                          ["ff", 100],
                        ] as const)
                      : ([
                          ["ff", 0],
                          ["b3", 7],
                          ["00", 24],
                          ["00", 66],
                          ["8c", 84],
                          ["ff", 100],
                        ] as const)
                  ).map(([alpha, at]) => ({
                    color: `${groundColour}${alpha}`,
                    positions: [`${at}%`],
                  })),
                },
              ],
            }}
          />
        </View>
      </View>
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
      {gestures && party?.qrShown !== true ? (
        <GestureCover size={size} shown={shown} heldUp={networkSignalHoldsUp(signal)}>
          {cover}
        </GestureCover>
      ) : (
        cover
      )}
    </View>
  );
}

type LinkProps = {
  label: string;
  /** Opens the screen; artist credits can be read on the tap. */
  open: (() => void) | null;
  hint: string;
  timingKind: "artistLink" | "albumLink";
  revealsCurrentScreen?: boolean;
  /** The scrolling lines it belongs to, and its place among them. */
  marquee: MarqueeGroup;
  line: number;
  /** What TalkBack reads, when more than [label]: the artist line ends with who added the song. */
  spoken?: string;
};

/** A line of metadata that opens its album or artist screen; a long one scrolls. */
function MetaLink({
  label,
  open,
  hint,
  timingKind,
  revealsCurrentScreen,
  marquee,
  line,
  spoken,
}: LinkProps) {
  const text = (
    <MarqueeText
      text={label}
      group={marquee}
      index={line}
      kind="detail"
      standalone={open === null && spoken === undefined}
    />
  );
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
        if (revealsCurrentScreen) closeNowPlaying();
        else {
          beginTiming(timingKind, label);
          closeNowPlayingForLink(open);
        }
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
  return { song: target?.trackId ?? null, favorite, disabled: target === null, star };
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
  const { song, favorite, disabled, star } = useNowPlayingStar();
  const scale = useSharedValue(1);
  useEffect(() => {
    // Told every song and fill the star shows, so a fill asked for is forgotten with its song.
    if (!starPop.show(song, favorite) || reduceMotion) return;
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
        <Animated.View style={popStyle}>
          {favorite ? (
            <IconStarFilled size={ICON.button.size} color={highlight} />
          ) : (
            <IconStar size={ICON.button.size} color={highlight} strokeWidth={ICON.button.stroke} />
          )}
        </Animated.View>
      )}
    </IconButton>
  );
}

/** The square album cover a streamed song's video is filed under (#2451), asked at playback's size. */
type StreamedCover = { key: string; thumb: string | null; album: string | null };

const subscribeQueueAndTracks = subscribeAll(queueState, queueTracks);

/**
 * A streamed song's cover for Now Playing: the player item [itemKey]'s key and
 * its song's small thumbnail (the cached one, else the list's cover, which
 * the rows cached), found by the queue entry the item is; null for a Library
 * track.
 */
const useStreamedCover = (itemKey: string, shown: boolean): StreamedCover | null => {
  const track = useFollowWhileShown(
    subscribeQueueAndTracks,
    () => {
      const trackId = queueState.get().entries.find((entry) => entry.key === itemKey)?.trackId;
      if (trackId === undefined || parseTrackId(trackId)?.kind !== "yt") return null;
      return queueTracks.get().get(trackId) ?? null;
    },
    shown,
    itemKey,
  );
  const streamed = track !== null;
  const thumb = track === null ? null : (track.thumbPath ?? null);
  // A song known by its video shows its album's square cover once found, as the rows do.
  const album = useStreamedAlbumCover(shown ? track : null);
  return useMemo(
    () => (streamed ? { key: itemKey, thumb, album } : null),
    [streamed, itemKey, thumb, album],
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
/** What its touch target gains on each side, to reach 48. */
const CHEVRON_SLOP = (48 - CHEVRON) / 2;

/**
 * The player: the artwork as large as it fits, then the title, with the
 * chevron that opens Related right after it and the favorite star at the
 * line's end, the artist and the album. The chevron shows with YouTube Music
 * on (Core's `nowPlayingRelatedChevronShown`); a long title scrolls in the
 * space before it. Artist and album open
 * their screens; a streamed song's artist opens integrated (their Library
 * page, else the YouTube Music artist page) while YT Music is on.
 */
export function PlayerView({ item, details }: Props) {
  const { strings, language } = useLocalisation();
  useRenderCount("PlayerView");
  useRenderCost("PlayerView");
  const title = item.title ?? strings.playbackText.unknownTitle;
  const shown = useNowPlayingShown();
  const adder = usePlayingAdder(shown);
  const artist = details?.artist ?? item.artist ?? strings.playbackText.unknownArtist;
  const album = details?.album ?? item.album ?? strings.playbackText.unknownAlbum;
  const failure = useFollowWhileShown(playbackState.subscribe, playbackState.get, shown);
  const notice = playerNotice(playerTrouble(failure), strings);
  const { signal } = useFollowWhileShown(
    networkSignalState.subscribe,
    networkSignalState.get,
    shown,
  );
  const titleStyle = useHeldUpTitleStyle("foreground", networkSignalHoldsUp(signal), shown);
  // Title, artist and album scroll together when too long (the notice in the album's place doesn't).
  const marquee = useMarqueeGroup([title, artist, notice === null ? album : null]);
  // Read ahead, so the screens open header-first; only while the sheet is
  // shown, so track changes behind a closed Now Playing don't pay for it.
  // One artist opens straight away, several open the choice Go to Artist
  // offers; on an artist's page, they're left out (Core's `artistLink`).
  // Followed only while shown: navigation under a closed Now Playing doesn't render it.
  const here = useCurrentPath(shown);
  const currentTrackId = useVisibleTrackId(shown);
  const parsedTrack = currentTrackId === null ? null : parseTrackId(currentTrackId);
  const artistTo = details === null ? undefined : artistLink(details.artistIds, here);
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
  const streamedCover = useStreamedCover(item.id, shown);
  const ytMusic = useYtMusicEnabled();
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
            here,
            read: (id) =>
              appRuntime.runPromise(
                // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
                LibraryStore.use((store) => store.trackDetails(id)),
              ),
            follow: (link) => followArtistLink(link, links.artist),
            reveal: () => revealNowPlayingLink(timingId),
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
  return (
    <View
      className="flex-1"
      style={{
        gap: CELL * 4,
        // PROTOTYPE: the uncropped cover ends higher, so the credits move up toward it.
        paddingBottom:
          (globalThis as { __edgeCover?: string }).__edgeCover === "top" ? CELL * 5 : 0,
      }}
    >
      <NowPlayingArtwork
        shown={shown}
        uri={streamedCover?.album ?? missingCover ?? itemCover ?? null}
        signal={signal}
        streamed={streamedCover}
      />
      <View style={{ gap: CELL }}>
        <View className="flex-row items-center" style={{ gap: CELL }}>
          <View className="min-w-0 flex-1 flex-row items-center">
            {/* Shrinks to the space the chevron leaves: the title scrolls inside it. */}
            <View style={{ flexShrink: 1, minWidth: 0 }}>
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
            </View>
            {relatedChevron && (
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
            )}
          </View>
          <FavoriteStar title={title} />
        </View>
        {/* Who added the song ends the artist line, in the star's column; the artist shrinks first. */}
        <View className="flex-row items-center" style={{ gap: CELL }}>
          <View className="min-w-0 flex-1">
            <MetaLink
              label={artist}
              spoken={
                adder === undefined ? undefined : spokenWithAdder(artist, adder.name, language)
              }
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
              revealsCurrentScreen={
                openLocalArtist !== null
                  ? details !== null && details.artistIds.length > 0 && artistTo === undefined
                  : streamedTo?.kind === "here"
              }
            />
          </View>
          {adder !== undefined && (
            <View className="items-center" style={{ width: ADDER_COLUMN }}>
              <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
            </View>
          )}
        </View>
        {notice === null ? (
          <MetaLink
            label={album}
            open={details === null ? null : () => openAlbum(details.albumId, links.album)}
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
      </View>
    </View>
  );
}
