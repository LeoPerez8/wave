import { formatDuration } from "@wave/core";
import { useEffect } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import {
  cancelVideoSwap,
  ensureLibraryHealth,
  healthFiles,
  swapForOriginal,
  useHealthCount,
  useHealthOnline,
  useVideoOriginals,
  useVideoSwapRun,
} from "@/library/libraryHealth";
import { useLocalisation } from "@/localisation/localisation";

import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

/**
 * Music Videos: the Library files that are a music video and whose original a search found.
 * Each shows the video's length beside the original's (an intro or an outro the album cut
 * doesn't have) and Swap; Swap N for the Original at the bottom swaps them all. While a swap
 * runs, the first says it is downloading and the others are queued.
 */
export function LibraryHealthVideos() {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const v = h.videos;
  const count = useHealthCount();
  const originals = useVideoOriginals();
  const run = useVideoSwapRun();
  const online = useHealthOnline();
  const insets = useSafeAreaInsets();
  useEffect(() => void ensureLibraryHealth(), []);
  const health = count.status === "ready" ? count.health : null;
  useScreenContent(health !== null);
  const ids = health?.counts.videos.ids ?? [];
  const running = run.status === "running";
  // A video swapped during the run leaves the list, as the count falls.
  const swapped = new Set(running ? run.ids.slice(0, run.done) : []);
  const files = healthFiles(ids).filter((file) => !swapped.has(file.id));
  const swappingNow = running ? (run.ids[run.done] ?? null) : null;
  const queued = new Set(running ? run.ids.slice(run.done + 1) : []);
  return (
    <SettingsEditorScreen title={h.problems.videos}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
          {running ? v.progress(run.done, run.ids.length) : v.listLine(files.length)}
        </Text>
        <Text
          variant="footnote"
          tone="secondary"
          style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}
        >
          {v.note}
        </Text>
        {files.map((file) => {
          const original = originals.get(file.id);
          const state =
            file.id === swappingNow ? v.downloading : queued.has(file.id) ? v.queued : null;
          return (
            <View key={file.id}>
              <Hairline />
              <View
                className="flex-row items-center py-2"
                style={{ minHeight: grid.row, gap: CELL }}
              >
                <View className="flex-1" accessible>
                  <Text numberOfLines={1} variant="body" weight={500}>
                    {file.title}
                  </Text>
                  <Text numberOfLines={2} variant="footnote" tone="secondary" tabular>
                    {state ??
                      v.line(
                        file.artist,
                        formatDuration(file.durationMs),
                        original === undefined ? "–" : formatDuration(original.durationMs),
                      )}
                  </Text>
                </View>
                {!running && (
                  <TextButton
                    label={v.swap}
                    accessibilityLabel={v.swapFor(file.title)}
                    disabled={!online}
                    onPress={() => void swapForOriginal([file.id])}
                  />
                )}
              </View>
            </View>
          );
        })}
        <Hairline />
      </ScrollView>
      {(running || files.length > 0) && (
        <View
          className="bg-background"
          style={{
            paddingHorizontal: grid.margin,
            paddingTop: CELL,
            paddingBottom: insets.bottom + CELL * 2,
          }}
        >
          <TextButton
            variant="pill"
            className="items-center"
            label={running ? h.cancel : v.swapAll(files.length)}
            disabled={!running && !online}
            onPress={() =>
              running ? cancelVideoSwap() : void swapForOriginal(files.map((f) => f.id))
            }
          />
        </View>
      )}
    </SettingsEditorScreen>
  );
}
