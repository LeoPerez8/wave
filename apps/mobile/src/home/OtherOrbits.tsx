import {
  HOME_TITLE_FLOW,
  ICON,
  RADIUS,
  editOtherOrbitsChoice,
  fullRadius,
  orbitSongCover,
  type ListeningLine,
  type OrbitCoverFound,
  type OtherOrbitsEditEntry,
  type ServedOrbit,
} from "@wave/core";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useWindowDimensions, View } from "react-native";
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { SongCard } from "@/catalog/cards/SongCard";
import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { ArrangementEditor } from "@/components/ArrangementEditor";
import { IconButton } from "@/components/IconButton";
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
/** The space between one person's carousel and the next person's head. */
const CAROUSEL_GAP = CELL * 4;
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

/** Starts a Magic Queue guided by [orbit]'s taste, from its song at [which] or all 9. */
const startOrbitQueue = (orbit: ServedOrbit, which: number | "all"): void =>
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
  const flows = seen && !reduceMotion;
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
    () => (flows ? { phase, running: true } : undefined),
    [phase, flows],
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

/**
 * One person's carousel: their photo, name (with their Listening now line
 * under it) and ▷ over the 9 songs of their orbit. A tap on a song starts a
 * Magic Queue from it; a long press opens its menu, whose Magic Queue starts
 * the same one, and which offers Select. While Home selects, a tap checks the song.
 */
const OrbitCarousel = memo(
  function OrbitCarousel({
    orbit,
    line,
    covers,
    selection,
  }: {
    orbit: ServedOrbit;
    line: ListeningLine | null;
    covers: ReadonlyMap<string, OrbitCoverFound>;
    selection: HomeSelection;
  }) {
    const { strings } = useLocalisation();
    const text = strings.home.otherOrbits;
    return (
      <View style={{ gap: CELL * 1.5 }}>
        <View className="flex-row items-center" style={{ gap: CELL }}>
          {/* The photo and the name each play the orbit; the line under the name is its own button. */}
          <View className="shrink flex-row items-center" style={{ gap: CELL * 1.5 }}>
            <Press
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              onPress={() => startOrbitQueue(orbit, "all")}
              depth={0.02}
            >
              <AccountPhoto name={orbit.name} photoUrl={orbit.photo} size={HEAD_PHOTO} />
            </Press>
            <View className="shrink">
              <Press
                accessibilityRole="button"
                accessibilityLabel={text.play(orbit.name)}
                onPress={() => startOrbitQueue(orbit, "all")}
                depth={0.02}
              >
                <Text variant="body" weight={600} numberOfLines={1}>
                  {orbit.name}
                </Text>
              </Press>
              {line === null ? null : <ListeningLineRow orbit={orbit} line={line} />}
            </View>
          </View>
          <IconButton
            icon={IconPlayerPlay}
            label={text.play(orbit.name)}
            size={CELL * 2}
            iconSize={ICON.small.size}
            hitSlop={CELL * 2}
            onPress={() => startOrbitQueue(orbit, "all")}
          />
        </View>
        <OrbitSongs orbit={orbit} covers={covers} selection={selection} />
      </View>
    );
  },
  (before, after) =>
    before.orbit === after.orbit &&
    before.selection === after.selection &&
    before.line?.song === after.line?.song &&
    before.line?.kind === after.line?.kind &&
    (before.line?.kind !== "listened" ||
      (after.line?.kind === "listened" && before.line.minutes === after.line.minutes)) &&
    sameCovers(before.orbit, before.covers, after.covers),
);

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
    return (
      <CoverRow recycled>
        {orbit.summary.orbit.map((song, index) => {
          const tile = tiles?.[index] ?? null;
          return (
            <SongCard
              // A summary can name one recording twice.
              key={`${index}:${song.recordingKey}`}
              title={song.title}
              artist={song.credit}
              artworkUri={orbitSongCover(song, covers.get(song.recordingKey) ?? {})}
              size={COVER_ROW_TILE}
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
      </CoverRow>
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
          {strings.home.sections["other-orbits"]}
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
    label: currentLocalisation().strings.home.sections["other-orbits"],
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

/**
 * Other orbits (spec #1965): a carousel per person chosen who shows, in the
 * owner's order after those listening now (#2134), or the invitation while none does and someone could; nothing
 * signed out or with no public profile to choose. It draws what's kept on the
 * phone and never waits on the network.
 */
export function OtherOrbitsSection({
  title,
  selection,
}: {
  title: string;
  selection: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const signedIn = useWaveSignedIn();
  const { shown, covers } = useOtherOrbits();
  const { carousels, invitation, edit } = shown;
  if (signedIn === false || (carousels.length === 0 && !invitation)) return null;
  return (
    <TitledSection
      title={title}
      action={
        invitation
          ? undefined
          : { label: strings.home.otherOrbits.edit, onPress: openOtherOrbitsEditor }
      }
      selecting={selection.selecting}
    >
      {invitation ? (
        <Invitation edit={edit} />
      ) : (
        <View style={{ gap: CAROUSEL_GAP }}>
          {carousels.map(({ orbit, line }) => (
            <OrbitCarousel
              key={orbit.accountId}
              orbit={orbit}
              line={line}
              covers={covers}
              selection={selection}
            />
          ))}
        </View>
      )}
    </TitledSection>
  );
}
