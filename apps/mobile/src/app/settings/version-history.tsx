import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { MotionSlot } from "@/motion/MotionSlot";
import { useIsFocused } from "expo-router";
import { versionHistoryEntries, type VersionHistoryEntry } from "@wave/core";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/Text";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { TextButton } from "@/components/TextButton";
import { useScreenContent, useSettledOnce } from "@/lib/screenTiming";
import { exportAppLog, saveAppLog } from "@/log/appLog";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { WaveAppLog } from "@/native/waveAppLog";
import { showToast } from "@/overlay/toast";
import {
  SECTION_GAP,
  SettingsNote,
  SettingsPageRow,
  SettingsPageScreen,
  SettingsSectionHeading,
} from "@/settings/SettingsPage";
import { setSendLogs, useSendLogs } from "@/settings/sendLogs";
import { useUpdateUnderWay } from "@/updates/appUpdates";
import { switchBetaTester } from "@/updates/betaTesterSwitch";
import { useFollowedChannel } from "@/updates/followedChannel";
import { RUNNING_VERSION } from "@/updates/runningVersion";
import { setShowWhatsNew, useShowWhatsNew } from "@/updates/showWhatsNew";
import { UpdateCheckRefreshControl } from "@/updates/UpdateCheckRefreshControl";
import { VersionHistoryStrip } from "@/updates/VersionHistoryStrip";
import { useVersionHistory, versionHistory } from "@/updates/versionHistory";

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
        <View key={title} style={{ gap: CELL, paddingTop: CELL }}>
          <CatalogLine header>{title}</CatalogLine>
          <View style={{ gap: CELL / 2 }}>
            {lines.map((line) => (
              <Text key={line} variant="body">
                {line}
              </Text>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const saveLogs = (): void => {
  saveAppLog().then(
    () => void showToast(currentLocalisation().strings.settings.savedToDownloadsWave),
    (error: unknown) => {
      console.warn("[wave] Couldn't save the logs", error);
      void showToast(currentLocalisation().strings.settings.couldntSaveTheLogs);
    },
  );
};

const exportLogs = (): void => {
  exportAppLog().catch((error: unknown) => {
    console.warn("[wave] Couldn't export the logs", error);
    void showToast(currentLocalisation().strings.versionHistory.couldntExportLogs);
  });
};

/** Holds the JS thread for five seconds, as a frozen screen would: the app log records a freeze. */
const stallJsThread = (): void => {
  setTimeout(() => {
    const until = Date.now() + 5_000;
    while (Date.now() < until) {
      // Busy on purpose.
    }
  }, 0);
};

/**
 * The Updates section: Show What's New and Beta tester with their notes (docs/spec.md, What's New
 * and Beta tester). A build that follows no channel, with updates off, has no Beta tester.
 */
function UpdatesSection() {
  const { strings } = useLocalisation();
  const on = useShowWhatsNew();
  const channel = useFollowedChannel();
  return (
    <View>
      <SettingsSectionHeading>{strings.versionHistory.updatesHead}</SettingsSectionHeading>
      <SettingsSwitch
        label={strings.versionHistory.showWhatsNew}
        value={on}
        onValueChange={setShowWhatsNew}
      />
      <Hairline />
      <SettingsNote>{strings.versionHistory.showWhatsNewNote}</SettingsNote>
      {channel !== null && (
        <>
          <SettingsSwitch
            label={strings.versionHistory.betaTester}
            value={channel === "ti"}
            onValueChange={(on) => void switchBetaTester(on)}
          />
          <Hairline />
          <SettingsNote>{strings.versionHistory.betaTesterNote}</SettingsNote>
        </>
      )}
    </View>
  );
}

/**
 * The Logs section: Send logs to Leo and its note (docs/spec.md, App log, Uploads), then Save Logs
 * and Export Logs side by side, for a phone that isn't signed in or is offline.
 */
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
      <View className="flex-row" style={{ gap: CELL * 1.5, paddingTop: CELL }}>
        <TextButton
          label={strings.settings.saveLogs}
          variant="pill"
          onPress={saveLogs}
          className="flex-1 items-center"
          labelProps={{ numberOfLines: 1 }}
        />
        <TextButton
          label={strings.versionHistory.exportLogs}
          variant="pill"
          onPress={exportLogs}
          className="flex-1 items-center"
          labelProps={{ numberOfLines: 1 }}
        />
      </View>
    </View>
  );
}

/**
 * Debug builds only: what the app log records a crash and a freeze from, for checking it. The
 * page's 40dp section gap is its lead.
 */
function DiagnosticsSection() {
  const { strings } = useLocalisation();
  const text = strings.versionHistory;
  return (
    <View>
      <SettingsSectionHeading>{text.diagnosticsHead}</SettingsSectionHeading>
      <SettingsPageRow
        title={text.crash}
        summary={null}
        destructive
        onPress={() => WaveAppLog?.crash()}
      />
      <SettingsPageRow title={text.freezeJs} summary={null} onPress={stallJsThread} />
      <SettingsNote>{text.debugNote}</SettingsNote>
    </View>
  );
}

/**
 * Settings › Version History, which the About Wave row opens: the Updates section (Show What's
 * New and Beta tester), the Logs section (Send logs to Leo, Save Logs and Export Logs), then the channel's releases newest first, as Core's
 * `versionHistoryEntries` lays them out. It opens with the last list read,
 * kept on the phone, and reads the history again; that list stays while it
 * does and when the read fails, so "Couldn't load" shows only with nothing kept. The read
 * starts once the push has settled, so the first frame and Back never wait on it. A pull checks
 * for updates now and reads the history again; the strip on top follows the check, its download
 * and Install Now (#1799). A debug build ends with Crash and Freeze JS.
 */
export default function VersionHistoryScreen() {
  const { language, strings } = useLocalisation();
  const { status, releases } = useVersionHistory();
  const channel = useFollowedChannel();
  // Read as one value, so a download's percent redraws the strip alone.
  const focused = useIsFocused();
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
          channel,
          language,
        });
  // The kept list is staged in as the page opens, and was there all along; one read or another
  // channel's arrives.
  const [opened] = useState({ kept: entries !== null && entries.length > 0, channel });
  const arrives = !opened.kept || opened.channel !== channel;
  const failed = status === "failed" && (entries === null || entries.length === 0);

  return (
    <MotionRows>
      <SettingsPageScreen page="versionHistory" refreshControl={<UpdateCheckRefreshControl />}>
        <View>
          <MotionSlot active={focused}>
            {stripShown && (
              <View style={{ paddingBottom: SECTION_GAP }}>
                <VersionHistoryStrip />
              </View>
            )}
          </MotionSlot>
          <UpdatesSection />
        </View>
        <LogsSection />
        {failed ? (
          <MotionRow key="failed" style={{ paddingTop: CELL * 3 }}>
            <Text variant="subheadline" tone="secondary">
              {strings.versionHistory.failed}
            </Text>
            <TextButton label={strings.versionHistory.tryAgain} onPress={versionHistory.load} />
          </MotionRow>
        ) : entries !== null && entries.length === 0 && status !== "loading" ? (
          <MotionRow key="empty" style={{ paddingTop: CELL * 3 }}>
            <Text variant="subheadline" tone="secondary">
              {strings.versionHistory.empty}
            </Text>
          </MotionRow>
        ) : (
          (entries ?? []).map((entry) => (
            <MotionRow key={entry.version} arrives={arrives}>
              <Release entry={entry} />
            </MotionRow>
          ))
        )}
        {__DEV__ && WaveAppLog !== null && <DiagnosticsSection />}
      </SettingsPageScreen>
    </MotionRows>
  );
}
