import { joinArtists } from "@wave/core";
import { useEffect } from "react";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { ensureEntrySwaps, undoEntrySwapOf, useEntrySwaps } from "@/library/entrySwaps";
import { useLocalisation } from "@/localisation/localisation";

import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

/** A list of the playlists' side of Library Health: the entries swapped on their own. */
export type PlaylistList = "swapped";

/**
 * Swapped for You: how many playlist entries swapped their music video for the original on their
 * own, a note on what that means, then each swap, newest first, with its artist, its playlist
 * and Undo. Undo works offline: it writes the entry only.
 */
export function PlaylistHealthList({ list: _list }: { list: PlaylistList }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const swaps = useEntrySwaps();
  useEffect(() => ensureEntrySwaps(), []);
  useScreenContent(true);

  return (
    <SettingsEditorScreen title={h.swapped.title}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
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
        <Hairline />
      </ScrollView>
    </SettingsEditorScreen>
  );
}

/** A list's line under its title. */
function Head({ line }: { line: string }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <Text variant="body" tone="secondary">
        {line}
      </Text>
    </View>
  );
}

/** One entry: its title over its line, and its own button. #2482's lists take it too. */
function EntryRow({
  title,
  line,
  action,
  actionLabel,
  onAction,
}: {
  title: string;
  line: string;
  action: string;
  actionLabel: string;
  onAction: () => void;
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
        <TextButton label={action} accessibilityLabel={actionLabel} onPress={onAction} />
      </View>
    </View>
  );
}
