import { LiquidDrag } from "@/motion/LiquidDrag";
import { LiquidSwap, ORBIT_DURATION } from "@/motion/Liquid";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import {
  ICON,
  MOTION_MS,
  UNDERLINE_WAVE,
  UNKNOWN_SONG_TITLE,
  currentEntry,
  RADIUS,
  editOtherOrbitsChoice,
  fullRadius,
  foldAccentsAndCase,
  orbitSongCover,
  parseTrackId,
  recordingKey,
  type OrbitSong,
  resolveSkipSwipe,
  type ListeningLine,
  type OrbitCoverFound,
  type OtherOrbitsEditEntry,
  type ServedOrbit,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useFocusEffect } from "expo-router";
import {
  memo,
  type ReactNode,
  useRef,
  useLayoutEffect,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { type ScrollViewInstance, useWindowDimensions, View } from "react-native";
import { Crossfade } from "@/motion/Crossfade";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionRow } from "@/motion/MotionRow";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { useGlide } from "@/motion/useGlide";
import { tileTransition } from "@/motion/rowTransition";
import { LateShelf } from "./ShelfSlot";
import Animated, {
  useAnimatedStyle,
  LayoutAnimationConfig,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

import { whenFree } from "@/lib/backgroundWork";
import { countInteraction } from "@/lib/interactionCounts";
import { heldTouchFree } from "@/motion/heldTouchFree";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { useOwnAccount } from "@/sync/ownAccount";
import { textStyle } from "@/components/textVariants";
import { TextField } from "@/components/TextField";
import { homeSongGrid } from "./homeOpening";
import { HomeSongGrid } from "./HomeSongGrid";
import { SongCard } from "@/catalog/cards/SongCard";
import { CELL, FOOTNOTE_LINE, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { ArrangementEditor } from "@/components/ArrangementEditor";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { NativeWaveUnderline } from "@/glass/waveGlass";
import { useScreenSight, useSightedSelector } from "@/lib/screenSight";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { openOverlay } from "@/overlay/overlay";
import { LibraryStore } from "@/library/LibraryStore";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { openMixedSongActions, type ListedSong } from "@/songs/mixedSongs";
import { playDiscoverSongs, playTrackIds } from "@/playback/actions";
import { openQueuedSongActions } from "@/playback/ActionsMenu";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import { runMagicQueueStart } from "@/playback/magicQueueStart";
import { startOrbitMagicQueue } from "@/playback/orbitMagicQueue";
import {
  openOrbitSongActions,
  openOrbitSongMenu,
  playOrbitSong,
  readOrbitTiles,
  type OrbitTile,
  type OrbitTiles,
} from "@/playback/orbitSongActions";
import { type HomeSelection, useHomeTiles } from "@/selection/useHomeSelection";
import { AccountPhoto } from "@/settings/AccountPhoto";
import { useWaveSignedIn } from "@/sync/waveSignedIn";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  currentOtherOrbits,
  otherOrbitsShownFor,
  setOtherOrbitsChoice,
  useOtherOrbits,
} from "./otherOrbitsStore";

/** A carousel head's photo: a size under a row's, beside the name. */
const HEAD_PHOTO = CELL * 4;
/** The invitation's faces, overlapping, each in a ring of the card's ground. */
const FACE = CELL * 5;
const RING = CELL / 4;
const FACE_OVERLAP = CELL * 1.5;
const CARD_PADDING = CELL * 2.5;
/** The invitation's faces: the first few people who could show. */
const INVITATION_FACES = 4;

/** The taste a Magic Queue from [orbit] follows, and the songs its menus are for. */
const orbitOwner = (orbit: ServedOrbit) => ({
  accountId: orbit.accountId,
  name: orbit.name,
  photo: orbit.photo,
  summary: orbit.summary,
});

/** Starts a queue from the tapped song, guided by the selected person. */
const startOrbitQueue = (orbit: ServedOrbit, which: number): void =>
  runMagicQueueStart(startOrbitMagicQueue(orbitOwner(orbit), which));

const NO_TILES: readonly OrbitTile[] = [];

const WAVE_HEIGHT = 2 * UNDERLINE_WAVE.amplitude + UNDERLINE_WAVE.stroke;

/**
 * Whether Home is in sight (focused, not under a pushed screen or Now Playing, the app in
 * front): spec › Performance rules 1, "Unseen is idle".
 */
const useHomeSeen = (): boolean => {
  const sight = useScreenSight();
  const subscribe = useCallback(
    (onChange: () => void) => sight.subscribe(() => onChange()),
    [sight],
  );
  return useSyncExternalStore(subscribe, sight.visible);
};

/** The native playing-song wave follows this person's activity, independently of our player. */
function LiveUnderline() {
  const colour = useThemeColor("highlight");
  const reduced = useReducedMotion();
  const visible = useHomeSeen();
  return (
    <NativeWaveUnderline
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      color={colour}
      animating={visible && !reduced}
      style={{ position: "absolute", left: 0, right: 0, bottom: -1, height: WAVE_HEIGHT }}
    />
  );
}

/** The wave under a name, fading in and out as that person starts and stops listening. */
const LivePresence = ({ live }: { live: boolean }) => (
  <MotionPresence shown={live} fades style={OVER_NAME}>
    <LiveUnderline />
  </MotionPresence>
);
const OVER_NAME = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

/** A restored or buffering queue entry alone is no evidence that the owner heard it. */
const heardHere = (state: PlaybackState) =>
  state.isPlaying || (state.listening?.listenedMs ?? 0) > 0 ? state.item : null;

/** One activity snapshot drives the owner's wave, TalkBack label and selected line. */
const useOwnActivity = () => {
  const item = useSightedSelector(playbackState, heardHere);
  const playing = useSightedSelector(playbackState, (state) => state.isPlaying);
  const entry = useSightedSelector(queueState, currentEntry);
  if (!item?.title || !entry || entry.key !== item.id) {
    // Wait for native playback and the queue to agree before showing a live song.
    return playing ? ({ kind: "pending" } as const) : ({ kind: "history" } as const);
  }
  return { kind: playing ? "listening" : "listened", item, title: item.title, entry } as const;
};
type OwnActivity = ReturnType<typeof useOwnActivity>;

const listeningContext = { kind: "listeningNow", id: null } as const;

/** A stream or removed recording can still use the same video/search and menu as a friend's song. */
const orbitRecording = (
  title: string,
  credit: string,
  album: string | null,
  videoId: string | null,
  key: string | null = null,
  durationMs: number | null = null,
): OrbitSong => ({
  title,
  credit,
  album,
  albumArtist: credit,
  videoId,
  durationMs,
  recordingKey:
    key ?? recordingKey({ title, album, albumArtist: credit, discNumber: null, trackNumber: null }),
});

function ListeningLineRow({
  name,
  line,
  onPress,
  onLongPress,
}: {
  name: string | null;
  line: { kind: ListeningLine["kind"]; song: { title: string; credit: string } };
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const reduced = useReducedMotion();
  const visible = useHomeSeen();
  const live = line.kind === "listening";
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={text.lineLabel(name, line)}
      onPress={onPress}
      onLongPress={onLongPress}
      depth={0.02}
    >
      <Animated.View
        key={text.line(line)}
        entering={visible && !reduced ? enterContent : undefined}
        exiting={visible && !reduced ? leaveContent : undefined}
      >
        <Text
          variant="footnote"
          tone={live ? "highlight" : "secondary"}
          weight={live ? 500 : 400}
          numberOfLines={1}
        >
          {text.line(line)}
        </Text>
      </Animated.View>
    </Press>
  );
}

const lastHeard = libraryQuery(
  "home:orbit:lastHeard",
  { plays: true, tracks: true },
  Effect.flatMap(LibraryStore, (store) => store.latestListeningHistory),
  { keepsSame: true },
);

/** Query a single counted play only while the owner is selected without a played queue entry. */
function LastHeardLine() {
  const play = useLibraryQuery(lastHeard, null);
  const { strings } = useLocalisation();
  if (!play || play.snapshot.title === UNKNOWN_SONG_TITLE) return null;
  const line = {
    kind: "listened",
    song: {
      title: play.snapshot.title,
      credit: play.snapshot.artist || strings.playbackText.unknownArtist,
    },
  } as const;
  const song: ListedSong | null =
    play.song && play.song.path !== null
      ? { source: "library", track: play.song }
      : play.streamedSong
        ? { source: "stream", song: play.streamedSong }
        : null;
  if (!song) {
    const removed = orbitRecording(
      line.song.title,
      play.snapshot.artist,
      play.snapshot.album,
      play.videoId,
      play.recordingKey,
      play.durationMs,
    );
    return (
      <ListeningLineRow
        name={null}
        line={line}
        onPress={() => void playOrbitSong(removed)}
        onLongPress={() => openOrbitSongMenu(removed)}
      />
    );
  }
  return (
    <ListeningLineRow
      name={null}
      line={line}
      onPress={() => void playDiscoverSongs([song], 0, listeningContext)}
      onLongPress={() => openMixedSongActions(song)}
    />
  );
}

function OwnActivityLine({ activity }: { activity: OwnActivity }) {
  const { strings } = useLocalisation();
  if (activity.kind === "pending") return null;
  if (activity.kind === "history") return <LastHeardLine />;
  const { item, title, entry } = activity;
  const play = () => {
    const ref = parseTrackId(entry.trackId);
    if (ref?.kind === "library") return void playTrackIds([ref.id], new Set(), 0, listeningContext);
    void playOrbitSong(
      orbitRecording(title, item.artist ?? "", item.album ?? null, ref?.videoId ?? null),
    );
  };
  return (
    <ListeningLineRow
      name={null}
      line={{
        kind: activity.kind,
        song: { title, credit: item.artist || strings.playbackText.unknownArtist },
      }}
      onPress={play}
      onLongPress={() => openQueuedSongActions(entry.trackId)}
    />
  );
}

function ListeningSlot({
  selected,
  activity,
}: {
  activity: OwnActivity;
  selected: { orbit: ServedOrbit; line: ListeningLine | null } | undefined;
}) {
  const { fontScale } = useWindowDimensions();
  const line = selected?.line;
  return (
    <View style={{ minHeight: Math.ceil(FOOTNOTE_LINE * Math.max(1, fontScale)) }}>
      <LayoutAnimationConfig skipEntering>
        {selected === undefined ? (
          <OwnActivityLine activity={activity} />
        ) : (
          line && (
            <ListeningLineRow
              name={selected.orbit.name}
              line={line}
              onPress={() => void playOrbitSong(line.song)}
              onLongPress={() => openOrbitSongMenu(line.song)}
            />
          )
        )}
      </LayoutAnimationConfig>
    </View>
  );
}

/**
 * The songs of [orbit] as Home's selection sees them: read on its menu's
 * Select, or once Home selects, and reported to the selection from then on.
 */
function useOrbitTiles(orbit: ServedOrbit, selection: HomeSelection) {
  const [read, setRead] = useState<{ orbit: ServedOrbit; tiles: OrbitTiles } | null>(null);
  const tiles = read?.orbit === orbit ? read.tiles : null;
  const { selecting } = selection;
  useEffect(() => {
    if (!selecting || tiles !== null) return;
    let live = true;
    void readOrbitTiles(orbitOwner(orbit)).then((found) => {
      if (live && found !== null) setRead({ orbit, tiles: found });
    });
    return () => {
      live = false;
    };
  }, [selecting, tiles, orbit]);
  const shown = useMemo(
    () => tiles?.filter((tile): tile is OrbitTile => tile !== null) ?? NO_TILES,
    [tiles],
  );
  useHomeTiles(selection, shown);
  return {
    tiles,
    /** Starts Home's selection with [tile], from the songs its menu read. */
    select: (found: OrbitTiles, tile: OrbitTile) => {
      setRead({ orbit, tiles: found });
      selection.start(tile);
    },
  };
}

type Covers = ReadonlyMap<string, OrbitCoverFound>;

/** A cover lookup can replace the whole map. Only the nine displayed covers matter. */
const sameCovers = (orbit: ServedOrbit, before: Covers, after: Covers): boolean =>
  before === after ||
  orbit.summary.orbit.every((song) => {
    const a = before.get(song.recordingKey);
    const b = after.get(song.recordingKey);
    return a === b || orbitSongCover(song, a ?? {}) === orbitSongCover(song, b ?? {});
  });

/** The live line can change every minute without rebuilding the song cards. */
const OrbitSongs = memo(
  function OrbitSongs({
    orbit,
    covers,
    selection,
  }: {
    orbit: ServedOrbit;
    covers: Covers;
    selection: HomeSelection;
  }) {
    const { strings } = useLocalisation();
    const text = strings.home.otherOrbits;
    const { tiles, select } = useOrbitTiles(orbit, selection);
    const { selecting } = selection;
    const { width, fontScale } = useWindowDimensions();
    const [available, setAvailable] = useState(width - 2 * grid.margin);
    const { size, columns } = homeSongGrid(available, fontScale);
    return (
      <View onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}>
        <HomeSongGrid columns={columns} width={available}>
          {orbit.summary.orbit.map((song, index) => {
            const tile = tiles?.[index] ?? null;
            return (
              // A summary can name one recording twice: each place fades to its next song.
              <Crossfade key={index} opaque swapKey={song.recordingKey}>
                <SongCard
                  cancelOnDrag
                  title={song.title}
                  artist={song.credit}
                  artworkUri={orbitSongCover(song, covers.get(song.recordingKey) ?? {})}
                  size={size}
                  overlay
                  label={text.startFrom(song.title, song.credit, orbit.name)}
                  checked={selecting ? tile !== null && selection.isChecked(tile) : undefined}
                  onPress={() => {
                    if (!selecting) startOrbitQueue(orbit, index);
                    else if (tile !== null) selection.toggle(tile);
                  }}
                  onLongPress={
                    selecting
                      ? undefined
                      : () =>
                          openOrbitSongActions(
                            orbitOwner(orbit),
                            index,
                            () => startOrbitQueue(orbit, index),
                            selection.enabled ? select : undefined,
                          )
                  }
                />
              </Crossfade>
            );
          })}
        </HomeSongGrid>
      </View>
    );
  },
  (before, after) =>
    before.orbit === after.orbit &&
    before.selection === after.selection &&
    sameCovers(before.orbit, before.covers, after.covers),
);

/** A face of the invitation's cluster, ringed in the card's ground so the overlap reads. */
function Face({ orbit, index }: { orbit: ServedOrbit; index: number }) {
  const outer = FACE + RING * 2;
  return (
    <View
      className="bg-fill"
      style={{
        width: outer,
        height: outer,
        borderRadius: fullRadius(outer),
        padding: RING,
        marginLeft: index === 0 ? 0 : -FACE_OVERLAP,
      }}
    >
      <AccountPhoto name={orbit.name} photoUrl={orbit.photo} size={FACE} ground="separator" />
    </View>
  );
}

/**
 * The card in place of the carousels while nobody chosen shows: the public
 * profiles' faces, what the section does, and Choose People, which opens Edit.
 */
function Invitation({ edit }: { edit: readonly OtherOrbitsEditEntry[] }) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const faces = edit
    .flatMap((entry) => (entry.available && entry.served !== null ? [entry.served] : []))
    .slice(0, INVITATION_FACES);
  return (
    <View
      className="bg-fill"
      style={{ borderRadius: RADIUS.overlay, padding: CARD_PADDING, gap: CELL * 2 }}
    >
      <View
        className="flex-row"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {faces.map((orbit, index) => (
          <Face key={orbit.accountId} orbit={orbit} index={index} />
        ))}
      </View>
      <View style={{ gap: CELL / 2 }}>
        <Text variant="title3" weight={500} accessibilityRole="header">
          {text.invitationTitle}
        </Text>
        <Text variant="footnote" tone="secondary">
          {text.invitation}
        </Text>
      </View>
      <View className="items-start">
        <TextButton label={text.choosePeople} onPress={openOtherOrbitsEditor} />
      </View>
    </View>
  );
}

/** A person's photo leading their row in Edit, faded when they can't show. */
function EditorPhoto({ entry }: { entry: OtherOrbitsEditEntry }) {
  return (
    <View style={{ marginRight: CELL * 1.5, opacity: entry.available ? 1 : 0.5 }}>
      <AccountPhoto
        name={entry.served?.name ?? ""}
        photoUrl={entry.served?.photo ?? null}
        size={HEAD_PHOTO}
      />
    </View>
  );
}

/** Edit's card: the chosen people (drag, remove), then the others who could show (add). */
function OtherOrbitsEditorCard({ done }: { done: (chosen: readonly string[]) => void }) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    currentOtherOrbits()
      .edit.filter((entry) => entry.chosen)
      .map((entry) => entry.accountId),
  );
  const { edit } = otherOrbitsShownFor(chosen);
  const byId = new Map(edit.map((entry) => [entry.accountId, entry]));
  const hidden = edit.filter((entry) => !entry.chosen).map((entry) => entry.accountId);
  const photos = new Map(
    edit.map((entry) => [entry.accountId, <EditorPhoto key={entry.accountId} entry={entry} />]),
  );
  return (
    <>
      <View style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}>
        <Text accessibilityRole="header" variant="title2">
          {strings.home.sections["in-your-orbit"]}
        </Text>
      </View>
      <ArrangementEditor
        shown={chosen}
        hidden={hidden}
        title={(id) => byId.get(id)?.served?.name ?? text.notServed}
        detail={(id) => (byId.get(id)?.available === false ? text.unavailable : null)}
        leading={(id) => photos.get(id)}
        place={text.place}
        hiddenHeading={text.notChosen}
        note={text.editNote}
        edit={(change) => setChosen((current) => editOtherOrbitsChoice(current, change))}
        onDone={() => done(chosen)}
      />
    </>
  );
}

/** Edit and Choose People: Edit's card; Done saves the choice, Back leaves it. */
export const openOtherOrbitsEditor = (): void => {
  openOverlay({
    label: currentLocalisation().strings.home.sections["in-your-orbit"],
    anchor: pressedRect(),
    render: (close) => (
      <OtherOrbitsEditorCard
        done={(chosen) => {
          close();
          setOtherOrbitsChoice(chosen);
        }}
      />
    ),
  });
};

type Person = { id: string | null; name: string; photo: string | null; live: boolean };
const FACE_WIDTH = CELL * 7;
const SEARCH_CLASS = `bg-fill ${textStyle("body").className}`;

type PickerState = { people: readonly Person[]; selected: string | null };

function OrbitPicker({
  source,
  pick,
  close,
}: {
  source: ExternalStore<PickerState>;
  pick: (id: string | null) => void;
  close: () => void;
}) {
  const { people, selected } = useSyncExternalStore(source.subscribe, source.get);
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const accent = useThemeColor("accent");
  const { fontScale } = useWindowDimensions();
  const [query, search] = useState("");
  const term = foldAccentsAndCase(query);
  const matches = people.filter((person) => foldAccentsAndCase(person.name).includes(term));
  return (
    <>
      <View className="flex-row items-center justify-between">
        <Text variant="title2" accessibilityRole="header">
          {strings.home.sections["in-your-orbit"]}
        </Text>
        <TextButton
          label={text.edit}
          onPress={() => {
            close();
            openOtherOrbitsEditor();
          }}
        />
      </View>
      <TextField
        accessibilityLabel={text.search}
        placeholder={text.search}
        value={query}
        onChangeText={search}
        autoCorrect={false}
        className={SEARCH_CLASS}
        style={{
          minHeight: Math.max(CELL * 6, CELL * 3 * fontScale + CELL * 2),
          borderRadius: RADIUS.tile,
          paddingHorizontal: CELL * 1.5,
          marginVertical: CELL,
        }}
      />
      <MotionSlot>
        {matches.length === 0 && (
          <Text variant="footnote" tone="secondary">
            {text.empty}
          </Text>
        )}
      </MotionSlot>
      <MotionSlot>
        {matches.map((person) => (
          <MotionRow key={person.id ?? "mine"}>
            <Press
              accessibilityRole="button"
              accessibilityLabel={person.live ? text.liveName(person.name) : person.name}
              accessibilityState={{ selected: person.id === selected }}
              onPress={() => {
                pick(person.id);
                close();
              }}
              className="flex-row items-center"
              style={{ gap: CELL * 1.5, minHeight: CELL * 7, paddingRight: CELL }}
            >
              <AccountPhoto name={person.name} photoUrl={person.photo} size={36} />
              <View
                style={{
                  position: "relative",
                  alignSelf: "center",
                  flexShrink: 1,
                  minWidth: 0,
                }}
              >
                <MotionSwap swapKey={String(person.live)}>
                  <Text
                    variant="subheadline"
                    weight={500}
                    tone={person.live ? "highlight" : "foreground"}
                    numberOfLines={1}
                  >
                    {person.name}
                  </Text>
                </MotionSwap>
                <LivePresence live={person.live} />
              </View>
              {person.id === selected && (
                <IconCheck
                  size={ICON.menu.size}
                  color={accent}
                  strokeWidth={ICON.menu.stroke}
                  style={{ marginLeft: "auto" }}
                />
              )}
            </Press>
          </MotionRow>
        ))}
      </MotionSlot>
    </>
  );
}

/** A strip photo's ring, with the photo inside it. */
const RING_SIZE = CELL * 6;

/** The ring round the selected person's photo, sliding to the next one's as the tiles do. */
function SelectedRing({ left }: { left: number }) {
  const x = useGlide(left, MOTION_MS.skipIn);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute border-2 border-foreground"
      style={[{ width: RING_SIZE, height: RING_SIZE, borderRadius: fullRadius(RING_SIZE) }, style]}
    />
  );
}

/** Keep the selected person on screen when All picks someone beyond the fold or listening reorders the strip. */
function PersonStrip({
  people,
  selected,
  pick,
  disabled,
}: {
  people: readonly Person[];
  selected: string | null;
  pick: (id: string | null) => void;
  disabled: boolean;
}) {
  const strip = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const index = people.findIndex((person) => person.id === selected);
  const { fontScale } = useWindowDimensions();
  const tile = FACE_WIDTH * Math.max(1, fontScale);
  const step = tile + CELL;
  const text = useLocalisation().strings.home.otherOrbits;
  const reduced = useReducedMotion();
  // The person it opens on is simply there; one chosen later is scrolled to.
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    if (width <= 0 || index < 0) return;
    strip.current?.scrollTo({
      x: Math.max(0, index * step - (width - tile) / 2),
      animated: revealed.current !== null && !reduced,
    });
    revealed.current = index;
  }, [index, width, step, tile, reduced]);
  return (
    <HeldScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      // Keep the wave inside the scroll view and count the portrait padding toward the section gap.
      style={{ marginBottom: -CELL }}
      contentContainerStyle={{ gap: CELL }}
    >
      {index >= 0 && <SelectedRing left={index * step + (tile - RING_SIZE) / 2} />}
      <LayoutAnimationConfig skipEntering>
        {people.map((person) => {
          const active = person.id === selected;
          return (
            <Animated.View
              key={person.id ?? "mine"}
              layout={reduced ? undefined : tileTransition}
              entering={reduced ? undefined : enterContent}
              exiting={reduced ? undefined : leaveContent}
            >
              <Press
                accessibilityRole="button"
                accessibilityLabel={person.live ? text.liveName(person.name) : person.name}
                accessibilityState={{ selected: active, disabled }}
                disabled={disabled}
                onPress={() => pick(person.id)}
                className="items-center"
                style={{ width: tile, gap: CELL / 2, paddingBottom: CELL }}
              >
                <View style={{ padding: 4 }}>
                  <AccountPhoto name={person.name} photoUrl={person.photo} size={RING_SIZE - 8} />
                </View>
                <View style={{ maxWidth: "100%" }}>
                  <MotionSwap swapKey={`${active} ${person.live}`} align="center">
                    <Text
                      variant="caption"
                      numberOfLines={1}
                      weight={active ? 600 : 500}
                      tone={person.live ? "highlight" : active ? "foreground" : "secondary"}
                    >
                      {person.name}
                    </Text>
                  </MotionSwap>
                  <LivePresence live={person.live} />
                </View>
              </Press>
            </Animated.View>
          );
        })}
      </LayoutAnimationConfig>
    </HeldScrollView>
  );
}

/**
 * Prepare both neighbours when idle, or as soon as a swipe needs them. The lens reads each
 * frame on the UI thread, and the person changes only at landing (#3358, #3375).
 */
function OrbitSwipe({
  visit,
  people,
  current,
  pick,
  selecting,
  render,
}: {
  visit: number;
  people: readonly Person[];
  current: string | null;
  pick: (id: string | null) => void;
  selecting: boolean;
  render: (id: string | null) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const [available, setAvailable] = useState(width - 2 * grid.margin);
  const reduced = useReducedMotion();
  const lastMove = useSharedValue(0);
  const elapsed = useSharedValue(0);
  const target = useSharedValue(0);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const progress = useSharedValue(0);
  const speed = useSharedValue(0);
  const focus = useSharedValue(0.5);
  const height = useSharedValue(1);
  const dragged = useSharedValue(0);
  // A second pan can finish before the first has even reached JS. Let the first
  // timing land and remember the direction to take from its destination (#3367).
  const released = useSharedValue(-1);
  const sequence = useSharedValue(0);
  const accepted = useRef(0);
  const follow = useRef<{ page: number; step: number } | null>(null);
  const landed = useRef<{ page: number; visit: number; person: string | null } | null>(null);
  // A slot follows a mounted grid as it slides. A drag belongs to exactly one showing
  // of one person, even when a tap or a quick swipe replaces them in that same slot.
  const [slot, setSlot] = useState(0);
  const [showing, setShowing] = useState({ current, visit, page: 0 });
  if (showing.current !== current || showing.visit !== visit) {
    setShowing({ current, visit, page: showing.page + 1 });
  }
  const { page } = showing;
  const index = people.findIndex((person) => person.id === current);
  /** Whose neighbours were last mounted, and the slot they were in. */
  const [beside, setBeside] = useState<{ id: string | null; slot: number } | null>(null);
  const settled = beside !== null && beside.id === current && beside.slot === slot;
  const waits = !settled && !reduced && !selecting && people.length > 1;
  // Not with Home's first frames, nor in the frame a swipe or a tap lands.
  useEffect(
    () =>
      waits ? whenFree(() => setBeside({ id: current, slot }), "Orbits' neighbours") : undefined,
    [waits, current, slot],
  );
  const neighbour = (step: number): Person | undefined => {
    const person = index < 0 || reduced ? undefined : people[index + step];
    if (person === undefined || beside === null) return undefined;
    // After a swipe, the grid it came from is still there.
    const left = beside.slot === slot + step && beside.id === person.id;
    return settled || left ? person : undefined;
  };
  const latest = useRef({ people, current, pick, selecting, index, neighbour, page, visit });
  useLayoutEffect(() => {
    latest.current = { people, current, pick, selecting, index, neighbour, page, visit };
  });
  // Keep the drawn surface when leaving Home. Retire the gesture instead of rebuilding
  // every tile while the screen is hidden.
  useLayoutEffect(() => {
    if (page === 0) return;
    elapsed.set(0);
    progress.set(0);
    target.set(0);
    lastMove.set(0);
  }, [page, elapsed, progress, target, lastMove]);
  // The second release can reach JS on either side of the first React commit.
  // Only a successful swipe can pass it on, never a tap or a return to Home.
  const followLanding = useCallback(() => {
    const next = follow.current;
    const first = landed.current;
    const { page, current, index, people, selecting, pick, visit } = latest.current;
    if (!next || next.page === page) return;
    follow.current = null;
    if (
      !first ||
      first.page !== next.page ||
      first.visit !== visit ||
      next.page + 1 !== page ||
      first.person !== current ||
      selecting ||
      !heldTouchFree.get() ||
      index < 0
    )
      return;
    const to = people[index + next.step];
    if (to) {
      countInteraction("swipe");
      pick(to.id);
    }
  }, []);
  useLayoutEffect(followLanding, [followLanding, page]);
  const finish = useCallback(
    (step: number, origin: string | null, person: string | null, slid: boolean) => {
      const { people, current, index, pick, selecting } = latest.current;
      if (!mounted.current || latest.current.page !== page) return;
      const to = people[index + step];
      const lands =
        current === origin &&
        step !== 0 &&
        !selecting &&
        index >= 0 &&
        to?.id === person &&
        heldTouchFree.get();
      // A cancelled drag keeps its page, so it must clear its own displacement.
      if (!lands) {
        follow.current = null;
        accepted.current = 0;
        released.set(-1);
        progress.set(0);
        target.set(0);
        return;
      }
      landed.current = { page, visit, person };
      if (slid) setSlot((p) => p + step);
      countInteraction("swipe");
      pick(to.id);
    },
    [page, progress, target, released, visit],
  );
  const settle = useCallback(
    (x: number, v: number, canceled: boolean, again: boolean, release: number) => {
      if (!mounted.current || (!again && latest.current.page !== page)) return;
      const { people, index, selecting, neighbour, current: origin } = latest.current;
      const turn =
        canceled || selecting || !heldTouchFree.get()
          ? null
          : resolveSkipSwipe({ translationX: x, velocityX: v, width: available });
      const step = turn === "next" ? 1 : turn ? -1 : 0;
      if (again && accepted.current === release) {
        if (step) {
          follow.current = { page, step };
          followLanding();
        }
        return;
      }
      if (latest.current.page !== page) return;
      const person = people[index + step]?.id ?? null;
      // Both releases can arrive after the UI saw a second pan. If the first
      // was cancelled or hit the edge, the second has no landing to follow
      // and no drag of its own. Resolve it directly from the current person.
      if (step && people[index + step]) accepted.current = release;
      const side = Math.sign(progress.get());
      if (again || reduced || side === 0 || neighbour(side) === undefined) {
        finish(step, origin, person, false);
        return;
      }
      const to = step === side ? step : 0;
      const remaining = Math.abs(to - progress.get());
      target.set(to);
      if (to === 0) {
        accepted.current = 0;
        released.set(-1);
      }
      elapsed.set(
        withTiming(
          1,
          {
            ...timingConfig(motionDuration(ORBIT_DURATION * Math.max(0.28, remaining))),
            easing: (t) => {
              "worklet";
              return t;
            },
          },
          (done) => {
            "worklet";
            if (done) scheduleOnRN(finish, to, origin, person, true);
          },
        ),
      );
    },
    [available, elapsed, finish, followLanding, page, progress, reduced, target, released],
  );
  // A second swipe may start before the idle turn that prepares the next grid.
  // That turn cannot run with a finger down. Once the horizontal pan wins, the
  // neighbour is visible work. Ignore a request delivered after a page change.
  const prepareDrag = useCallback(() => {
    if (mounted.current && latest.current.page === page && !latest.current.selecting) {
      setBeside({ id: current, slot });
    }
  }, [current, page, slot]);
  const pan = usePanGesture({
    enabled: !selecting && people.length > 1 ? heldTouchFree : false,
    activeOffsetX: [-24, 24],
    failOffsetY: [-12, 12],
    onActivate: () => {
      "worklet";
      if (waits && heldTouchFree.get()) scheduleOnRN(prepareDrag);
    },
    onUpdate: (event) => {
      "worklet";
      if (reduced || !heldTouchFree.get() || available <= 0 || released.get() === page) return;
      const step = -Math.sign(event.translationX);
      dragged.set(page);
      lastMove.set(Date.now());
      elapsed.set(0);
      progress.set(step * Math.min(1, (1.18 * Math.abs(event.translationX)) / available));
      speed.set(-event.velocityX / available);
      focus.set(Math.min(1, Math.max(0, event.y / height.get())));
    },
    onDeactivate: (event) => {
      "worklet";
      const paused = lastMove.get() > 0 && Date.now() - lastMove.get() > 90;
      if (paused) speed.set(0);
      lastMove.set(0);
      const again = released.get() === page;
      released.set(page);
      if (!again) sequence.set(sequence.get() + 1);
      scheduleOnRN(
        settle,
        event.translationX,
        paused ? 0 : event.velocityX,
        event.canceled,
        again,
        sequence.get(),
      );
    },
  });
  const orbit = (person: string | null, order: number) => (
    // A tile's exit fade would retain the old native page in the lens.
    <LayoutAnimationConfig skipExiting>
      <LiquidSwap identity={person ?? "own"} order={order}>
        {render(person)}
      </LiquidSwap>
    </LayoutAnimationConfig>
  );
  const [previous, next] = [neighbour(-1), neighbour(1)];
  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        onLayout={(event) => {
          setAvailable(event.nativeEvent.layout.width);
          height.set(Math.max(1, event.nativeEvent.layout.height));
        }}
      >
        <LiquidDrag
          elapsed={elapsed}
          target={target}
          progress={progress}
          speed={speed}
          focus={focus}
          dragged={dragged}
          slot={slot}
          page={page}
          before={previous && orbit(previous.id, index - 1)}
          after={next && orbit(next.id, index + 1)}
        >
          {orbit(current, index)}
        </LiquidDrag>
      </View>
    </GestureDetector>
  );
}

/** One grid at a time. Selecting a person never replaces the queue. */
export function OtherOrbitsSection({
  title,
  selection,
  ownGrid,
}: {
  title: string;
  selection: HomeSelection;
  ownGrid?: ReactNode;
}) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const signedIn = useWaveSignedIn();
  const { shown, covers } = useOtherOrbits();
  const [chosen, pick] = useState<string | null>(null);
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(
      () => () => {
        pick(null);
        setVisit((previous) => previous + 1);
      },
      [],
    ),
  );
  const [fallback, setFallback] = useState<string | null>(null);
  const others = signedIn === false ? [] : shown.carousels;
  const hasOwn = ownGrid != null;
  const people: Person[] = others.map(({ orbit, line }) => ({
    id: orbit.accountId,
    name: orbit.name,
    photo: orbit.photo,
    live: line?.kind === "listening",
  }));
  const activity = useOwnActivity();
  const owner = useOwnAccount(hasOwn && others.length > 0);
  if (hasOwn)
    people.unshift({
      id: null,
      name: text.mine,
      photo: owner?.photoUrl ?? null,
      live: activity.kind === "listening",
    });
  // Keep a shared grid stable across reorders without treating it as a manual choice.
  const shared = hasOwn
    ? undefined
    : (others.find(({ orbit }) => orbit.accountId === fallback) ?? others[0]);
  const fallbackId = shared?.orbit.accountId ?? null;
  if (fallbackId !== fallback) setFallback(fallbackId);
  const selected = others.find(({ orbit }) => orbit.accountId === chosen) ?? shared;
  const current = selected?.orbit.accountId ?? null;
  // The overlay outlives its opening render. Share Home's updates without a second listening poll.
  const [picker] = useState(() => makeExternalStore<PickerState>({ people, selected: current }));
  useLayoutEffect(() => picker.set({ people, selected: current }), [picker, people, current]);
  const invitation = signedIn !== false && shown.invitation;
  if (!hasOwn && !selected && !invitation) return <LateShelf />;
  const openPicker = () =>
    openOverlay({
      label: title,
      anchor: pressedRect(),
      align: "top",
      render: (close) => <OrbitPicker source={picker} close={close} pick={pick} />,
    });
  const action =
    others.length > 0
      ? { label: text.all(people.length), onPress: openPicker }
      : hasOwn && invitation
        ? { label: text.choosePeople, onPress: openOtherOrbitsEditor }
        : undefined;
  return (
    <LateShelf>
      <TitledSection title={title} action={action} selecting={selection.selecting}>
        <View style={{ gap: CELL * 1.5 }}>
          {others.length > 0 && (
            <PersonStrip
              people={people}
              selected={current}
              pick={pick}
              disabled={selection.selecting}
            />
          )}
          {(selected || hasOwn) && <ListeningSlot selected={selected} activity={activity} />}
          {hasOwn && others.length === 0 ? (
            ownGrid
          ) : (
            <OrbitSwipe
              visit={visit}
              people={people}
              current={current}
              pick={pick}
              selecting={selection.selecting}
              render={(id) => {
                const person = others.find(({ orbit }) => orbit.accountId === id);
                return person ? (
                  <OrbitSongs
                    key={person.orbit.accountId}
                    orbit={person.orbit}
                    covers={covers}
                    selection={selection}
                  />
                ) : (
                  (ownGrid ?? <Invitation edit={shown.edit} />)
                );
              }}
            />
          )}
        </View>
      </TitledSection>
    </LateShelf>
  );
}
