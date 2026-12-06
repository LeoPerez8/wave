import { useScreenContent } from "@/lib/screenTiming";
import { View } from "react-native";

import {
  setTabScreensChoice,
  TAB_SCREENS_CHOICES,
  tabScreensChoiceWaits,
  useTabScreensChoice,
} from "@/chrome/tabScreensChoice";
import { Hairline } from "@/catalog/Hairline";
import { SettingsSwitch } from "@/components/SettingsSwitch";
import { exportAppLog, saveAppLog } from "@/log/appLog";
import { WaveAppLog } from "@/native/waveAppLog";
import { showToast } from "@/overlay/toast";
import { ChoiceRow } from "@/settings/ChoiceRow";
import {
  SettingsPageRow,
  SettingsPageScreen,
  SettingsSectionHeading,
  SettingsNote,
} from "@/settings/SettingsPage";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { setSendLogs, useSendLogs } from "@/settings/sendLogs";

const exportLogs = (): void => {
  exportAppLog().catch((error: unknown) => {
    console.warn("[wave] Couldn't export the logs", error);
    void showToast(currentLocalisation().strings.settings.developer.couldntExportLogs);
  });
};

const saveLogs = (): void => {
  saveAppLog().then(
    () => void showToast(currentLocalisation().strings.settings.savedToDownloadsWave),
    (error: unknown) => {
      console.warn("[wave] Couldn't save the logs", error);
      void showToast(currentLocalisation().strings.settings.couldntSaveTheLogs);
    },
  );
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

/** How hidden tabs are kept from the next start, for comparing them on this phone (#1566). */
function HiddenTabsSection() {
  const { strings } = useLocalisation();
  const text = strings.settings.developer;
  const choice = useTabScreensChoice();
  return (
    <View>
      <SettingsSectionHeading>{text.hiddenTabs}</SettingsSectionHeading>
      <View accessibilityRole="radiogroup" accessibilityLabel={text.hiddenTabs}>
        {TAB_SCREENS_CHOICES.map((each) => (
          <ChoiceRow
            key={each}
            label={text.tabScreens[each].label}
            line={text.tabScreens[each].line}
            chosen={each === choice}
            onPress={() => setTabScreensChoice(each)}
          />
        ))}
      </View>
      <SettingsNote>
        {tabScreensChoiceWaits(choice) ? text.appliesOnRestart : text.tabsNote}
      </SettingsNote>
    </View>
  );
}

/**
 * Settings › Developer: logs and whether they upload, how hidden tabs are kept and, in a debug build,
 * the log's triggers.
 */
export default function DeveloperSettingsScreen() {
  const { strings } = useLocalisation();
  const text = strings.settings.developer;
  const sendLogs = useSendLogs();
  useScreenContent(true);
  return (
    <SettingsPageScreen page="developer">
      <View>
        <SettingsSectionHeading>{strings.settings.developerLogsHead}</SettingsSectionHeading>
        <SettingsPageRow title={strings.settings.saveLogs} summary={null} onPress={saveLogs} />
        <SettingsPageRow title={text.exportLogs} summary={null} onPress={exportLogs} />
        <SettingsNote>{text.logsNote}</SettingsNote>
      </View>
      <View>
        <SettingsSwitch label={text.sendLogs} value={sendLogs} onValueChange={setSendLogs} />
        <Hairline />
        <SettingsNote>{text.sendLogsNote}</SettingsNote>
      </View>
      <HiddenTabsSection />
      {__DEV__ && WaveAppLog !== null && (
        <View>
          <SettingsSectionHeading>
            {strings.settings.developerDiagnosticsHead}
          </SettingsSectionHeading>
          <SettingsPageRow
            title={text.crash}
            summary={null}
            destructive
            onPress={() => WaveAppLog?.crash()}
          />
          <SettingsPageRow title={text.freezeJs} summary={null} onPress={stallJsThread} />
          <SettingsNote>{text.debugNote}</SettingsNote>
        </View>
      )}
    </SettingsPageScreen>
  );
}
