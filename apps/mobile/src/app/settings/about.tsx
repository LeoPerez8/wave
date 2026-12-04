import { aboutWavePages, createDeveloperTitleTaps } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { useScreenContent } from "@/lib/screenTiming";
import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import {
  developerSettingsVisible,
  setDeveloperSettingsVisible,
  useDeveloperSettingsVisible,
} from "@/settings/developer";
import { SettingsPageRow, SettingsPageScreen } from "@/settings/SettingsPage";
import { useThemeColor } from "@/theme/useThemeColor";
import { InstallNowButton } from "@/updates/InstallNowButton";
import { useVersionHistorySummary } from "@/updates/versionHistory";

/**
 * Settings › About Wave, the last row of Settings: Version History, with Install Now while an
 * update is ready, and Developer once this phone has turned it on. Five quick taps on its title
 * turn Developer on or off.
 */
export default function AboutWaveScreen() {
  useScreenContent(true);
  const { strings } = useLocalisation();
  const glyphColor = useThemeColor("secondary");
  const versionLine = useVersionHistorySummary();
  const developerVisible = useDeveloperSettingsVisible();
  const [titleTaps] = useState(createDeveloperTitleTaps);
  useFocusEffect(useCallback(() => () => titleTaps.reset(), [titleTaps]));

  const onTitlePress = (): void => {
    const visible = titleTaps.tap(developerSettingsVisible(), performance.now());
    if (visible === null) return;
    setDeveloperSettingsVisible(visible);
    void showToast(visible ? strings.settings.developerIsOn : strings.settings.developerHidden);
  };

  return (
    <SettingsPageScreen page="about" onTitlePress={onTitlePress}>
      <View>
        <Hairline />
        {aboutWavePages(developerVisible, strings).map(({ page, title, route, icon }) => (
          <SettingsPageRow
            key={page}
            title={title}
            summary={page === "versionHistory" ? versionLine : null}
            icon={icon}
            glyphColor={glyphColor}
            trailing={page === "versionHistory" ? <InstallNowButton /> : undefined}
            onPress={() => router.push(route)}
          />
        ))}
      </View>
    </SettingsPageScreen>
  );
}
