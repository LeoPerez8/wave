import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  settingFindText,
  settingsGroups,
  settingsIndex,
  type SettingEntry,
  type SettingsIcon,
  type SettingsPage,
} from "@wave/core";
import { useFocusEffect } from "expo-router";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { router } from "@/lib/timingRouter";
import { Keyboard, View, type ScrollViewInstance } from "react-native";
import Animated from "react-native-reanimated";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Hairline } from "@/catalog/Hairline";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { ensurePlaylistHealth } from "@/library/playlistHealth";
import { useRenderCount } from "@/perf/perf";
import { SettingsPageRow } from "@/settings/SettingsPage";
import { FindFrame, FindHead, NoMatch, useFindInList } from "@/library/FindInPlaylist";
import { MotionRow, MotionRows } from "@/motion/MotionRow";
import { PartingRow, PartingRows } from "@/motion/PartingRows";
import { pushPage } from "@/motion/pushPage";
import { useSettingNeeds } from "@/settings/settingNeeds";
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
      // About Wave opens Version History, which has its own title.
      opens={page === "about" ? undefined : route}
      onPress={() => pushPage(route)}
    />
  );
});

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
    <PartingRows>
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
            {pages.map(({ page, title, route, icon }, place) => (
              // Its place among all the rows: no group has a hundred.
              <PartingRow key={page} index={index * 100 + place}>
                <SettingsIndexRow
                  page={page}
                  title={title}
                  summary={summaries[page]}
                  icon={icon}
                  glyphColor={glyphColor}
                  route={route}
                />
              </PartingRow>
            ))}
          </View>
        ))}
      </StagedSections>
    </PartingRows>
  );
}

/** The settings a search found: each with the page it is on, which a tap opens. */
function FoundSettings({ settings }: { settings: readonly SettingEntry[] }) {
  const glyphColor = useThemeColor("secondary");
  return (
    <View style={{ paddingTop: CELL }}>
      {settings.map(({ key, title, pageTitle, icon, route }) => (
        <MotionRow key={key}>
          <SettingsPageRow
            title={title}
            summary={pageTitle}
            icon={icon}
            glyphColor={glyphColor}
            onPress={() => {
              Keyboard.dismiss();
              router.push(route);
            }}
          />
        </MotionRow>
      ))}
    </View>
  );
}

/**
 * Settings: its pages in Core's groups (`settingsGroups`), with a line on some, and About Wave
 * last. The Find field over them searches every setting whose page shows it (Core's
 * `settingsIndex`), placed as the
 * Library's lists place theirs. Version History's pull checks for updates (#1799); this page has
 * none.
 */
export default function SettingsScreen() {
  const { strings } = useLocalisation();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  useScreenContent(true);
  useRenderCount("SettingsScreen");
  useRenderCost("SettingsScreen");
  // Library Health's Playlists counts are then in memory two pages on: on a free turn, once this
  // page has drawn, and on focus because startup builds it before anyone opens it.
  useFocusEffect(useCallback(() => ensurePlaylistHealth(), []));
  const { summaries, signedIn } = useSettingsSummaries();
  const has = useSettingNeeds(signedIn);
  const settings = useMemo(() => settingsIndex(strings, has), [strings, has]);
  // The scroll handles Find keeps the page's place with, once the page has them.
  const scrolling = useRef<{ offset: () => number; view: () => ScrollViewInstance | null } | null>(
    null,
  );
  const find = useFindInList(
    settings,
    settingFindText,
    () => scrolling.current?.offset() ?? 0,
    (y) => scrolling.current?.view()?.scrollTo({ y, animated: false }),
  );
  // Its scroll moves the page-top gradient.
  const { scrollRef, scroll } = useListScroll(find.initialOffset);
  useLayoutEffect(() => {
    scrolling.current = {
      offset: () => scroll.get(),
      view: () => scrollRef.current as ScrollViewInstance | null,
    };
  }, [scroll, scrollRef]);
  // One object for the page's life: Android scrolls to a changed one.
  const [contentOffset] = useState(() => ({ x: 0, y: find.initialOffset }));

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.settings.settings} />
      <FindFrame find={find} of="settings">
        <Animated.ScrollView
          ref={scrollRef}
          className="flex-1"
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentOffset={contentOffset}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: 48 + previewBarRoom,
            minHeight: find.minHeight,
          }}
        >
          <MotionRows>
            <FindHead
              find={find}
              of="settings"
              // "No settings match" is drawn below, as a row that fades.
              allRead={false}
              header={
                <MotionRow>
                  <SettingsPageRows summaries={summaries} />
                </MotionRow>
              }
            />
            {find.found !== null && <FoundSettings settings={find.shown} />}
            {find.found?.length === 0 && (
              <MotionRow>
                <NoMatch of="settings" />
              </MotionRow>
            )}
          </MotionRows>
        </Animated.ScrollView>
      </FindFrame>
    </View>
  );
}
