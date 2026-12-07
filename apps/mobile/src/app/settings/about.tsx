import { ABOUT_PAGES, visibleSettingsPages } from "@wave/core";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { useScreenContent } from "@/lib/screenTiming";
import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";
import { useDeveloperSettingsVisible } from "@/settings/developer";
import { SettingsPageRow, SettingsPageScreen } from "@/settings/SettingsPage";
import { useSettingsSummaries } from "@/settings/settingsSummaries";
import { useThemeColor } from "@/theme/useThemeColor";
import { InstallNowButton } from "@/updates/InstallNowButton";

/**
 * Prototype for #1709: Settings › About Wave, the last row of Settings. It lists Version History,
 * with Install Now while an update is ready, and Developer once this phone has turned it on.
 */
export default function AboutSettingsScreen() {
  useScreenContent(true);
  const { strings } = useLocalisation();
  const summaries = useSettingsSummaries();
  const glyphColor = useThemeColor("secondary");
  const visible = visibleSettingsPages(useDeveloperSettingsVisible(), strings);
  return (
    <SettingsPageScreen page="about">
      <View>
        <Hairline />
        {ABOUT_PAGES.flatMap((wanted) =>
          visible
            .filter(({ page }) => page === wanted)
            .map(({ page, title, route, icon }) => (
              <SettingsPageRow
                key={page}
                title={title}
                summary={summaries[page]}
                icon={icon}
                glyphColor={glyphColor}
                trailing={page === "versionHistory" ? <InstallNowButton /> : undefined}
                onPress={() => router.push(route as Parameters<typeof router.push>[0])}
              />
            )),
        )}
      </View>
    </SettingsPageScreen>
  );
}
