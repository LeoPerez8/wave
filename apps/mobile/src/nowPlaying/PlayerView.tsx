import { useRenderCost } from "@/lib/renderCost";
import {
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
  streamedSongCover,
} from "@wave/core";
import { Image } from "expo-image";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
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
import { useCurrentTrackId } from "@/playback/hooks";
import { useNetworkSignal } from "@/playback/networkSignal";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { playerTrouble } from "@/playback/playbackStores";
import { queueState } from "@/playback/Queue";
import { queueTracks, type QueueTrack } from "@/playback/queueTracks";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useThemeColor } from "@/theme/useThemeColor";
import { useStreamedArtistLink } from "@/ytmusic/streamedArtist";

import { nowPlayingLibraryArtistLink } from "./artistLink";
import { usePlayingYtSong } from "./hooks";
import { MarqueeText, useMarqueeGroup, type MarqueeGroup } from "./Marquee";
import { adderMock, usePlayingAdder } from "./playingAdder";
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
 * Album art at the largest square the space allows, the same size playing or
 * paused. It's only a picture: a tap does nothing, and a drag down closes Now
 * Playing through the sheet.
 */
function NowPlayingArtwork({ uri, signal, streamed }: ArtworkProps) {
  const { strings } = useLocalisation();
  const mockAdder = usePlayingAdder();
  const [box, setBox] = useState(lastBox);
  const reduceMotion = useReducedMotion();
  const [fill, tertiary] = useThemeColor(["fill", "tertiary"]);
  const look = HELD_UP_LOOK[signal];
  const saturate = useSharedValue(look.saturate);
  const brightness = useSharedValue(look.brightness);
  useEffect(() => {
    const ease = (to: number) =>
      reduceMotion ? to : withTiming(to, { duration: HELD_UP_EASE_MS });
    saturate.set(ease(look.saturate));
    brightness.set(ease(look.brightness));
  }, [look.saturate, look.brightness, reduceMotion, saturate, brightness]);

  const style = useAnimatedStyle(() => {
    const s = saturate.get();
    const b = brightness.get();
    return {
      // No filter at all while the colour is whole.
      filter: s === 1 && b === 1 ? [] : [{ saturate: s }, { brightness: b }],
    };
  });
  const size = Math.max(0, Math.min(box.width, box.height));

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
      <Animated.View
        accessible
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
            transition={240}
            accessibilityIgnoresInvertColors
          />
        )}
        {adderMock() === "c" && mockAdder !== undefined ? (
          <View style={{ position: "absolute", right: CELL * 1.5, bottom: CELL * 1.5, borderRadius: 999, borderWidth: 2, borderColor: "rgba(0,0,0,0.35)" }}>
            <MemberCircle initial={mockAdder.initial} photoUrl={mockAdder.photoUrl} size="sheet" />
          </View>
        ) : null}
      </Animated.View>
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
}: LinkProps) {
  const text = (
    <MarqueeText
      text={label}
      group={marquee}
      index={line}
      kind="detail"
      standalone={open === null}
    />
  );
  if (open === null) return text;
  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={label}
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
 * state. A star that fills from a tap on the empty star asks for the star's pop.
 */
function useNowPlayingStar(): {
  song: string | null;
  favorite: boolean;
  disabled: boolean;
  star: () => void;
} {
  const trackId = useCurrentTrackId();
  const ytSong = usePlayingYtSong(trackId);
  const target = usePlayingSongTarget(trackId, ytSong);
  const subject = playingStarSubject(trackId, usePlayingStarAnswer(target));
  const favorite = useScopedSongStarred(subject.track, subject.video, subject.saved);
  const star = (): void => {
    if (target === null) return;
    if (!favorite) starPop.ask(target.trackId);
    void nowPlayingSongActions.star(target).catch(songActionFailed);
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

type StreamedCover = { key: string; thumb: string | null };

const subscribeQueueAndTracks = subscribeAll(queueState, queueTracks);

/**
 * A streamed song's cover for Now Playing: the player item [itemKey]'s key and
 * its song's small thumbnail (the cached one, else the list's cover, which
 * the rows cached), found by the queue entry the item is; null for a Library
 * track.
 */
const useStreamedCover = (itemKey: string): StreamedCover | null => {
  const track = useSyncExternalStore(subscribeQueueAndTracks, () => {
    const trackId = queueState.get().entries.find((entry) => entry.key === itemKey)?.trackId;
    if (trackId === undefined || parseTrackId(trackId)?.kind !== "yt") return null;
    return queueTracks.get().get(trackId) ?? null;
  });
  const streamed = track !== null;
  const thumb =
    track === null
      ? null
      : (track.thumbPath ?? (track.ytSong === undefined ? null : streamedSongCover(track.ytSong)));
  return useMemo(() => (streamed ? { key: itemKey, thumb } : null), [streamed, itemKey, thumb]);
};

/** The queue's details of the current track when it's a YT Music song (streamed), else null. */
const useStreamedTrack = (): QueueTrack | null => {
  const trackId = useCurrentTrackId();
  return useSyncExternalStore(queueTracks.subscribe, () =>
    trackId !== null && parseTrackId(trackId)?.kind === "yt"
      ? (queueTracks.get().get(trackId) ?? null)
      : null,
  );
};

type Props = {
  item: NonNullable<PlaybackState["item"]>;
  details: TrackDetails | null;
};

/** The Related chevron's box: the title's line height, so the line is no taller for it. */
const CHEVRON = 26;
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
  const { strings } = useLocalisation();
  useRenderCount("PlayerView");
  useRenderCost("PlayerView");
  const title = item.title ?? strings.playbackText.unknownTitle;
  const adder = usePlayingAdder();
  const mock = adderMock();
  const artist = details?.artist ?? item.artist ?? strings.playbackText.unknownArtist;
  const album = details?.album ?? item.album ?? strings.playbackText.unknownAlbum;
  const failure = useSyncExternalStore(playbackState.subscribe, playbackState.get);
  const notice = playerNotice(playerTrouble(failure), strings);
  const { signal } = useNetworkSignal();
  const titleStyle = useHeldUpTitleStyle("foreground", networkSignalHoldsUp(signal));
  // Title, artist and album scroll together when too long (the notice in the album's place doesn't).
  const marquee = useMarqueeGroup([title, artist, notice === null ? album : null]);
  // Read ahead, so the screens open header-first; only while the sheet is
  // shown, so track changes behind a closed Now Playing don't pay for it.
  const shown = useNowPlayingShown();
  // One artist opens straight away, several open the choice Go to Artist
  // offers; on an artist's page, they're left out (Core's `artistLink`).
  // Followed only while shown: navigation under a closed Now Playing doesn't render it.
  const here = useCurrentPath(shown);
  const currentTrackId = useCurrentTrackId();
  const parsedTrack = currentTrackId === null ? null : parseTrackId(currentTrackId);
  const artistTo = details === null ? undefined : artistLink(details.artistIds, here);
  const links = useLinkRows(
    shown ? details?.albumId : undefined,
    shown && artistTo?.kind === "open" ? artistTo.artistId : undefined,
  );
  // A streamed song's artists are names (Core's `streamedArtistLink`); saved before they
  // were kept, its credit stands for them.
  const streamed = useStreamedTrack();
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
  const streamedCover = useStreamedCover(item.id);
  const relatedChevron = nowPlayingRelatedChevronShown("song", useYtMusicEnabled());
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
              showError(
                strings.playbackText.couldntOpenTheArtist,
                error ?? strings.playbackText.theSongIsNoLongerInTheLibrary,
              );
            },
          }).open();
        };
  return (
    <View className="flex-1" style={{ gap: CELL * 4 }}>
      <NowPlayingArtwork uri={item.artworkUri} signal={signal} streamed={streamedCover} />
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
        {mock === "a" && adder !== undefined ? (
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <View className="min-w-0 flex-1">
        <MetaLink
          label={artist}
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
            <View style={{ width: CELL * 5, alignItems: "center" }}>
              <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
            </View>
          </View>
        ) : mock === "d" && adder !== undefined ? (
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
            <View className="min-w-0 flex-1">
        <MetaLink
          label={artist}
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
          </View>
        ) : (
        <MetaLink
          label={artist}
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
        )}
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
        {mock === "b" && adder !== undefined ? (
          <View className="flex-row items-center" style={{ gap: CELL }}>
            <MemberCircle initial={adder.initial} photoUrl={adder.photoUrl} />
            <Text numberOfLines={1} variant="body" tone="secondary">
              {strings.collaborativePage.addedBy(adder.name)}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
