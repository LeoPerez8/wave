import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  discoverLevelLabel,
  discoverLevelStep,
  sliderStep,
  type OverlayRect,
  type SliderRange,
} from "@wave/core";
import { ScrollView, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { SettingsSlider } from "@/components/SettingsSlider";
import { MoodPills } from "@/dj/MoodPills";
import { openOverlay } from "@/overlay/overlay";

import {
  discoverSlidersNow,
  setDiscoverLevel,
  setDiscoverSliders,
  toggleMagicQueueMoodSetting,
  useDiscoverLevel,
  useDiscoverSliders,
  useMagicQueueMoods,
} from "./discoverMixLevel";

/** Every slider of the card: five steps, from its left end to its right one. */
const STEPS: SliderRange = { min: 1, max: 5, step: 1 };

/**
 * Discover's level card: three sliders for the Magic Queue, Artist mixes
 * and Genre mixes alike, applied as they move. New music (each step's name
 * and share, "Balanced · 60% new"), Genre faithfulness (the penalty for known
 * unrelated genres) and Popularity (from hits to deep cuts). Under them,
 * DJ's Mood pills for the Magic Queue alone (#2088).
 * Live: it reads the values as they change, so a screen reader's adjust
 * and a drag both show at once.
 */
function DiscoverCard() {
  const { strings } = useLocalisation();
  const level = useDiscoverLevel();
  const sliders = useDiscoverSliders();
  const moods = useMagicQueueMoods();
  return (
    <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
      <Text
        accessibilityRole="header"
        variant="body"
        weight={500}
        style={{ paddingBottom: CELL * 1.5 }}
      >
        {strings.home.adjustRecommendations}
      </Text>
      <Hairline />
      <View className="pb-1">
        <SettingsSlider
          compact
          label={strings.discover.newMusic}
          value={level}
          range={{ min: 0, max: 5, step: 1 }}
          format={(value) => discoverLevelLabel(discoverLevelStep(value), strings)}
          onChange={(value) => setDiscoverLevel(discoverLevelStep(value))}
        />
        <SettingsSlider
          compact
          label={strings.dj.artistVariety}
          value={sliders.faithfulness}
          range={STEPS}
          format={(value) =>
            strings.dj.varietySteps[
              (["low", "close", "medium", "wide", "high"] as const)[sliderStep(value) - 1]!
            ]
          }
          onChange={(value) =>
            setDiscoverSliders({ ...discoverSlidersNow(), faithfulness: sliderStep(value) })
          }
        />
        <Text variant="footnote" tone="secondary" className="px-3 pb-2">
          {strings.dj.varietyNotes}
        </Text>
        <SettingsSlider
          compact
          label={strings.discover.popularity}
          value={sliders.popularity}
          range={STEPS}
          format={(value) => strings.discover.popularitySteps[sliderStep(value)]}
          onChange={(value) =>
            setDiscoverSliders({ ...discoverSlidersNow(), popularity: sliderStep(value) })
          }
        />
      </View>
      <View className="pb-2">
        <MoodPills moods={moods} onToggle={toggleMagicQueueMoodSetting} paddingTop={CELL * 2} />
        <Text variant="footnote" tone="secondary" style={{ paddingTop: CELL }}>
          {strings.discover.moodNote}
        </Text>
      </View>
    </ScrollView>
  );
}

/**
 * Opens Discover's card at [anchor], from a tap on Home's title (Adjust recommendations,
 * #1696). Its sliders apply as they move: both mix rows' saved mixes re-blend
 * (New music) or re-rank from the catalog (Artist variety, Popularity) at
 * once, offline; the Magic Queue's next queue starts at the share and ranks
 * from the next batch. Home's title opens it only with YT Music on.
 */
export const openDiscoverSettings = (anchor: OverlayRect | undefined): void => {
  openOverlay({
    label: currentLocalisation().strings.home.adjustRecommendations,
    anchor,
    render: () => <DiscoverCard />,
  });
};
