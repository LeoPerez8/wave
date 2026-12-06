import { communityLookRow, LOOK_GALLERY_SORTS, type LookGallerySort } from "@wave/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import {
  loadMoreCommunityLooks,
  reloadCommunityLooks,
  useCommunityLooks,
} from "@/settings/communityLooks";
import { cancelLookPreview, useCheckedLookId, usePreviewedLook } from "@/settings/looks";
import { CommunityLookCard, PreviewBar } from "@/settings/LooksSettingsSection";
import { SettingsNote, SettingsPageScreen } from "@/settings/SettingsPage";

/**
 * Settings › Appearance › See All: every published Look, a page at a time, Popular (most
 * different people applied it) or New. A tap previews one across the app; Apply keeps it,
 * Cancel (or leaving) restores what was there. Offline, it shows what it last loaded, or says
 * it can't load.
 */
export default function CommunityLooksScreen() {
  useScreenContent(true);
  const { strings } = useLocalisation();
  const [sort, setSort] = useState<LookGallerySort>("popular");
  const gallery = useCommunityLooks(sort);
  const previewed = usePreviewedLook();
  const checked = useCheckedLookId();
  // Leaving the page with a Look previewed cancels it.
  useEffect(() => cancelLookPreview, []);
  // Opening the page, or choosing a sort, asks for that sort's first page again.
  useEffect(() => {
    void reloadCommunityLooks(sort);
  }, [sort]);
  const unreachable = gallery.status === "failed" || gallery.status === "offline";
  const note = unreachable
    ? strings.looks.galleryOffline
    : gallery.status === "loaded" && gallery.looks.length === 0
      ? strings.looks.galleryEmpty
      : null;
  return (
    <SettingsPageScreen title={strings.looks.communityLooks}>
      <View>
        {/* The control lays out at its drawn track's height; its targets reach a cell past it. */}
        <View style={{ paddingVertical: CELL }}>
          <SegmentedControl
            fill
            label={strings.looks.gallerySort}
            selected={sort}
            onSelect={setSort}
            segments={LOOK_GALLERY_SORTS.map((id) => ({
              id,
              label: id === "popular" ? strings.looks.popular : strings.looks.newest,
            }))}
          />
        </View>
        {previewed !== null ? <PreviewBar look={previewed} /> : null}
        <View className="mt-2 flex-row flex-wrap" style={{ columnGap: CELL * 3, rowGap: CELL * 5 }}>
          {gallery.looks.map((look) => {
            const id = communityLookRow(look).id;
            return (
              <CommunityLookCard
                key={look.id}
                look={look}
                previewed={previewed?.id === id}
                checked={checked === id}
              />
            );
          })}
        </View>
        {note !== null ? (
          <SettingsNote accessibilityLiveRegion="polite">{note}</SettingsNote>
        ) : null}
        {unreachable ? (
          <View className="mt-2 items-start">
            <TextButton
              label={strings.looks.retry}
              onPress={() => void reloadCommunityLooks(sort)}
            />
          </View>
        ) : null}
        {gallery.more ? (
          <View className="mt-4 items-start">
            <TextButton
              label={strings.looks.loadMore}
              onPress={() => void loadMoreCommunityLooks(sort)}
            />
          </View>
        ) : null}
        {gallery.status === "loading" && gallery.looks.length === 0 ? (
          <Text variant="footnote" tone="secondary" className="mt-3">
            {strings.looks.loading}
          </Text>
        ) : null}
      </View>
    </SettingsPageScreen>
  );
}
