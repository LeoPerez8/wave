import {
  sameFailedDownload,
  type FailedDownload,
  type FailedGroupRow,
  type FailedHeaderRow,
} from "@wave/core";
import { memo } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { CELL } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { DownloadSongRow } from "@/settings/DownloadSongRow";
import { SECTION_GAP } from "@/settings/SettingsPage";
import { clearFailedDownloads, retryFailedDownloads } from "@/ytmusic/YtDownloads";

/**
 * Settings › Downloads' failed songs are rows of the page's one virtualized list (Core's
 * `failedDownloadRows`), under the songs on their way: this header, then while it's expanded the
 * songs grouped by why they failed. These rows draw no SVG; their action buttons disable press
 * motion so hundreds of failed songs don't register animated styles (#446, #465).
 */

// Each action can take a line of its own at large font scales.
const actionStyle = { maxWidth: "100%" } as const;

function FailureActions({
  failed,
  scope,
  reason,
}: {
  failed: readonly FailedDownload<NativeYtSong>[];
  scope: "all" | "group" | "song";
  reason?: string;
}) {
  const {
    strings: { settings },
  } = useLocalisation();
  const tone = scope === "song" ? "accent" : "secondary";
  return (
    <View className="flex-row flex-wrap items-center" style={{ columnGap: CELL * 3 }}>
      {failed.some((item) => item.retry !== null) && (
        <TextButton
          motion="none"
          style={actionStyle}
          tone={tone}
          label={scope === "all" ? settings.retryAll : settings.retryDownload}
          accessibilityLabel={reason === undefined ? undefined : settings.retryLine(reason)}
          onPress={() => retryFailedDownloads(failed)}
        />
      )}
      <TextButton
        motion="none"
        style={actionStyle}
        tone={tone}
        label={scope === "all" ? settings.clearAll : settings.remove}
        accessibilityLabel={
          reason !== undefined
            ? settings.removeFailure(reason)
            : scope === "song"
              ? settings.removeFromFailedDownloads
              : settings.clearAll
        }
        onPress={() => clearFailedDownloads(failed)}
      />
    </View>
  );
}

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
      <View
        className="flex-row flex-wrap items-center justify-between"
        style={{ minHeight: 49, columnGap: CELL * 1.5 }}
      >
        <Text variant="subheadline" weight={500} accessibilityRole="header">
          {row.line}
        </Text>
        <TextButton
          motion="none"
          style={actionStyle}
          labelVariant={{ variant: "subheadline" }}
          label={
            row.expanded
              ? strings.settings.collapseFailures
              : strings.settings.showFailures(failed.length)
          }
          accessibilityState={{ expanded: row.expanded }}
          accessibilityLabel={
            row.expanded ? strings.settings.hideFailedSongs : strings.settings.showFailedSongs
          }
          onPress={onToggle}
        />
      </View>
      <Hairline />
      {row.expanded && failed.length > 1 && <FailureActions scope="all" failed={failed} />}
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

export const FailedGroupHeader = memo(
  function FailedGroupHeader({
    row,
    first,
  }: {
    row: FailedGroupRow<NativeYtSong>;
    first: boolean;
  }) {
    return (
      <View style={{ marginTop: first ? CELL * 3 : SECTION_GAP }}>
        <Text variant="footnote" tone="secondary" accessibilityRole="header">
          {row.line}
        </Text>
        <FailureActions scope="group" failed={row.failed} reason={row.line} />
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
    const { song, line, detail } = failed;
    return (
      <DownloadSongRow song={song} covers={covers} line={line} detail={detail} actionsBelow>
        <FailureActions scope="song" failed={[failed]} />
      </DownloadSongRow>
    );
  },
  (before, after) =>
    before.covers === after.covers && sameFailedDownload(before.failed, after.failed),
);
