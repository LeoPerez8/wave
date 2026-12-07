import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  SETTINGS_GROUPS,
  createDeveloperTitleTaps,
  visibleSettingsPages,
  type SettingsIcon,
  type SettingsPage,
} from "@wave/core";
import { useFocusEffect } from "expo-router";
import { memo, useCallback, useState } from "react";
import { router } from "@/lib/timingRouter";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { useRenderCount } from "@/perf/perf";
import { showToast } from "@/overlay/toast";
import {
  developerSettingsVisible,
  setDeveloperSettingsVisible,
  useDeveloperSettingsVisible,
} from "@/settings/developer";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { useSettingsSummaries } from "@/settings/settingsSummaries";
import { InstallNowButton } from "@/updates/InstallNowButton";
import { UpdateCheckRefreshControl } from "@/updates/UpdateCheckRefreshControl";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useListScroll } from "@/lib/useListScroll";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * One page's row, from primitives so a summary that changes redraws only its
 * own row (#1355). Version History's carries Install Now on its right edge
 * while an update is ready.
 */
const SettingsIndexRow = memo(function SettingsIndexRow({
  page,
  title,
  summary,
  icon,
  glyphColor,
  route,
}: {
  page: SettingsPage;
  title: string;
  summary: string | null;
  icon: SettingsIcon;
  glyphColor: string;
  route: `/settings/${string}`;
}) {
  return (
    <SettingsPageRow
      title={title}
      summary={summary}
      icon={icon}
      glyphColor={glyphColor}
      trailing={page === "versionHistory" || page === "about" ? <InstallNowButton /> : undefined}
      onPress={() => router.push(route)}
    />
  );
});

/**
 * A row for each page, in Core's order; a handful, so a plain list, mounted
 * across frames from the top so the first frame holds only the rows on screen.
 * The glyphs' tone is read here once, not by each row (#1591).
 */
function SettingsPageRows({
  summaries,
  developerVisible,
}: {
  summaries: Record<SettingsPage, string | null>;
  developerVisible: boolean;
}) {
  const { strings } = useLocalisation();
  const glyphColor = useThemeColor("secondary");
  // Prototype for #1709: the pages in Core's groups, each under its catalog line.
  const visible = visibleSettingsPages(developerVisible, strings);
  return (
    <StagedSections name="SettingsRows" estimate={grid.row}>
      {SETTINGS_GROUPS.map(({ group, pages }) => (
        <View key={group ?? "end"} style={{ paddingTop: CELL * 3 }}>
          {group === null ? null : <CatalogLine>{strings.settings.groups[group]}</CatalogLine>}
          <Hairline />
          {pages.flatMap((wanted) =>
            visible
              .filter(({ page }) => page === wanted)
              .map(({ page, title, route, icon }) => (
                <SettingsIndexRow
                  key={page}
                  page={page}
                  title={title}
                  summary={summaries[page]}
                  icon={icon}
                  glyphColor={glyphColor}
                  route={route}
                />
              )),
          )}
        </View>
      ))}
    </StagedSections>
  );
}

/**
 * Settings: a row for each of its pages (Core's `SETTINGS_PAGES`), with a line on some. A pull
 * checks for updates now and reads the version history again.
 */
export default function SettingsScreen() {
  const { strings } = useLocalisation();
  useScreenContent(true);
  useRenderCount("SettingsScreen");
  useRenderCost("SettingsScreen");
  const summaries = useSettingsSummaries();
  const developerVisible = useDeveloperSettingsVisible();
  const [titleTaps] = useState(createDeveloperTitleTaps);
  // Its scroll moves the page-top gradient.
  const { scrollRef } = useListScroll(0);
  useFocusEffect(useCallback(() => () => titleTaps.reset(), [titleTaps]));

  const onTitlePress = (): void => {
    const visible = titleTaps.tap(developerSettingsVisible(), performance.now());
    if (visible === null) return;
    setDeveloperSettingsVisible(visible);
    void showToast(visible ? strings.settings.developerIsOn : strings.settings.developerHidden);
  };

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.settings.settings} onTitlePress={onTitlePress} />
      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        refreshControl={<UpdateCheckRefreshControl />}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: 48 }}
      >
        <SettingsPageRows summaries={summaries} developerVisible={developerVisible} />
      </Animated.ScrollView>
    </View>
  );
}
