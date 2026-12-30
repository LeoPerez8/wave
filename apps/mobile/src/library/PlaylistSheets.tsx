import IconPlus from "@tabler/icons-react-native/IconPlus";
import {
  ICON,
  RADIUS,
  MOTION_MS,
  checkPlaylistName,
  confirmPlaylistDeletion,
  describePlaylistAdd,
  keepAddToPlaylistOrder,
  nextPlaylistName,
  playlistPickerSubjectScrolls,
  playlistPresenceLine,
  type Catalogue,
  type PlaylistMark,
  type PlaylistMarkCell,
  type PlaylistPresence,
  type PlaylistNameCheck,
  type PlaylistSong,
} from "@wave/core";
import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { withDelay, withTiming } from "react-native-reanimated";

import { Text } from "@/components/Text";
import { TextField } from "@/components/TextField";
import { textStyle } from "@/components/textVariants";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { PlaylistEntry } from "@/catalog/PlaylistEntry";
import { Artwork } from "@/catalog/Artwork";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { confirmAction } from "@/overlay/alert";
import { CardEntries } from "@/overlay/CardEntries";
import { followUp, openOverlay, OverlayContentHeight, presentOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { showUndoToast } from "@/overlay/undoToast";
import { PERF_ENABLED, perfMark } from "@/perf/perf";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";

import { usePlaylists } from "./hooks";
import type { PlaylistRow } from "@wave/client";
import { cancelPlaylistImport } from "./playlistImports";
import { LandingCover, LandingShield, usePlaylistLanding } from "./PlaylistLanding";
import { landingCover } from "./landingStep";
import { PlaylistPickerHeading, usePlaylistPickerSearch } from "./PlaylistPickerSearch";
import { framePhoto } from "./PhotoCropperHost";
import {
  addToPlaylist,
  adjustPlaylistImage,
  createPlaylist,
  currentPlaylists,
  deletePlaylists,
  knownPlaylists,
  pickPlaylistImage,
  playlistNames,
  playlistPresence,
  removePlaylistImage,
  renamePlaylist,
  undoAddToPlaylist,
} from "./playlists";
import { currentYtLibraryOrigins, dropDeletedYtLibraryReads } from "./ytLibraryImport";

/** The field's text: the title3 role in ink. */
const FIELD = textStyle("title3").className;

const toast = (message: string): void => void showToast(message);

/** A toast for an edit that failed, the text read when it fails. */
const failed = (text: () => string) => (): void => toast(text());

/** The playlists text in the language Wave reads in now. */
const text = () => currentLocalisation().strings.playlists;

// ---------------------------------------------------------------------------
// Name prompt: New Playlist / Rename Playlist

interface NameRequest {
  readonly title: string;
  readonly confirmLabel: string;
  readonly initial: string;
  /** The other playlists' names (Core refuses a name one of them has). */
  readonly otherNames: readonly string[];
}

/** A glass card near the top, clear of the keyboard. Resolves with the name, or null when cancelled. */
const askName = (request: NameRequest): Promise<string | null> =>
  presentOverlay<string | null>({
    label: request.title,
    align: "top",
    dismissed: null,
    render: (finish) => <NameCard request={request} finish={finish} />,
  });

/**
 * New Playlist's name prompt, the first free "New Playlist" filled in and the
 * playlists' [names] refused. Resolves with the name, or null when cancelled.
 */
const askNewPlaylistName = (names: readonly string[]): Promise<string | null> => {
  const { language, strings } = currentLocalisation();
  return askName({
    title: strings.playlists.newPlaylistTitle,
    confirmLabel: strings.playlists.create,
    initial: nextPlaylistName(names, language),
    otherNames: names,
  });
};

const problemText = (
  problem: Exclude<PlaylistNameCheck, { ok: true }>["problem"],
  { playlists }: Catalogue,
): string =>
  problem === "empty"
    ? playlists.nameEmpty
    : problem === "taken"
      ? playlists.nameTaken
      : playlists.nameTooLong;

function NameCard({
  request,
  finish,
}: {
  request: NameRequest;
  finish: (name: string | null) => void;
}) {
  const [value, setValue] = useState(request.initial);
  const { strings } = useLocalisation();
  const check = checkPlaylistName(value, request.otherNames);
  const problem = check.ok || check.problem === "empty" ? "" : problemText(check.problem, strings);

  const confirm = () => {
    if (check.ok) finish(check.name);
  };

  return (
    <>
      <CatalogLine header className="mb-2">
        {request.title}
      </CatalogLine>
      <TextField
        value={value}
        onChangeText={setValue}
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={confirm}
        accessibilityLabel={strings.playlists.playlistName}
        placeholder={strings.playlists.playlistName}
        className={FIELD}
        style={{ height: grid.row, padding: 0 }}
      />
      <Hairline />
      {/* The line is reserved so the actions don't jump when a problem appears. */}
      <View
        accessible={problem !== ""}
        accessibilityLiveRegion="polite"
        accessibilityLabel={problem}
        style={{ minHeight: CELL * 4, paddingTop: CELL * 1.5 }}
      >
        <MotionSwap swapKey={problem} wraps>
          {problem !== "" && (
            <Text variant="footnote" tone="secondary">
              {problem}
            </Text>
          )}
        </MotionSwap>
      </View>
      <View className="flex-row justify-end" style={{ gap: CELL * 3 }}>
        <TextButton label={strings.playlists.cancel} onPress={() => finish(null)} />
        <TextButton label={request.confirmLabel} onPress={confirm} disabled={!check.ok} />
      </View>
    </>
  );
}

// ---------------------------------------------------------------------------
// Add to Playlist card

/**
 * What is being added: a heading for the card and the songs, fetched on
 * demand: Library tracks, and YT Music songs the Library doesn't have (Core's
 * `PlaylistSong`).
 */
export interface AddSubject {
  readonly title: string;
  readonly songs: () => Promise<readonly PlaylistSong[]>;
  /**
   * The same songs in any order, read without their full rows: what the marks check when
   * reading [songs] would cost more (an artist's 2,000 songs, #2415). Else the marks read [songs].
   */
  readonly markSongs?: (() => Promise<readonly PlaylistSong[]>) | undefined;
  /** The one song's cover, which goes into the playlist tapped; none for several songs. */
  readonly cover?: string | undefined;
}

/**
 * Opens the playlist picker for a track, an album, an artist's songs or a
 * playlist, with its playlists listed from the start (so it never grows once
 * shown): at once when they are remembered, else as soon as they are read.
 */
export const openAddToPlaylist = (subject: AddSubject): void => {
  const open = (): void => {
    openOverlay({
      label: text().addToPlaylist,
      render: (close) => <AddCard subject={subject} close={close} />,
    });
  };
  if (knownPlaylists() !== undefined) open();
  else
    void followUp(() =>
      currentPlaylists().then(
        open,
        failed(() => text().couldntList),
      ),
    );
};

/** Adds [songs] and says so; how many went in, 0 when none did. */
const addSongs = (
  playlistId: number,
  songs: () => Promise<readonly PlaylistSong[]>,
): Promise<number> =>
  songs()
    .then((rows) => addToPlaylist(playlistId, rows))
    .then(({ name, added, alreadyIn, itemIds }) => {
      const line = describePlaylistAdd(name, added, alreadyIn, currentLocalisation().language);
      if (added === 0) toast(line);
      else
        void showUndoToast(
          line,
          () =>
            void undoAddToPlaylist(playlistId, itemIds).catch(failed(() => text().couldntUndoAdd)),
        );
      return added;
    })
    .catch(() => {
      toast(text().couldntAdd);
      return 0;
    });

function AddCard({ subject, close }: { subject: AddSubject; close: () => void }) {
  const allPlaylists = usePlaylists();
  const [choices, setChoices] = useState(() => ({
    source: allPlaylists,
    rows: keepAddToPlaylistOrder(allPlaylists, []),
  }));
  if (choices.source !== allPlaylists) {
    setChoices({ source: allPlaylists, rows: keepAddToPlaylistOrder(allPlaylists, choices.rows) });
  }
  const search = usePlaylistPickerSearch(choices.rows);
  const { language, strings } = useLocalisation();
  const presence = useSubjectPresence(subject, allPlaylists);
  const landingHere = usePlaylistLanding(close);
  const { landing } = landingHere;
  const reduced = useReducedMotion();
  const maxHeight = useContext(OverlayContentHeight);
  const { fontScale } = useWindowDimensions();
  const [headingHeight, setHeadingHeight] = useState(0);
  const [subjectHeight, setSubjectHeight] = useState(0);
  const subjectScrolls = playlistPickerSubjectScrolls({
    searching: search.searching,
    maxHeight,
    fixedHeight: headingHeight + subjectHeight + CELL / 2 + CELL * 2 + StyleSheet.hairlineWidth,
    entryHeight: twoLineRowHeight(fontScale),
  });
  const subjectLine = (
    <Text
      variant="body"
      weight={500}
      onLayout={({ nativeEvent: { layout } }) => setSubjectHeight(layout.height)}
      numberOfLines={1}
    >
      {subject.title}
    </Text>
  );
  const creationRow = (
    <TextButton
      label={strings.playlists.newPlaylist}
      accessibilityRole="button"
      accessibilityLabel={strings.playlists.newPlaylist}
      onPress={() => {
        if (landing !== null) {
          landingHere.finish();
          return;
        }
        close();
        void newPlaylist(subject.songs);
      }}
      className="flex-row items-center"
      style={{ height: grid.row, gap: CELL * 1.5, justifyContent: "flex-start" }}
    >
      {(accent) => (
        <>
          <View className="items-center justify-center" style={{ width: CELL * 5 }}>
            <IconPlus size={ICON.button.size} color={accent} strokeWidth={ICON.button.stroke} />
          </View>
          <Text variant="body" weight={500} tone="accent">
            {strings.playlists.newPlaylist}
          </Text>
        </>
      )}
    </TextButton>
  );

  return (
    <>
      <View style={{ paddingBottom: CELL * 2, gap: CELL / 2 }}>
        <View onLayout={({ nativeEvent: { layout } }) => setHeadingHeight(layout.height)}>
          <PlaylistPickerHeading search={search} />
        </View>
        {!subjectScrolls && subjectLine}
        {landing !== null && (
          <LandingCover landing={landing} view={landingHere.cover} onReady={landingHere.onReady} />
        )}
      </View>
      <Hairline />
      <MotionSlot>{search.newPlaylistPlacement === "pinned" && creationRow}</MotionSlot>
      {/* Searching lets every choice scroll above a landscape keyboard. */}
      <CardEntries onOverflowChange={search.onOverflowChange}>
        {subjectScrolls && <View style={{ paddingTop: CELL / 2 }}>{subjectLine}</View>}
        <MotionSlot>{search.newPlaylistPlacement === "scroll" && creationRow}</MotionSlot>
        <MotionSlot swapKey={search.noMatch ? "no-match" : "matches"}>
          {search.noMatch && (
            <Text
              variant="body"
              tone="secondary"
              accessibilityLiveRegion="polite"
              style={{ paddingVertical: CELL * 2 }}
            >
              {strings.library.noMatch.playlists}
            </Text>
          )}
        </MotionSlot>
        {search.playlists.map((playlist, index) => {
          const mark = playlistPresenceLine(presence.get(playlist.id), language);
          const count = strings.playlists.songs(playlist.trackCount);
          const row = presenceProps(mark, count);
          const lands = landing?.playlistId === playlist.id ? landing : undefined;
          return (
            <MotionSlot key={playlist.id}>
              <Fragment>
                {(index > 0 || search.showNewPlaylist) && <Hairline />}
                <PlaylistEntry
                  name={playlist.name}
                  detail={(lands ?? row).detail}
                  trailing={(lands ?? row).trailing}
                  spokenDetail={(lands ?? row).spokenDetail}
                  paths={playlist.thumbPaths}
                  landing={lands}
                  mosaicRef={lands && landingHere.mosaic}
                  onPress={() => {
                    if (landing !== null) {
                      landingHere.finish();
                      return;
                    }
                    const added = addSongs(playlist.id, subject.songs);
                    const cover = landingCover(subject.cover, { mark, reduced });
                    if (cover !== undefined)
                      landingHere.start({
                        playlistId: playlist.id,
                        cover,
                        row,
                        counted: (songs) => strings.playlists.songs(playlist.trackCount + songs),
                        added,
                      });
                    else close();
                  }}
                />
              </Fragment>
            </MotionSlot>
          );
        })}
      </CardEntries>
      {landing !== null && <LandingShield onPress={landingHere.finish} />}
    </>
  );
}

const NO_PRESENCE: ReadonlyMap<number, PlaylistPresence> = new Map();

/**
 * How many of [subject]'s songs each playlist already holds, checked after the card opens (it
 * never waits for it, #1599) and again when the playlists change while it shows (an add from
 * another phone): [recheckOn] is the playlists as last read, any change to it checks again.
 * Empty until the first answer: the rows show their song counts.
 */
const useSubjectPresence = (
  subject: AddSubject,
  recheckOn: unknown,
): ReadonlyMap<number, PlaylistPresence> => {
  const [presence, setPresence] = useState(NO_PRESENCE);
  // The subject's songs are read once (an artist's 2,000 songs), as ids alone when it can; a
  // playlist change only checks again.
  const songs = useRef<{ subject: AddSubject; read: Promise<readonly PlaylistSong[]> } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    if (songs.current?.subject !== subject) {
      songs.current = { subject, read: (subject.markSongs ?? subject.songs)() };
    }
    void songs.current.read
      .then((rows) => playlistPresence(rows))
      .then(
        (next) => {
          if (!live) return;
          setPresence(next);
          // The marks' first frame, for perf runs (#2415): timed from the tap that opened the card.
          if (PERF_ENABLED) {
            requestAnimationFrame(() => perfMark("addToPlaylist.marks", String(next.size)));
          }
        },
        // The marks are a hint: without them the rows keep their counts.
        () => {},
      );
    return () => {
      live = false;
    };
  }, [subject, recheckOn]);
  return presence;
};

/** A playlist row's second line and right cell: its mark, or its song count when it holds none. */
const presenceProps = (
  mark: PlaylistMark | null,
  count: string,
): { detail: string; trailing?: PlaylistMarkCell; spokenDetail?: string } =>
  mark === null
    ? { detail: count }
    : { detail: mark.line, trailing: mark.trailing, spokenDetail: mark.spoken };

/** The real covers of a newly made playlist, settling into the success toast once. */
function PlaylistCreationMosaic({ playlistId }: { playlistId: number }) {
  const paths = usePlaylists().find((playlist) => playlist.id === playlistId)?.artworkPaths ?? [];
  const reduced = useReducedMotion();
  const covers = paths.length >= 4 ? paths.slice(0, 4) : paths.slice(0, 1);
  const duration = motionDuration(MOTION_MS.tap);
  const stagger = motionDuration(MOTION_MS.tap * 0.25);
  if (covers.length === 0) return null;
  const cell = covers.length === 4 ? 16 : 32;
  return (
    <View
      className="overflow-hidden"
      style={{
        width: cell * (covers.length === 4 ? 2 : 1),
        height: cell * (covers.length === 4 ? 2 : 1),
      }}
    >
      {covers.map((path, index) => (
        <Animated.View
          key={path}
          entering={
            reduced
              ? undefined
              : () => {
                  "worklet";
                  const delay = stagger * index;
                  const fromX =
                    covers.length === 4 && index % 2 === 1 ? -4 : covers.length === 4 ? 4 : 0;
                  const fromY = covers.length === 4 && index >= 2 ? -4 : 4;
                  return {
                    initialValues: {
                      opacity: 0,
                      transform: [{ translateX: fromX }, { translateY: fromY }],
                    },
                    animations: {
                      opacity: withDelay(delay, withTiming(1, { duration })),
                      transform: [
                        { translateX: withDelay(delay, withTiming(0, { duration })) },
                        { translateY: withDelay(delay, withTiming(0, { duration })) },
                      ],
                    },
                  };
                }
          }
          style={{
            position: "absolute",
            left: covers.length === 4 ? (index % 2) * cell : 0,
            top: covers.length === 4 ? Math.floor(index / 2) * cell : 0,
          }}
        >
          <Artwork uri={path} size={cell} radius={RADIUS.badge} sharp />
        </Animated.View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Flows

/**
 * Asks for a name and creates a playlist, holding [songs] when given. Given
 * songs that turn out to be none (an empty Favorites), it creates nothing.
 * Resolves with the new playlist (its id and stored name), or null when
 * cancelled or not created.
 */
export const newPlaylist = (
  songs?: () => Promise<readonly PlaylistSong[]>,
): Promise<NamedPlaylist | null> =>
  // Remembered names open the prompt at once. The songs (every song, from
  // Library › Songs) are read only once a name is chosen, so they never hold it up.
  promptNewPlaylist(playlistNames, (name) => createNamedPlaylist(name, songs));

/**
 * New Playlist's flow, from the press that starts it (call it before anything
 * awaits): reads the playlists' [names], asks for a name (the first free "New
 * Playlist" filled in, [names] refused), then hands it to [named]. The prompt
 * and any card [named] opens highlight what the press was on. Resolves with
 * what [named] does, or null when cancelled.
 */
const promptNewPlaylist = <T,>(
  names: () => Promise<readonly string[]>,
  named: (name: string) => Promise<T | null>,
): Promise<T | null> =>
  followUp(async () => {
    const name = await askNewPlaylistName(await names());
    return name === null ? null : named(name);
  });

const createNamedPlaylist = async (
  name: string,
  songs?: () => Promise<readonly PlaylistSong[]>,
): Promise<NamedPlaylist | null> => {
  try {
    const rows = songs === undefined ? [] : await songs();
    if (songs !== undefined && rows.length === 0) {
      toast(describePlaylistAdd(name, 0, 0, currentLocalisation().language));
      return null;
    }
    const result = await createPlaylist(name, rows);
    const message =
      songs === undefined
        ? text().created(result.name)
        : describePlaylistAdd(
            result.name,
            result.added,
            result.alreadyIn,
            currentLocalisation().language,
          );
    if (songs !== undefined && result.added > 0) {
      const hasArtwork = (await currentPlaylists().catch(() => [])).find(
        (playlist) => playlist.id === result.playlistId,
      )?.artworkPaths.length;
      void showToast(
        message,
        null,
        hasArtwork ? <PlaylistCreationMosaic playlistId={result.playlistId} /> : null,
      );
      return { id: result.playlistId, name: result.name };
    }
    toast(message);
    return { id: result.playlistId, name: result.name };
  } catch {
    failed(() => text().couldntCreate)();
    return null;
  }
};

/** What renaming or deleting a playlist needs to know about it (any `PlaylistRow` will do). */
export type NamedPlaylist = Pick<PlaylistRow, "id" | "name">;

export const renamePlaylistFlow = (playlist: NamedPlaylist): Promise<void> =>
  followUp(() => renameNamedPlaylist(playlist));

const renameNamedPlaylist = async (playlist: NamedPlaylist): Promise<void> => {
  const names = await playlistNames();
  const name = await askName({
    title: text().renamePlaylist,
    confirmLabel: text().rename,
    initial: playlist.name,
    // Keeping the current name is fine.
    otherNames: names.filter((other) => other !== playlist.name),
  });
  if (name === null || name === playlist.name) return;
  await renamePlaylist(playlist.id, name).catch(failed(() => text().couldntRename));
};

/**
 * Change Image: Android's photo picker, then the crop screen on the picked
 * photo, then that square of it in place of the mosaic.
 */
export const changePlaylistImageFlow = (playlist: NamedPlaylist): Promise<void> =>
  pickPlaylistImage(playlist.id, framePhoto).then(
    () => {},
    failed(() => text().couldntChangeImage),
  );

/** Adjust Image: the crop screen on the original photo, at the last framing. */
export const adjustPlaylistImageFlow = (playlist: NamedPlaylist): Promise<void> =>
  adjustPlaylistImage(playlist.id, framePhoto).then(
    () => {},
    failed(() => text().couldntAdjustImage),
  );

/** Remove Image: the playlist's mosaic shows again. */
export const removePlaylistImageFlow = (playlist: NamedPlaylist): Promise<void> =>
  removePlaylistImage(playlist.id).catch(failed(() => text().couldntRemoveImage));

/**
 * Asks once before deleting [playlists] ("Delete 3 playlists?"), then offers one Undo for all
 * of them (`deletePlaylists`). `onConfirm`
 * runs once confirmed, before they go (the selection bar ends selection mode
 * there, so Cancel keeps it); `onDeleted` once they're gone (leave a deleted
 * playlist's screen).
 */
export const confirmDeletePlaylists = (
  // [otherMembers]: a collaborative playlist's, whom the question says keep a copy.
  playlists: readonly (NamedPlaylist & { readonly otherMembers?: number })[],
  {
    onConfirm,
    onDeleted,
  }: {
    readonly onConfirm?: (() => void) | undefined;
    readonly onDeleted?: (() => void) | undefined;
  } = {},
): void => {
  if (playlists.length === 0) return;
  void confirmAction(confirmPlaylistDeletion(playlists, currentLocalisation().language)).then(
    async (confirmed) => {
      if (!confirmed) return;
      onConfirm?.();
      try {
        const ids = playlists.map((playlist) => playlist.id);
        for (const id of ids) cancelPlaylistImport(id);
        // Where they came from is forgotten only once Undo can't bring them back.
        await deletePlaylists(ids, () => void currentYtLibraryOrigins());
        dropDeletedYtLibraryReads(ids);
        onDeleted?.();
      } catch {
        failed(() => text().couldntDelete(playlists.length))();
      }
    },
  );
};
