import { formatStorageSize, downloadBytesEstimate } from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import {
  downloadEntries,
  ensureLibraryHealth,
  findOtherVersions,
  keepOne,
  playlistHealthFiles,
  removeEntries,
  searchEntriesAgain,
  undoEntrySwapOf,
  useEntrySwaps,
  useHealthOnline,
  usePlaylistHealth,
  type PlaylistHealthFile,
} from "@/library/libraryHealth";
import { useLocalisation } from "@/localisation/localisation";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

/** A Playlists row's list, or the entries swapped on their own. */
export type PlaylistList = "not-found" | "unavailable" | "repeated" | "online-only" | "swapped";

/**
 * A Playlists row's list. Not Found: each entry with Remove, Search N Again on top. Unavailable:
 * each entry, Find N on top. Repeated in a Playlist: each song held twice with Keep One, Keep
 * One in All at the bottom. Only Play Online: each playlist with its count, size and Download.
 * Swapped Automatically: each swap with Undo.
 */
export function PlaylistHealthList({ list }: { list: PlaylistList }) {
  const { strings, language } = useLocalisation();
  const h = strings.libraryHealth;
  const p = h.playlists;
  const state = usePlaylistHealth();
  const swaps = useEntrySwaps();
  const online = useHealthOnline();
  const ytMusicOn = useYtMusicEnabled();
  const insets = useSafeAreaInsets();
  useEffect(() => void ensureLibraryHealth(), []);
  const health = state.status === "ready" ? state.health : null;
  useScreenContent(health !== null);
  const title =
    list === "swapped"
      ? h.swapped.title
      : p.problems[
          list === "not-found" ? "notFound" : list === "online-only" ? "onlineOnly" : list
        ];
  const size = (bytes: number) => formatStorageSize(bytes, language);
  const network = !online || !ytMusicOn;

  let body: ReactNode = null;
  let bottom: ReactNode = null;
  if (health !== null && list === "not-found") {
    const items = playlistHealthFiles(health.ids.notFound);
    body = (
      <>
        <Head line={p.listLine.notFound(items.length)}>
          <TextButton
            label={p.searchAllAgain(items.length)}
            disabled={network}
            onPress={() => searchEntriesAgain(items.map((i) => i.id))}
          />
        </Head>
        {items.map((item) => (
          <EntryRow
            key={item.id}
            title={item.title}
            line={p.entryLine(item.artist, item.playlistName)}
            action={p.remove}
            actionLabel={p.removeFor(item.title, item.playlistName)}
            onAction={() => removeEntries([item.id])}
          />
        ))}
      </>
    );
  } else if (health !== null && list === "unavailable") {
    const items = playlistHealthFiles(health.ids.unavailable);
    body = (
      <>
        <Head line={p.listLine.unavailable(items.length)}>
          <TextButton
            label={p.findAll(items.length)}
            disabled={network}
            onPress={() => findOtherVersions(items.map((i) => i.id))}
          />
        </Head>
        {items.map((item) => (
          <EntryRow
            key={item.id}
            title={item.title}
            line={p.entryLine(item.artist, item.playlistName)}
          />
        ))}
      </>
    );
  } else if (health !== null && list === "repeated") {
    const groups = health.repeated;
    const first = new Map(
      playlistHealthFiles(groups.map((g) => g.ids[0] ?? -1)).map((i) => [i.id, i]),
    );
    body = (
      <>
        <Head line={p.listLine.repeated(groups.length)} />
        {groups.map((group) => {
          const item = first.get(group.ids[0] ?? -1);
          if (item === undefined) return null;
          return (
            <EntryRow
              key={item.id}
              title={item.title}
              line={`${item.artist} · ${p.repeatedLine(group.ids.length, item.playlistName)}`}
              action={p.keepOne}
              onAction={() => keepOne([group])}
            />
          );
        })}
      </>
    );
    if (groups.length > 0)
      bottom = (
        <TextButton
          variant="pill"
          className="items-center"
          label={p.keepOneInAll}
          onPress={() => keepOne(groups)}
        />
      );
  } else if (health !== null && list === "online-only") {
    const byPlaylist = new Map<number, PlaylistHealthFile[]>();
    for (const item of playlistHealthFiles(health.ids.onlineOnly))
      byPlaylist.set(item.playlistId, [...(byPlaylist.get(item.playlistId) ?? []), item]);
    const playlists = [...byPlaylist.values()];
    body = (
      <>
        <Head line={p.listLine.onlineOnly(health.ids.onlineOnly.length, playlists.length)} />
        {playlists.map((items) => {
          const bytes = items.reduce((sum, i) => sum + downloadBytesEstimate(i.durationMs), 0);
          const name = items[0]?.playlistName ?? "";
          return (
            <EntryRow
              key={items[0]?.playlistId}
              title={name}
              line={p.playlistLine(items.length, size(bytes))}
              action={p.actions.download}
              disabled={!online}
              onAction={() => downloadEntries(items.map((i) => i.id))}
            />
          );
        })}
      </>
    );
    if (playlists.length > 0)
      bottom = (
        <TextButton
          variant="pill"
          className="items-center"
          label={p.downloadAll(size(health.onlineOnlyBytes))}
          disabled={!online}
          onPress={() => downloadEntries(health.ids.onlineOnly)}
        />
      );
  } else if (list === "swapped") {
    body = (
      <>
        <Head line={h.swapped.count(swaps.length)} />
        <Text variant="footnote" tone="secondary" style={{ paddingBottom: CELL * 2 }}>
          {h.swapped.note}
        </Text>
        {swaps.map((swap) => (
          <EntryRow
            key={swap.entry}
            title={swap.original.title}
            line={p.entryLine(swap.original.artists.join(", "), swap.playlistName)}
            action={h.undo}
            actionLabel={h.swapped.undoFor(swap.original.title)}
            onAction={() => undoEntrySwapOf(swap.entry)}
          />
        ))}
      </>
    );
  }

  return (
    <SettingsEditorScreen title={title}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
        {body}
        <Hairline />
      </ScrollView>
      {bottom !== null && (
        <View
          className="bg-background"
          style={{
            paddingHorizontal: grid.margin,
            paddingTop: CELL,
            paddingBottom: insets.bottom + CELL * 2,
          }}
        >
          {bottom}
        </View>
      )}
    </SettingsEditorScreen>
  );
}

/** A list's line under its title, and the button acting on all of it. */
function Head({ line, children }: { line: string; children?: ReactNode }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <Text variant="body" tone="secondary">
        {line}
      </Text>
      {children !== undefined && <View className="items-start">{children}</View>}
    </View>
  );
}

/** One entry (or playlist): its title over its line, and its own button. */
function EntryRow({
  title,
  line,
  action,
  actionLabel,
  disabled,
  onAction,
}: {
  title: string;
  line: string;
  action?: string;
  actionLabel?: string;
  disabled?: boolean;
  onAction?: () => void;
}) {
  return (
    <View>
      <Hairline />
      <View className="flex-row items-center py-2" style={{ minHeight: grid.row, gap: CELL }}>
        <View className="flex-1" accessible>
          <Text numberOfLines={1} variant="body" weight={500}>
            {title}
          </Text>
          <Text numberOfLines={2} variant="footnote" tone="secondary">
            {line}
          </Text>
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
    </View>
  );
}
