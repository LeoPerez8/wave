import { playlistImportView, type ImportLeftOut, type PlaylistImportView } from "@wave/core";
import { ScrollView, View } from "react-native";

import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { presentOverlay } from "@/overlay/overlay";
import { useRenderCount } from "@/perf/perf";

import { cancelPlaylistImport, usePlaylistImports } from "./playlistImports";

/** What [playlistId]'s page shows of its link import (Core's `playlistImportView`); null with none. */
export const usePlaylistImportView = (playlistId: number): PlaylistImportView | null => {
  const { language } = useLocalisation();
  return playlistImportView(usePlaylistImports(), playlistId, language);
};

/**
 * The playlist page's import line, under its length, once the import is
 * done: that only the source's first songs came, and how many songs were
 * listed twice (or, of an import an older Wave kept, weren't found), with
 * Show (the list, when there is one) and Dismiss.
 */
export function PlaylistImportLine({ playlistId }: { playlistId: number }) {
  useRenderCount("PlaylistImportLine");
  const view = usePlaylistImportView(playlistId);
  const { strings } = useLocalisation();
  if (view === null) return null;
  const { leftOut } = view;
  return (
    <View>
      <Text variant="footnote" tone="accent" tabular accessibilityLiveRegion="polite">
        {view.line}
      </Text>
      <View className="flex-row items-center" style={{ gap: CELL * 3 }}>
        {leftOut === null ? null : (
          <TextButton
            label={strings.imports.show}
            opensMenu
            onPress={() => void showLeftOut(leftOut)}
          />
        )}
        <TextButton
          label={strings.imports.dismiss}
          onPress={() => cancelPlaylistImport(playlistId)}
        />
      </View>
    </View>
  );
}

/** The songs an import left out, under their headings, scrolling when they don't fit. */
const showLeftOut = (leftOut: ImportLeftOut): Promise<void> =>
  presentOverlay<void>({
    label: leftOut.title,
    dismissed: undefined,
    render: (finish) => <LeftOutCard leftOut={leftOut} finish={() => finish(undefined)} />,
  });

function LeftOutCard({ leftOut, finish }: { leftOut: ImportLeftOut; finish: () => void }) {
  const { strings } = useLocalisation();
  return (
    <>
      <View style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL * 2, flexShrink: 1 }}>
        <Text variant="title3">{leftOut.title}</Text>
        <ScrollView bounces={false} overScrollMode="never" style={{ flexGrow: 0 }}>
          <Text variant="subheadline" tone="secondary">
            {leftOut.message}
          </Text>
          {leftOut.sections.map((section) => (
            <View key={section.heading} style={{ paddingTop: CELL * 2, gap: CELL / 2 }}>
              <Text variant="subheadline" weight={500} accessibilityRole="header">
                {section.heading}
              </Text>
              <Text variant="subheadline" tone="secondary">
                {section.songs.join("\n")}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
      <View className="flex-row items-center justify-end">
        <TextButton label={strings.imports.ok} onPress={finish} />
      </View>
    </>
  );
}
