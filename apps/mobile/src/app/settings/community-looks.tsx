import { useReducedMotion } from "@/motion/motionDuration";
import { useIsFocused } from "expo-router";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { enterContent, MotionSlot } from "@/motion/MotionSlot";
import { communityLookRow } from "@wave/core";
import { useEffect } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  loadMoreCommunityLooks,
  reloadCommunityLooks,
  useCommunityLooks,
} from "@/settings/communityLooks";
import { useCheckedLookId, usePreviewedLook } from "@/settings/looks";
import { CommunityLookCard } from "@/settings/LooksSettingsSection";
import { SettingsNote, SettingsPageScreen } from "@/settings/SettingsPage";

/**
 * Settings › Appearance › See All: every published Look, a page at a time, most applied first
 * (by how many different people applied it), then newest. A tap previews one across the app (the floating
 * preview bar, `LookPreviewHost`): Apply keeps it, Cancel restores what was there, and leaving
 * the page keeps it showing. Offline, it shows what it last loaded, or says
 * it can't load. A next page that can't load says so under the Looks shown, with Try Again.
 */
export default function CommunityLooksScreen() {
  useScreenContent(true);
  const { strings } = useLocalisation();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const gallery = useCommunityLooks();
  const previewed = usePreviewedLook();
  const checked = useCheckedLookId();
  // Opening the page asks for the first page again.
  useEffect(() => {
    void reloadCommunityLooks();
  }, []);
  const unreachable = gallery.status === "failed" || gallery.status === "offline";
  // The first page again, or the next one, is on its way: Load More waits for it.
  const loading = gallery.status === "loading" || gallery.nextPage === "loading";
  const note = unreachable
    ? strings.looks.galleryOffline
    : gallery.status === "loaded" && gallery.looks.length === 0
      ? strings.looks.galleryEmpty
      : null;
  return (
    <SettingsPageScreen title={strings.looks.communityLooks}>
      <View>
        <Text variant="footnote" tone="secondary">
          {strings.looks.mostApplied}
        </Text>
        <MotionSlot active={focused}>
          <View
            className="mt-2 flex-row flex-wrap"
            style={{ columnGap: CELL * 3, rowGap: CELL * 5 }}
          >
            <LayoutAnimationConfig skipEntering>
              {gallery.looks.map((look) => {
                const id = communityLookRow(look).id;
                return (
                  <Animated.View
                    key={look.id}
                    entering={focused && !reduced ? enterContent : undefined}
                  >
                    <CommunityLookCard
                      look={look}
                      previewed={previewed?.id === id}
                      checked={checked === id}
                      origin="community"
                    />
                  </Animated.View>
                );
              })}
            </LayoutAnimationConfig>
          </View>
        </MotionSlot>
        <MotionSlot active={focused} swapKey={note ?? "none"}>
          {note !== null ? (
            <>
              <SettingsNote accessibilityLiveRegion="polite">{note}</SettingsNote>
              {unreachable ? (
                <View className="mt-2 items-start">
                  <TextButton
                    label={strings.looks.retry}
                    onPress={() => void reloadCommunityLooks()}
                  />
                </View>
              ) : null}
            </>
          ) : null}
        </MotionSlot>
        <MotionSlot active={focused} swapKey={loading ? "loading" : gallery.nextPage}>
          {loading && (gallery.more || gallery.looks.length === 0) ? (
            <Text variant="footnote" tone="secondary" className="mt-3">
              {strings.looks.loading}
            </Text>
          ) : gallery.more ? (
            <>
              {gallery.nextPage === "failed" && (
                <SettingsNote accessibilityLiveRegion="polite">
                  {strings.looks.galleryOffline}
                </SettingsNote>
              )}
              <View
                className={gallery.nextPage === "failed" ? "mt-2 items-start" : "mt-4 items-start"}
              >
                <TextButton
                  label={
                    gallery.nextPage === "failed" ? strings.looks.retry : strings.looks.loadMore
                  }
                  onPress={() => void loadMoreCommunityLooks()}
                />
              </View>
            </>
          ) : null}
        </MotionSlot>
      </View>
    </SettingsPageScreen>
  );
}
