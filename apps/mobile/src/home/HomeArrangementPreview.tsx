import { useHomePlaylistCounts } from "@/home/homeSnapshot";
import {
  homeItems,
  sameOrder,
  fullRadius,
  RADIUS,
  type HomeArrangement,
  type HomeSectionId,
} from "@wave/core";
import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chrome, useMiniPlayerHeight } from "@/chrome/chrome";
import { useHomeContent } from "@/library/hooks";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useHomeHeights } from "./homeHeights";
import { homeItemEstimate, homeOpeningState, homeSectionsViewport } from "./homeOpening";

function AbovePlayer({
  arrangement,
  title,
}: {
  arrangement: HomeArrangement;
  title: (id: HomeSectionId) => string;
}) {
  const {
    strings: { home },
  } = useLocalisation();
  const { height, width, fontScale } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const player = useMiniPlayerHeight();
  const room = Math.max(
    1,
    homeSectionsViewport(height, top) - bottom - chrome.tabBar - 2 * chrome.gap - player,
  );
  const measured = useHomeHeights();
  const yt = useYtMusicEnabled();
  const playlists = useHomePlaylistCounts(arrangement.sections.includes("artist-mixes"));
  const content = useHomeContent();
  const local: Partial<Record<HomeSectionId, readonly unknown[] | undefined>> = {
    favorites: content.favorites,
    "most-played": content.mostPlayed?.length === 0 ? content.favorites : content.mostPlayed,
  };
  const rows = [];
  let remaining = room;
  for (const item of homeItems(arrangement, { ...homeOpeningState(content), mobile: true })) {
    if (typeof item === "string") continue;
    const id = item.section;
    if (local[id]?.length === 0) continue;
    // A newly enabled shelf may never have mounted. Use Home's staging estimate until it does.
    const estimate = homeItemEstimate(item, fontScale, width, yt, playlists);
    // A draft can move the same shortcuts under another heading without remounting Home.
    const moved =
      (id === "made-for-you" && Boolean(playlists.personal)) || (id === "artist-mixes" && !yt);
    const size = moved ? estimate : (measured[id] ?? estimate);
    if (!size) continue;
    rows.push({
      id,
      size: Math.min(size, remaining),
      label: size > remaining ? `${title(id)} (${home.partialSection})` : title(id),
    });
    remaining -= size;
    if (remaining <= 0) break;
  }
  const labels = rows.length ? rows.map((row) => row.label) : [home.noSections];
  const scale = Math.min(0.2, 112 / room);
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={[home.abovePlayer, ...labels].join(", ")}
      className="flex-row items-center gap-3"
    >
      <View style={{ width: width * scale }}>
        <View style={{ height: room * scale }}>
          {rows.map(({ id, size }, index) => (
            <View key={id} style={{ height: size * scale, paddingBottom: 2 }}>
              <View
                className="flex-1 bg-accent"
                style={{ borderRadius: RADIUS.row, opacity: index % 2 ? 0.35 : 0.75 }}
              />
            </View>
          ))}
        </View>
        <View
          className="bg-secondary"
          style={{ borderRadius: fullRadius(player * scale), height: player * scale }}
        />
      </View>
      <View className="flex-1">
        <Text variant="footnote" tone="secondary">
          {home.abovePlayer}
        </Text>
        <Text variant="footnote">{labels.join(" · ")}</Text>
      </View>
    </View>
  );
}

export function HomeArrangementPreview({
  arrangement,
  replace,
  preset,
  title,
}: {
  arrangement: HomeArrangement;
  replace: (next: HomeArrangement) => void;
  preset: HomeArrangement;
  title: (id: HomeSectionId) => string;
}) {
  const {
    strings: { home },
  } = useLocalisation();
  const [preview, setPreview] = useState<HomeArrangement | null>(null);
  const [previous, setPrevious] = useState<HomeArrangement | null>(null);
  const comparing = preview !== null && sameOrder(preview.sections, arrangement.sections);
  return (
    <View>
      <AbovePlayer arrangement={comparing ? preset : arrangement} title={title} />
      {comparing && <Text variant="footnote">{preset.sections.map(title).join(" · ")}</Text>}
      <View className="flex-row flex-wrap justify-between">
        {comparing ? (
          <>
            <TextButton label={home.cancelPreview} onPress={() => setPreview(null)} />
            <TextButton
              label={home.applyPreview}
              onPress={() => {
                setPrevious(arrangement);
                setPreview(null);
                replace(preset);
              }}
            />
          </>
        ) : previous && sameOrder(arrangement.sections, preset.sections) ? (
          <TextButton
            label={home.undoPreview}
            onPress={() => {
              replace(previous);
              setPrevious(null);
            }}
          />
        ) : (
          <TextButton label={home.previewShorter} onPress={() => setPreview(arrangement)} />
        )}
      </View>
    </View>
  );
}
