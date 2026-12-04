import { useScreenContent } from "@/lib/screenTiming";
import { View } from "react-native";
import { Text } from "@/components/Text";

import { CatalogLine } from "@/catalog/CatalogLine";
import {
  setTabScreensChoice,
  TAB_SCREENS_CHOICES,
  tabScreensChoiceWaits,
  useTabScreensChoice,
} from "@/chrome/tabScreensChoice";
import { Hairline } from "@/catalog/Hairline";
import { exportAppLog, saveAppLog } from "@/log/appLog";
import { WaveAppLog } from "@/native/waveAppLog";
import { showToast } from "@/overlay/toast";
import { ChoiceRow } from "@/settings/ChoiceRow";
import { SettingsPageRow, SettingsPageScreen } from "@/settings/SettingsPage";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";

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
      <CatalogLine className="mb-2">{text.hiddenTabs}</CatalogLine>
      <Hairline />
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
      <Text variant="footnote" tone="secondary" className="mt-2">
        {tabScreensChoiceWaits(choice) ? text.appliesOnRestart : text.tabsNote}
      </Text>
    </View>
  );
}

/**
 * Settings › Developer: logs, how hidden tabs are kept and, in a debug build,
 * the log's triggers.
 */
export default function DeveloperSettingsScreen() {
  const { strings } = useLocalisation();
  const text = strings.settings.developer;
  useScreenContent(true);
  return (
    <SettingsPageScreen page="developer">
      <View>
        <Hairline />
        <SettingsPageRow title={strings.settings.saveLogs} summary={null} onPress={saveLogs} />
        <SettingsPageRow title={text.exportLogs} summary={null} onPress={exportLogs} />
        <Text variant="footnote" tone="secondary" className="mt-2">
          {text.logsNote}
        </Text>
      </View>
      <HiddenTabsSection />
      {__DEV__ && WaveAppLog !== null && (
        <View>
          <Hairline />
          <SettingsPageRow title={text.crash} summary={null} onPress={() => WaveAppLog?.crash()} />
          <SettingsPageRow title={text.freezeJs} summary={null} onPress={stallJsThread} />
          <Text variant="footnote" tone="secondary" className="mt-2">
            {text.debugNote}
          </Text>
        </View>
      )}
    </SettingsPageScreen>
  );
}
