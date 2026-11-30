import { useScreenContent } from "@/lib/screenTiming";
import { router } from "@/lib/timingRouter";
import { Text, View } from "react-native";

import type { TabScreensChoice } from "@wave/core";

import { CatalogLine } from "@/catalog/CatalogLine";
import { EntryRow } from "@/catalog/EntryRow";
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
import { SettingsPageScreen } from "@/settings/SettingsPage";

const exportLogs = (): void => {
  exportAppLog().catch((error: unknown) => {
    console.warn("[wave] Couldn't export the logs", error);
    void showToast("Couldn't export the logs");
  });
};

const saveLogs = (): void => {
  saveAppLog().then(
    () => void showToast("Saved to Downloads/Wave"),
    (error: unknown) => {
      console.warn("[wave] Couldn't save the logs", error);
      void showToast("Couldn't save the logs");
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

/** What each way of keeping hidden tabs is called here, and what it does (#1566). */
const TAB_SCREENS_ROWS: Record<TabScreensChoice, { label: string; line: string }> = {
  default: { label: "Default", line: "As this phone's measured effects pick" },
  freeze: { label: "Freeze", line: "Detached, display none, frozen" },
  thaw: { label: "Thaw", line: "Detached, display none, not frozen" },
  "keep-layout": { label: "Keep layout", line: "Detached, laid out, not frozen" },
  attach: { label: "Attach", line: "In the window, display none" },
  overlay: { label: "Overlay", line: "In the window, laid out, opacity 0" },
  "home-overlay": { label: "Home overlay", line: "Home as Overlay, other tabs as Default" },
  "ui-switch": { label: "UI switch", line: "Overlay; the tab bar switches Home and 2 tabs" },
};

const HIDDEN_TABS = "Hidden tabs";

/** How hidden tabs are kept from the next start, for comparing them on this phone (#1566). */
function HiddenTabsSection() {
  const choice = useTabScreensChoice();
  return (
    <View>
      <CatalogLine className="mb-2">{HIDDEN_TABS}</CatalogLine>
      <Hairline />
      <View accessibilityRole="radiogroup" accessibilityLabel={HIDDEN_TABS}>
        {TAB_SCREENS_CHOICES.map((each) => (
          <ChoiceRow
            key={each}
            label={TAB_SCREENS_ROWS[each].label}
            line={TAB_SCREENS_ROWS[each].line}
            chosen={each === choice}
            onPress={() => setTabScreensChoice(each)}
          />
        ))}
      </View>
      <Text className="mt-2 font-sans text-footnote text-secondary">
        {tabScreensChoiceWaits(choice)
          ? "Applies when Wave starts again."
          : "How Wave keeps the tabs you left, to compare them on this phone. Applies from the next start."}
      </Text>
    </View>
  );
}

/**
 * Settings › Developer: logs, the Design preview, how hidden tabs are kept and, in a debug build,
 * the log's triggers.
 */
export default function DeveloperSettingsScreen() {
  useScreenContent(true);
  return (
    <SettingsPageScreen page="developer">
      <View>
        <Hairline />
        <EntryRow label="Save Logs" onPress={saveLogs} />
        <EntryRow label="Export Logs" onPress={exportLogs} />
        <Text className="mt-2 font-sans text-footnote text-secondary">
          Save what Wave noted on this phone to Downloads/Wave, or share it as a text file. It holds
          no passwords or sign-ins.
        </Text>
      </View>
      <View>
        <Hairline />
        <EntryRow label="Design preview" onPress={() => router.push("/design-preview")} />
        <Text className="mt-2 font-sans text-footnote text-secondary">
          The Library's components on synthetic data, until Wave can scan your music.
        </Text>
      </View>
      <HiddenTabsSection />
      {__DEV__ && WaveAppLog !== null && (
        <View>
          <Hairline />
          <EntryRow label="Crash Wave (Kotlin)" destructive onPress={() => WaveAppLog?.crash()} />
          <EntryRow label="Freeze the JS thread for 5 s" onPress={stallJsThread} />
          <Text className="mt-2 font-sans text-footnote text-secondary">
            Debug builds only. The next export shows the crash, flagged at the next launch, or the
            freeze.
          </Text>
        </View>
      )}
    </SettingsPageScreen>
  );
}
