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
        <View className="mt-2 flex-row flex-wrap" style={{ columnGap: CELL * 3, rowGap: CELL * 5 }}>
          {gallery.looks.map((look) => {
            const id = communityLookRow(look).id;
            return (
              <CommunityLookCard
                key={look.id}
                look={look}
                previewed={previewed?.id === id}
                checked={checked === id}
                origin="community"
              />
            );
          })}
        </View>
        {note !== null ? (
          <SettingsNote accessibilityLiveRegion="polite">{note}</SettingsNote>
        ) : null}
        {unreachable ? (
          <View className="mt-2 items-start">
            <TextButton label={strings.looks.retry} onPress={() => void reloadCommunityLooks()} />
          </View>
        ) : null}
        {gallery.more && gallery.nextPage === "failed" ? (
          <>
            <SettingsNote accessibilityLiveRegion="polite">
              {strings.looks.galleryOffline}
            </SettingsNote>
            <View className="mt-2 items-start">
              <TextButton
                label={strings.looks.retry}
                onPress={() => void loadMoreCommunityLooks()}
              />
            </View>
          </>
        ) : null}
        {gallery.more && gallery.nextPage !== "failed" && !loading ? (
          <View className="mt-4 items-start">
            <TextButton
              label={strings.looks.loadMore}
              onPress={() => void loadMoreCommunityLooks()}
            />
          </View>
        ) : null}
        {loading && (gallery.more || gallery.looks.length === 0) ? (
          <Text variant="footnote" tone="secondary" className="mt-3">
            {strings.looks.loading}
          </Text>
        ) : null}
      </View>
    </SettingsPageScreen>
  );
}
