import { versionHistoryEntries, type VersionHistoryEntry } from "@wave/core";
import { useEffect } from "react";
import { View } from "react-native";
import { Text } from "@/components/Text";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { TextButton } from "@/components/TextButton";
import { useScreenContent, useSettledOnce } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { SettingsNote, SettingsPageScreen, SettingsSectionHeading } from "@/settings/SettingsPage";
import { setSendLogs, useSendLogs } from "@/settings/sendLogs";
import { useUpdateUnderWay } from "@/updates/appUpdates";
import { RUNNING_VERSION } from "@/updates/runningVersion";
import { UpdateCheckRefreshControl } from "@/updates/UpdateCheckRefreshControl";
import { VersionHistoryStrip } from "@/updates/VersionHistoryStrip";
import {
  VERSION_HISTORY_CHANNEL,
  useVersionHistory,
  versionHistory,
} from "@/updates/versionHistory";

/** One release: its version (with "Current" on the running one), its date, then its lines. */
function Release({ entry }: { entry: VersionHistoryEntry }) {
  const { strings } = useLocalisation();
  const version = strings.appUpdates.version(entry.version);
  return (
    <View style={{ gap: CELL }}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={[
          version,
          entry.current ? strings.versionHistory.current : null,
          entry.date,
        ]
          .filter((part) => part !== null)
          .join(", ")}
      >
        <View className="flex-row items-baseline" style={{ gap: CELL }}>
          <Text variant="title3" selectable>
            {version}
          </Text>
          {entry.current && (
            <Text variant="footnote" weight={500} tone="accent">
              {strings.versionHistory.current}
            </Text>
          )}
        </View>
        {entry.date !== null && (
          <Text variant="footnote" tone="secondary">
            {entry.date}
          </Text>
        )}
      </View>
      {entry.sections.map(({ title, lines }) => (
        <View key={title} style={{ gap: CELL / 2, paddingTop: CELL }}>
          <Text variant="footnote" weight={500} tone="secondary">
            {title}
          </Text>
          {lines.map((line) => (
            <Text key={line} variant="body">
              {line}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The Logs section: Send logs to Leo and its note (docs/spec.md, App log, Uploads). */
function LogsSection() {
  const { strings } = useLocalisation();
  const on = useSendLogs();
  return (
    <View>
      <SettingsSectionHeading>{strings.versionHistory.logsHead}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.versionHistory.sendLogs}
        value={on}
        onValueChange={setSendLogs}
      />
      <Hairline />
      <SettingsNote>{strings.versionHistory.sendLogsNote}</SettingsNote>
    </View>
  );
}

/**
 * Settings › Version History: the Logs section (Send logs to Leo), then the channel's releases newest first, as Core's
 * `versionHistoryEntries` lays them out. It opens with the last list read,
 * kept on the phone, and reads the history again; that list stays while it
 * does and when the read fails, so "Couldn't load" shows only with nothing kept. The read
 * starts once the push has settled, so the first frame and Back never wait on it. A pull checks
 * for updates now and reads the history again; the strip on top follows the check, its download
 * and Install Now (#1799).
 */
export default function VersionHistoryScreen() {
  const { language, strings } = useLocalisation();
  const { status, releases } = useVersionHistory();
  // Read as one value, so a download's percent redraws the strip alone.
  const stripShown = useUpdateUnderWay();
  useScreenContent(true);
  const settled = useSettledOnce("versionHistory");
  useEffect(() => {
    if (settled) versionHistory.load();
  }, [settled]);

  const entries =
    releases === null
      ? null
      : versionHistoryEntries({
          releases,
          runningVersion: RUNNING_VERSION,
          channel: VERSION_HISTORY_CHANNEL,
          language,
        });
  const failed = status === "failed" && (entries === null || entries.length === 0);

  return (
    <SettingsPageScreen page="versionHistory" refreshControl={<UpdateCheckRefreshControl />}>
      {stripShown && <VersionHistoryStrip />}
      <LogsSection />
      {failed ? (
        <View style={{ paddingTop: CELL * 3 }}>
          <Text variant="subheadline" tone="secondary">
            {strings.versionHistory.failed}
          </Text>
          <TextButton label={strings.versionHistory.tryAgain} onPress={versionHistory.load} />
        </View>
      ) : entries !== null && entries.length === 0 && status !== "loading" ? (
        <Text variant="subheadline" tone="secondary" style={{ paddingTop: CELL * 3 }}>
          {strings.versionHistory.empty}
        </Text>
      ) : (
        (entries ?? []).map((entry) => <Release key={entry.version} entry={entry} />)
      )}
    </SettingsPageScreen>
  );
}
