import { formatDuration, videoSwapProgress, videoSwapRows } from "@wave/core";
import { useEffect } from "react";
import { ScrollView, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import {
  cancelVideoSwap,
  ensureLibraryHealth,
  swapForOriginal,
  useHealthCount,
  useHealthOnline,
  useVideoSwapRun,
} from "@/library/libraryHealth";
import { useLocalisation } from "@/localisation/localisation";
import { Appear } from "@/motion/Appear";
import { MotionRow, MotionRows } from "@/motion/MotionRows";
import { MotionSwap } from "@/motion/MotionSwap";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import { BottomAction, useListBottomRoom } from "./BottomAction";
import { HealthListBody } from "./HealthListBody";
import { SettingsEditorScreen } from "./SettingsPage";

/**
 * Library Health › Music Videos: the Library files that are a music video and whose original a
 * search found. Each shows the video's length beside the original's (an intro or an outro the
 * album cut doesn't have) and Swap; Swap N for the Original at the bottom swaps them all. While
 * a swap runs, the line says how far it is, the video it is on downloads its original, the rest
 * are queued, swapped videos leave the list and the bottom button is Cancel. Swap downloads the
 * original from YouTube Music: offline or with YT Music off it fades.
 */
export function LibraryHealthVideos() {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const v = h.videos;
  const count = useHealthCount();
  const run = useVideoSwapRun();
  const online = useHealthOnline();
  const ytMusicOn = useYtMusicEnabled();
  const canSwap = online && ytMusicOn;
  const bottomRoom = useListBottomRoom();
  useEffect(() => void ensureLibraryHealth(), []);
  const ready = count.status === "ready" ? count : null;
  useScreenContent(ready !== null);
  // Each video's file and original are worked out with the count, off the tap path.
  const rows = videoSwapRows(ready?.health.counts.videos.ids ?? [], run).flatMap((row) => {
    const video = ready?.videos.get(row.id);
    return video === undefined ? [] : [{ ...row, ...video }];
  });
  const running = run !== null;
  const progress = run === null ? null : videoSwapProgress(run);
  return (
    <SettingsEditorScreen title={h.problems.videos}>
      <HealthListBody read={ready !== null}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomRoom,
          }}
        >
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {progress !== null
              ? v.progress(progress.done, progress.total)
              : v.listLine(rows.length)}
          </Text>
          <Text
            variant="footnote"
            tone="secondary"
            style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}
          >
            {v.note}
          </Text>
          <MotionRows>
            {rows.map(({ id, state, file, original }) => (
              <MotionRow key={id}>
                <Hairline />
                <View
                  className="flex-row items-center py-2"
                  style={{ minHeight: grid.row, gap: CELL }}
                >
                  <View className="flex-1" accessible>
                    <Text numberOfLines={1} variant="subheadline" weight={500}>
                      {file.title}
                    </Text>
                    <MotionSwap swapKey={state ?? "details"} wraps>
                      <Text numberOfLines={2} variant="footnote" tone="secondary" tabular>
                        {state === "downloading"
                          ? v.downloading
                          : state === "queued"
                            ? v.queued
                            : v.line(
                                file.artist,
                                formatDuration(file.durationMs),
                                original.durationMs === null
                                  ? "–"
                                  : formatDuration(original.durationMs),
                              )}
                      </Text>
                    </MotionSwap>
                  </View>
                  <Appear>
                    {!running && (
                      <TextButton
                        label={v.swap}
                        accessibilityLabel={v.swapFor(file.title)}
                        disabled={!canSwap}
                        onPress={() => void swapForOriginal([id])}
                      />
                    )}
                  </Appear>
                </View>
              </MotionRow>
            ))}
            <MotionRow>
              <Hairline />
            </MotionRow>
          </MotionRows>
        </ScrollView>
      </HealthListBody>
      <BottomAction>
        {(running || rows.length > 0) && (
          <TextButton
            variant="pill"
            className="items-center"
            label={running ? h.cancel : v.swapAll(rows.length)}
            disabled={!running && !canSwap}
            onPress={() =>
              running ? cancelVideoSwap() : void swapForOriginal(rows.map((row) => row.id))
            }
          />
        )}
      </BottomAction>
    </SettingsEditorScreen>
  );
}
