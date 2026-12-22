import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { settingsGroups, type SettingsIcon, type SettingsPage } from "@wave/core";
import { memo, useState } from "react";
import { SearchField } from "@/search/SearchField";
import { router } from "@/lib/timingRouter";
import { View } from "react-native";
import Animated from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Hairline } from "@/catalog/Hairline";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { useRenderCount } from "@/perf/perf";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { useSettingsSummaries } from "@/settings/settingsSummaries";
import { InstallNowButton } from "@/updates/InstallNowButton";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useListScroll } from "@/lib/useListScroll";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * One page's row, from primitives so a summary that changes redraws only its
 * own row (#1355). About Wave's carries Install Now on its right edge while an
 * update is ready.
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
      trailing={page === "about" ? <InstallNowButton /> : undefined}
      onPress={() => router.push(route)}
    />
  );
});

/** Prototype: some settings, with the page each is on. */
const FOUND: readonly (readonly [string, string, SettingsIcon])[] = [
  ["Crossfade", "Reprodução", "play"],
  ["Crossfade inteligente", "Reprodução", "play"],
  ["Baixar só no Wi-Fi", "Downloads", "download"],
];

/** Room above the first group, under the large title (24dp), and above each later one (40dp). */
const FIRST_GROUP_GAP = CELL * 3;
const GROUP_GAP = CELL * 5;

/**
 * Core's groups, each under its catalog line, then About Wave on its own; a
 * handful of rows, so plain views, mounted across frames from the top so the
 * first frame holds only the groups on screen. The glyphs' tone is read here
 * once, not by each row (#1591).
 */
function SettingsPageRows({ summaries }: { summaries: Record<SettingsPage, string | null> }) {
  const { strings } = useLocalisation();
  const glyphColor = useThemeColor("secondary");
  return (
    <StagedSections name="SettingsRows" estimate={grid.row * 3}>
      {settingsGroups(strings).map(({ heading, pages }, index) => (
        <View
          key={heading ?? "about"}
          style={{ paddingTop: index === 0 ? FIRST_GROUP_GAP : GROUP_GAP }}
        >
          {heading === null ? null : (
            <View style={{ paddingBottom: CELL }}>
              <CatalogLine header>{heading}</CatalogLine>
            </View>
          )}
          <Hairline />
          {pages.map(({ page, title, route, icon }) => (
            <SettingsIndexRow
              key={page}
              page={page}
              title={title}
              summary={summaries[page]}
              icon={icon}
              glyphColor={glyphColor}
              route={route}
            />
          ))}
        </View>
      ))}
    </StagedSections>
  );
}

/**
 * Settings: its pages in Core's groups (`settingsGroups`), with a line on some, and About Wave
 * last. Version History's pull checks for updates (#1799); this page has none.
 */
export default function SettingsScreen() {
  const { strings } = useLocalisation();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  useScreenContent(true);
  useRenderCount("SettingsScreen");
  useRenderCost("SettingsScreen");
  const [query, setQuery] = useState("");
  const glyphColor = useThemeColor("secondary");
  const summaries = useSettingsSummaries();
  // Its scroll moves the page-top gradient.
  const { scrollRef } = useListScroll(0);

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.settings.settings} />
      <Animated.ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: 48 + previewBarRoom,
        }}
      >
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Buscar nos Ajustes"
          accessibilityLabel="Buscar nos Ajustes"
        />
        {query === "" ? (
          <SettingsPageRows summaries={summaries} />
        ) : (
          <View style={{ paddingTop: CELL * 2 }}>
            {FOUND.filter(([name]) => name.toLowerCase().includes(query.toLowerCase())).map(
              ([name, page, icon]) => (
                <SettingsPageRow
                  key={name}
                  title={name}
                  summary={page}
                  icon={icon}
                  glyphColor={glyphColor}
                  onPress={() => {}}
                />
              ),
            )}
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}
