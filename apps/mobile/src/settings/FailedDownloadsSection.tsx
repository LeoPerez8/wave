import {
  sameFailedDownload,
  type FailedDownload,
  type FailedGroupRow,
  type FailedHeaderRow,
} from "@wave/core";
import { memo } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { DownloadSongRow } from "@/settings/DownloadSongRow";
import { SECTION_GAP, SettingsSectionHeading } from "@/settings/SettingsPage";
import { clearFailedDownloads, retryFailedDownloads } from "@/ytmusic/YtDownloads";

/**
 * Settings › Downloads' failed songs are rows of the page's one virtualized list (Core's
 * `failedDownloadRows`), under the songs on their way: this header, then while it's expanded the
 * songs grouped by why they failed. These rows draw no SVG; their action buttons disable press
 * motion so hundreds of failed songs don't register animated styles (#446, #465).
 */

/**
 * The failed section's top row: how many songs failed, Retry All and Clear All for every one
 * ([failed]), and Show or Hide for the songs themselves (collapsed by default).
 */
export const FailedSectionHeader = memo(function FailedSectionHeader({
  row,
  failed,
  onToggle,
}: {
  row: FailedHeaderRow;
  failed: readonly FailedDownload<NativeYtSong>[];
  onToggle: () => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ marginTop: SECTION_GAP }}>
      <SettingsSectionHeading>{row.line}</SettingsSectionHeading>
      <View className="flex-row items-center" style={{ gap: CELL * 3 }}>
        {failed.some((item) => item.retry !== null) && (
          <TextButton
            motion="none"
            label={strings.settings.retryAll}
            tone="secondary"
            onPress={() => retryFailedDownloads(failed)}
          />
        )}
        <TextButton
          motion="none"
          label={strings.settings.clearAll}
          tone="secondary"
          onPress={() => clearFailedDownloads(failed)}
        />
        <View className="flex-1" />
        <TextButton
          motion="none"
          tone="secondary"
          label={row.expanded ? strings.settings.hideSongs : strings.settings.showSongs}
          accessibilityLabel={
            row.expanded ? strings.settings.hideFailedSongs : strings.settings.showFailedSongs
          }
          onPress={onToggle}
        />
      </View>
      <Hairline />
    </View>
  );
});

/** Two lists of failed songs that show and do the same. */
const sameFailedList = (
  a: readonly FailedDownload<NativeYtSong>[],
  b: readonly FailedDownload<NativeYtSong>[],
) =>
  a === b ||
  (a.length === b.length && a.every((each, index) => sameFailedDownload(each, b[index] ?? each)));

/** Retry and Remove beside a reason's label: on its bottom edge, a 48dp target through slop. */
const GROUP_ACTION = {
  tone: "secondary",
  style: { minHeight: 0 },
  hitSlop: { top: CELL * 3, bottom: CELL / 4 },
} as const;

/**
 * The header of the songs that failed for one reason: the reason and how many as a label, 8dp over
 * its songs, then Retry and Remove for all of them. The [first] reason sits 24dp under the
 * section's row (clear of its buttons' slop); a later one 40dp under the songs before.
 */
export const FailedGroupHeader = memo(
  function FailedGroupHeader({
    row,
    first,
  }: {
    row: FailedGroupRow<NativeYtSong>;
    first: boolean;
  }) {
    const { strings } = useLocalisation();
    return (
      <View style={{ marginTop: first ? CELL * 3 : SECTION_GAP }}>
        <View className="mb-2 flex-row items-end" style={{ gap: CELL * 3 }}>
          <CatalogLine header className="flex-1">
            {row.line}
          </CatalogLine>
          {row.failed.some((item) => item.retry !== null) && (
            <TextButton
              motion="none"
              label={strings.settings.retry}
              accessibilityLabel={strings.settings.retryLine(row.line)}
              onPress={() => retryFailedDownloads(row.failed)}
              {...GROUP_ACTION}
            />
          )}
          <TextButton
            motion="none"
            label={strings.settings.remove}
            accessibilityLabel={strings.settings.removeFailure(row.line)}
            onPress={() => clearFailedDownloads(row.failed)}
            {...GROUP_ACTION}
          />
        </View>
        <Hairline />
      </View>
    );
  },
  (before, after) =>
    before.first === after.first &&
    before.row.line === after.row.line &&
    sameFailedList(before.row.failed, after.row.failed),
);

/**
 * One failed song: its artwork, title and artists, why it failed (with what actually went wrong
 * when that adds something), Retry, and Remove, which clears it alone as Clear All clears every
 * song, without asking: its menu offers Download again. It only renders again when what it shows
 * or does changed (Core's `sameFailedDownload`).
 */
export const FailedDownloadRow = memo(
  function FailedDownloadRow({
    failed,
    covers,
  }: {
    failed: FailedDownload<NativeYtSong>;
    covers: boolean;
  }) {
    const { strings } = useLocalisation();
    const { song, line, detail } = failed;
    return (
      <DownloadSongRow song={song} covers={covers} line={line} detail={detail}>
        {failed.retry !== null && (
          <TextButton
            motion="none"
            label={strings.settings.retry}
            onPress={() => retryFailedDownloads([failed])}
          />
        )}
        <TextButton
          motion="none"
          label={strings.settings.remove}
          accessibilityLabel={strings.settings.removeFromFailedDownloads}
          onPress={() => clearFailedDownloads([failed])}
        />
      </DownloadSongRow>
    );
  },
  (before, after) =>
    before.covers === after.covers && sameFailedDownload(before.failed, after.failed),
);
