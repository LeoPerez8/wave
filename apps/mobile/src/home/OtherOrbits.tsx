import {
  HOME_TITLE_FLOW,
  RADIUS,
  editOtherOrbitsChoice,
  fullRadius,
  foldAccentsAndCase,
  orbitSongCover,
  resolveSkipSwipe,
  type ListeningLine,
  type OrbitCoverFound,
  type OtherOrbitsEditEntry,
  type ServedOrbit,
} from "@wave/core";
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
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

import { countInteraction } from "@/lib/interactionCounts";
import { heldTouchFree } from "@/motion/heldTouchFree";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { useOwnAccount } from "@/sync/ownAccount";
import { textStyle } from "@/components/textVariants";
import { TextField } from "@/components/TextField";
import { homeSongGrid } from "./homeOpening";
import { HomeSongGrid } from "./HomeSongGrid";
import { SongCard } from "@/catalog/cards/SongCard";
import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { ArrangementEditor } from "@/components/ArrangementEditor";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { WaveMark, type WaveFlow } from "@/components/WaveMark";
import { useScreenSight } from "@/lib/screenSight";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { pressedRect } from "@/motion/pressedRect";
import { openOverlay } from "@/overlay/overlay";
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

/**
 * The line's type, the footnote role's size and line height in global.css, in dp at the
 * standard font scale: the box the waves before "Listening" are drawn in.
 */
const LINE_TYPE = { size: 13, height: 18 } as const;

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

/**
 * Wave's waves before "Listening", in the accent colour at the line's text size, flowing on the
 * UI thread while the line shows and Home is in sight: one sweep per period of Home's title hint,
 * linear, on repeat. Out of sight the repeat is cancelled and the still mark shows, until Home is
 * seen again. Still under Reduce motion. Every line of a size shares `WaveMark`'s frames.
 */
function ListeningWaves() {
  const colour = useThemeColor("accent");
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const seen = useHomeSeen();
  const wanted = seen && !reduceMotion;
  // The still mark first: `WaveMark` draws the flow's frames after that render, not in it (#2705).
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!wanted || drawn) return;
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, [wanted, drawn]);
  const flows = wanted && drawn;
  const phase = useSharedValue(0);
  useEffect(() => {
    if (!flows) return;
    phase.set(0);
    phase.set(
      withRepeat(
        withTiming(1, { duration: HOME_TITLE_FLOW.durationMs, easing: Easing.linear }),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(phase);
  }, [phase, flows]);
  const flow = useMemo<WaveFlow | undefined>(
    () => (wanted ? { phase, running: flows } : undefined),
    [phase, wanted, flows],
  );
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WaveMark
        size={LINE_TYPE.size * fontScale}
        height={LINE_TYPE.height * fontScale}
        colour={colour}
        flow={flow}
      />
    </View>
  );
}

/**
 * The line under a person's name (#2134): "Listening · …" in the accent colour
 * after Wave's flowing waves, or "Listened <n> min ago · …" in the secondary tone. A
 * tap plays the song itself (`playOrbitSong`); a long press opens its menu.
 */
function ListeningLineRow({ orbit, line }: { orbit: ServedOrbit; line: ListeningLine }) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={text.lineLabel(orbit.name, line)}
      onPress={() => void playOrbitSong(line.song)}
      onLongPress={() => openOrbitSongMenu(line.song)}
      depth={0.02}
      className="flex-row items-center"
      style={{ gap: CELL * 0.75 }}
    >
      {line.kind === "listening" ? (
        <>
          <ListeningWaves />
          <Text variant="footnote" tone="accent" weight={500} numberOfLines={1} className="shrink">
            {text.line(line)}
          </Text>
        </>
      ) : (
        <Text variant="footnote" tone="secondary" numberOfLines={1} className="shrink">
          {text.line(line)}
        </Text>
      )}
    </Press>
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
              <SongCard
                // A summary can name one recording twice.
                key={`${index}:${song.recordingKey}`}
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

type Person = { id: string | null; name: string; photo: string | null };
const FACE_WIDTH = CELL * 7;
const SEARCH_CLASS = `bg-fill ${textStyle("body").className}`;

function OrbitPicker({
  people,
  selected,
  pick,
  close,
}: {
  people: readonly Person[];
  selected: string | null;
  pick: (id: string | null) => void;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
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
      {matches.length === 0 && (
        <Text variant="footnote" tone="secondary">
          {text.empty}
        </Text>
      )}
      {matches.map((person) => (
        <Press
          key={person.id ?? "mine"}
          accessibilityRole="button"
          accessibilityLabel={person.name}
          accessibilityState={{ selected: person.id === selected }}
          onPress={() => {
            pick(person.id);
            close();
          }}
          className="flex-row items-center"
          style={{ gap: CELL * 1.5, minHeight: CELL * 7 }}
        >
          <AccountPhoto name={person.name} photoUrl={person.photo} size={HEAD_PHOTO} />
          <Text
            variant="subheadline"
            weight={500}
            tone={person.id === selected ? "accent" : "foreground"}
            className="shrink"
          >
            {person.name}
          </Text>
        </Press>
      ))}
    </>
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
  useEffect(() => {
    if (width > 0 && index >= 0)
      strip.current?.scrollTo({
        x: Math.max(0, index * step - (width - tile) / 2),
        animated: false,
      });
  }, [index, width, step, tile]);
  return (
    <HeldScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      contentContainerStyle={{ gap: CELL }}
    >
      {people.map((person) => {
        const active = person.id === selected;
        return (
          <Press
            key={person.id ?? "mine"}
            accessibilityRole="button"
            accessibilityLabel={person.name}
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => pick(person.id)}
            className="items-center"
            style={{ width: tile, gap: CELL / 2 }}
          >
            <View
              className={active ? "border-foreground" : "border-transparent"}
              style={{ padding: 2, borderWidth: 2, borderRadius: fullRadius(48) }}
            >
              <AccountPhoto name={person.name} photoUrl={person.photo} size={40} />
            </View>
            <Text
              variant="caption"
              numberOfLines={1}
              weight={active ? 600 : 500}
              tone={active ? "foreground" : "secondary"}
            >
              {person.name}
            </Text>
          </Press>
        );
      })}
    </HeldScrollView>
  );
}

/** Only the visible grid mounts. A horizontal drag selects the neighboring portrait on release. */
function OrbitSwipe({
  people,
  current,
  pick,
  selecting,
  children,
}: {
  people: readonly Person[];
  current: string | null;
  pick: (id: string | null) => void;
  selecting: boolean;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const available = useRef(width - 2 * grid.margin);
  const latest = useRef({ people, current, pick, selecting });
  useLayoutEffect(() => {
    latest.current = { people, current, pick, selecting };
  });
  const settle = useCallback((translationX: number, velocityX: number) => {
    const { people, current, pick, selecting } = latest.current;
    if (selecting || available.current <= 0) return;
    const turn = resolveSkipSwipe({ translationX, velocityX, width: available.current });
    if (!turn) return;
    const index = people.findIndex((person) => person.id === current);
    const target = people[index + (turn === "next" ? 1 : -1)];
    if (index < 0 || !target) return;
    countInteraction("swipe");
    pick(target.id);
  }, []);
  const pan = usePanGesture({
    enabled: !selecting && people.length > 1 ? heldTouchFree : false,
    // As on artist tabs, leave vertical drags to the list and taps to the songs.
    activeOffsetX: [-24, 24],
    failOffsetY: [-12, 12],
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled && heldTouchFree.get())
        scheduleOnRN(settle, event.translationX, event.velocityX);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        onLayout={(event) => {
          available.current = event.nativeEvent.layout.width;
        }}
      >
        {children}
      </View>
    </GestureDetector>
  );
}

/** One grid at a time. Selecting a person never replaces the queue. */
export function OtherOrbitsSection({
  title,
  selection,
  ownGrid,
  preferOthers = false,
}: {
  title: string;
  selection: HomeSelection;
  ownGrid?: ReactNode;
  preferOthers?: boolean;
}) {
  const { strings } = useLocalisation();
  const text = strings.home.otherOrbits;
  const signedIn = useWaveSignedIn();
  const { shown, covers } = useOtherOrbits();
  const [chosen, pick] = useState<string | null | undefined>(preferOthers ? undefined : null);
  const others = signedIn === false ? [] : shown.carousels;
  const hasOwn = ownGrid != null;
  const people: Person[] = others.map(({ orbit }) => ({
    id: orbit.accountId,
    name: orbit.name,
    photo: orbit.photo,
  }));
  const owner = useOwnAccount(hasOwn && others.length > 0);
  if (hasOwn) people.unshift({ id: null, name: text.mine, photo: owner?.photoUrl ?? null });
  const selected =
    others.find(({ orbit }) => orbit.accountId === chosen) ??
    (!hasOwn || chosen === undefined ? others[0] : undefined);
  const current = selected?.orbit.accountId ?? null;
  // Keep the initially visible person when the next refresh changes the order.
  if (selected && current !== chosen) pick(current);
  const invitation = signedIn !== false && shown.invitation;
  if (!hasOwn && !selected && !invitation) return null;
  const openPicker = () =>
    openOverlay({
      label: title,
      anchor: pressedRect(),
      align: "top",
      render: (close) => (
        <OrbitPicker people={people} selected={current} close={close} pick={pick} />
      ),
    });
  const action =
    others.length > 0
      ? { label: text.all(people.length), onPress: openPicker }
      : hasOwn && invitation
        ? { label: text.choosePeople, onPress: openOtherOrbitsEditor }
        : undefined;
  return (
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
        {selected?.line && <ListeningLineRow orbit={selected.orbit} line={selected.line} />}
        <OrbitSwipe people={people} current={current} pick={pick} selecting={selection.selecting}>
          {selected ? (
            <OrbitSongs
              key={selected.orbit.accountId}
              orbit={selected.orbit}
              covers={covers}
              selection={selection}
            />
          ) : (
            (ownGrid ?? <Invitation edit={shown.edit} />)
          )}
        </OrbitSwipe>
      </View>
    </TitledSection>
  );
}
