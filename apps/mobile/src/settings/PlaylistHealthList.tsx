import {
  displayTag,
  formatStorageSize,
  joinArtists,
  withLeavingRows,
  type LeavingRow,
} from "@wave/core";
import type { UpdatedGenre } from "@wave/client/db/genreChanges";
import { useEffect, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { ensureEntrySwaps, undoEntrySwapOf, useEntrySwaps } from "@/library/entrySwaps";
import {
  ensureUpdatedGenres,
  genreReplacedSince,
  undoGenreUpdate,
  useUpdatedGenres,
} from "@/library/genreUpdates";
import { useHealthOnline } from "@/library/libraryHealth";
import {
  downloadPlaylists,
  ensurePlaylistHealth,
  findOtherVersions,
  keepOne,
  playlistHealthFiles,
  removeEntry,
  searchEntriesAgain,
  usePlaylistHealth,
  type PlaylistHealthState,
} from "@/library/playlistHealth";
import { useLocalisation } from "@/localisation/localisation";
import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { BottomAction, useListBottomRoom } from "./BottomAction";
import { GenreLine } from "./GenreLine";
import { HealthListBody } from "./HealthListBody";
import { SettingsEditorScreen } from "./SettingsPage";

/** A Playlists row's list, or the entries swapped or genres replaced on their own. */
export type PlaylistList =
  "not-found" | "unavailable" | "repeated" | "online-only" | "swapped" | "genres-updated";

/** The lists, by their route. */
export const PLAYLIST_LISTS: readonly PlaylistList[] = [
  "not-found",
  "unavailable",
  "repeated",
  "online-only",
  "swapped",
  "genres-updated",
];

type Strings = ReturnType<typeof useLocalisation>["strings"];

/** What a list draws: its rows, and the button fixed at its bottom (null: none). */
interface ListBody {
  readonly body: ReactNode;
  readonly bottom: ReactNode;
}

/**
 * A Playlists row's list, drawn from memory (#1599). Not Found: each entry with Remove, Search N
 * Again on top. Unavailable: each entry, Find N on top. Repeated: each song held twice with Keep
 * One, Keep One in All at the bottom. Only Play Online: each playlist with its count, size and
 * Download, Download All at the bottom. Swapped for You: each swap with Undo. Updated Genres: each change with Undo. Offline (or with
 * YT Music off) Search, Find and Download fade; Remove, Keep One and Undo work.
 */
export function PlaylistHealthList({ list }: { list: PlaylistList }) {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const p = h.playlists;
  const state = usePlaylistHealth();
  const online = useHealthOnline();
  const ytMusicOn = useYtMusicEnabled();
  const bottomRoom = useListBottomRoom();
  useEffect(() => {
    if (list === "swapped") ensureEntrySwaps();
    else if (list === "genres-updated") ensureUpdatedGenres();
    else ensurePlaylistHealth();
  }, [list]);
  const read = list === "swapped" || list === "genres-updated" || state.status === "ready";
  useScreenContent(read);
  const title =
    list === "swapped"
      ? h.swapped.title
      : list === "genres-updated"
        ? h.genreUpdates.title
        : p.problems[
            list === "not-found" ? "notFound" : list === "online-only" ? "onlineOnly" : list
          ];
  const size = (bytes: number) => formatStorageSize(bytes, language);
  const network = { search: online && ytMusicOn, download: online };

  const { body, bottom }: ListBody =
    list === "swapped"
      ? { body: <SwappedRows strings={strings} />, bottom: null }
      : list === "genres-updated"
        ? { body: <UpdatedGenreRows strings={strings} />, bottom: null }
        : listBody(list, state, { strings, language }, size, network);

  return (
    <SettingsEditorScreen title={title}>
      <HealthListBody read={read}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomRoom,
          }}
        >
          <MotionRows>
            {body}
            <MotionRow>
              <Hairline />
            </MotionRow>
          </MotionRows>
        </ScrollView>
      </HealthListBody>
      <BottomAction>{bottom}</BottomAction>
    </SettingsEditorScreen>
  );
}

/** A Playlists list's rows and bottom button, from the count in memory. */
const listBody = (
  list: Exclude<PlaylistList, "swapped" | "genres-updated">,
  state: PlaylistHealthState,
  { strings, language }: ReturnType<typeof useLocalisation>,
  size: (bytes: number) => string,
  network: { readonly search: boolean; readonly download: boolean },
): ListBody => {
  const p = strings.libraryHealth.playlists;
  if (state.status !== "ready") return { body: null, bottom: null };
  const { health } = state;
  switch (list) {
    case "not-found":
    case "unavailable": {
      const notFound = list === "not-found";
      const items = playlistHealthFiles(
        state,
        notFound ? health.ids.notFound : health.ids.unavailable,
      );
      const ids = items.map((item) => item.id);
      return {
        body: (
          <>
            <Head line={(notFound ? p.listLine.notFound : p.listLine.unavailable)(items.length)}>
              {items.length > 0 && (
                <TextButton
                  label={(notFound ? p.searchAllAgain : p.findAll)(items.length)}
                  disabled={!network.search}
                  onPress={() => (notFound ? searchEntriesAgain(ids) : findOtherVersions(ids))}
                />
              )}
            </Head>
            {items.map((item) => (
              <EntryRow
                key={item.id}
                title={item.title}
                line={p.entryLine(item.artist, item.playlistName)}
                {...(notFound && {
                  action: p.remove,
                  actionLabel: p.removeFor(item.title, item.playlistName),
                  onAction: () => removeEntry(item.id),
                })}
              />
            ))}
          </>
        ),
        bottom: null,
      };
    }
    case "repeated": {
      const groups = health.repeated;
      return {
        body: (
          <>
            <Head line={p.listLine.repeated(groups.length)} />
            {groups.map((group) => {
              const item = state.byId.get(group.ids[0] ?? -1);
              if (item === undefined) return null;
              return (
                <EntryRow
                  key={item.id}
                  title={item.title}
                  line={`${displayTag(item.artist, "artist", language)} · ${p.repeatedLine(group.ids.length, item.playlistName)}`}
                  action={p.keepOne}
                  actionLabel={p.keepOneFor(item.title, item.playlistName)}
                  onAction={() => keepOne([group])}
                />
              );
            })}
          </>
        ),
        bottom:
          groups.length > 0 ? (
            <TextButton
              variant="pill"
              className="items-center"
              label={p.keepOneInAll}
              onPress={() => keepOne(groups)}
            />
          ) : null,
      };
    }
    case "online-only": {
      const playlists = state.onlineOnly;
      return {
        body: (
          <>
            <Head line={p.listLine.onlineOnly(health.ids.onlineOnly.length, playlists.length)} />
            {playlists.map((row) => {
              const name = state.byId.get(row.ids[0] ?? -1)?.playlistName ?? "";
              return (
                <EntryRow
                  key={row.playlistId}
                  title={name}
                  line={p.playlistLine(row.ids.length, size(row.bytes))}
                  action={p.actions.download}
                  actionLabel={p.downloadFor(name)}
                  disabled={!network.download}
                  onAction={() => downloadPlaylists([row.playlistId])}
                />
              );
            })}
          </>
        ),
        bottom:
          playlists.length > 0 ? (
            <TextButton
              variant="pill"
              className="items-center"
              label={p.downloadAll(size(health.onlineOnlyBytes))}
              disabled={!network.download}
              onPress={() => downloadPlaylists(playlists.map((row) => row.playlistId))}
            />
          ) : null,
      };
    }
  }
};

/**
 * Swapped for You: how many playlist entries swapped their music video for the original on their
 * own, a note on what that means, then each swap, newest first, with its artist, its playlist
 * and Undo. Undo works offline: it writes the entry only.
 */
function SwappedRows({ strings }: { strings: Strings }) {
  const h = strings.libraryHealth;
  const swaps = useEntrySwaps();
  return (
    <>
      <Head line={h.swapped.count(swaps.length)} />
      <Text variant="footnote" tone="secondary" style={{ paddingBottom: CELL * 2 }}>
        {h.swapped.note}
      </Text>
      {swaps.map((swap) => (
        <EntryRow
          key={swap.entry}
          title={swap.original.title}
          line={h.swapped.line(joinArtists(swap.original.artists), swap.playlistName)}
          action={h.undo}
          actionLabel={h.swapped.undoFor(swap.original.title)}
          onAction={() => undoEntrySwapOf(swap.entry)}
        />
      ))}
    </>
  );
}

const trackOf = (song: UpdatedGenre): number => song.trackId;

/**
 * Updated Genres: how many songs Wave gave another genre on its own, a note on what Undo does,
 * then each, newest first, with its old and new genre and Undo, which works offline. Undo gives
 * the genre back at the tap; the row stays until its line has played back.
 */
function UpdatedGenreRows({ strings }: { strings: Strings }) {
  const h = strings.libraryHealth;
  const songs = useUpdatedGenres();
  const [openedAt] = useState(Date.now);
  const [leaving, setLeaving] = useState<readonly LeavingRow<UpdatedGenre, number>[]>([]);
  const shown = withLeavingRows(songs, leaving, trackOf);
  const standing = new Set(songs.map(trackOf));
  const drop = (trackId: number) =>
    setLeaving((rows) => rows.filter(({ row }) => row.trackId !== trackId));
  return (
    <>
      <Head line={h.swapped.count(songs.length)} />
      <Text variant="footnote" tone="secondary" style={{ paddingBottom: CELL * 2 }}>
        {h.genreUpdates.note}
      </Text>
      {shown.map((song, index) => (
        <EntryRow
          key={song.trackId}
          title={song.title}
          line={
            <GenreLine
              before={song.before.join(", ")}
              after={h.genreUpdates.becomes(song.after)}
              artist={h.genreUpdates.artist(song.artist)}
              undone={!standing.has(song.trackId)}
              justWritten={genreReplacedSince(song.trackId, openedAt)}
              onUndone={() => drop(song.trackId)}
            />
          }
          action={h.undo}
          actionLabel={h.genreUpdates.undoFor(song.title)}
          disabled={!standing.has(song.trackId)}
          onAction={() => {
            const above = shown.slice(0, index).map(trackOf);
            setLeaving((rows) => [
              ...rows.filter(({ row }) => row.trackId !== song.trackId),
              { row: song, above },
            ]);
            undoGenreUpdate(song.trackId);
          }}
        />
      ))}
    </>
  );
}

/** A list's line under its title, and the button acting on all of it. */
function Head({ line, children }: { line: string; children?: ReactNode }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <Text variant="body" tone="secondary">
        {line}
      </Text>
      {children !== undefined && children !== false && (
        <View className="items-start">{children}</View>
      )}
    </View>
  );
}

/** One entry (or playlist), one of its list's `MotionRows`: its title over its line, and its own button. */
function EntryRow({
  title,
  line,
  action,
  actionLabel,
  disabled,
  onAction,
}: {
  title: string;
  line: ReactNode;
  action?: string;
  actionLabel?: string;
  disabled?: boolean;
  onAction?: () => void;
}) {
  return (
    <MotionRow>
      <Hairline />
      <View className="flex-row items-center py-2" style={{ minHeight: grid.row, gap: CELL }}>
        <View className="flex-1" accessible>
          <Text verbatim numberOfLines={1} variant="subheadline" weight={500}>
            {title}
          </Text>
          {typeof line === "string" ? (
            <Text verbatim numberOfLines={2} variant="footnote" tone="secondary">
              {line}
            </Text>
          ) : (
            line
          )}
        </View>
        {action !== undefined && onAction !== undefined && (
          <TextButton
            label={action}
            accessibilityLabel={actionLabel}
            disabled={disabled}
            onPress={onAction}
          />
        )}
      </View>
    </MotionRow>
  );
}
