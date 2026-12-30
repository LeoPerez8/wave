import type { ArtistPageAbout } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/Text";

import { TitleHead } from "@/catalog/TitleHead";
import { CELL } from "@/catalog/grid";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { MotionSlot } from "@/motion/MotionSlot";

/** How many lines of the description show until Show more is tapped. */
const FOLDED_LINES = 4;

/**
 * An artist page's About (docs/spec.md, "YT Music artist page"): its heading
 * over the artist's description, flat on the page (#1691), folded to its first lines until
 * Show more is tapped (Show less folds it again; a text that fits has no
 * button), and under it the subscriber and view counts the page came with,
 * each left out when there's none. Which artists get one is Core's
 * (`artistPageItems`, `ytArtistAbout`).
 */
export function ArtistAbout({
  about,
  heading = true,
}: {
  about: ArtistPageAbout;
  /** Its own heading; the About tab, which names it already, leaves it out. */
  heading?: boolean;
}) {
  // Another description (a lookup replacing the kept one) starts folded, its lines uncounted.
  return <AboutCard key={about.description} about={about} heading={heading} />;
}

function AboutCard({ about, heading }: { about: ArtistPageAbout; heading: boolean }) {
  const { strings } = useLocalisation();
  const [expanded, setExpanded] = useState(false);
  // How many lines the whole text takes, counted by an unseen copy laid out at
  // the same width, which counts again when the width or the font scale changes.
  const [lines, setLines] = useState<number | null>(null);
  const folds = lines !== null && lines > FOLDED_LINES;
  const counts = [
    about.subscribers === null ? null : strings.library.subscribersValue(about.subscribers),
    about.views === null ? null : strings.library.viewsValue(about.views),
  ].filter((count) => count !== null);
  return (
    <View>
      {heading ? (
        <TitleHead label={strings.library.about} />
      ) : (
        <View style={{ height: CELL * 3 }} />
      )}
      <View style={{ marginBottom: CELL * 2 }}>
        <View>
          <MotionSlot>
            <Text variant="body" numberOfLines={expanded ? undefined : FOLDED_LINES}>
              {about.description}
            </Text>
          </MotionSlot>
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ position: "absolute", top: 0, left: 0, right: 0, opacity: 0 }}
          >
            <Text variant="body" onTextLayout={(event) => setLines(event.nativeEvent.lines.length)}>
              {about.description}
            </Text>
          </View>
        </View>
        {folds && (
          <TextButton
            label={expanded ? strings.library.showLess : strings.library.showMore}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((was) => !was)}
            style={{ alignSelf: "flex-start" }}
          />
        )}
        {counts.map((count) => (
          <Text
            variant="footnote"
            tone="secondary"
            key={count}
            style={{ marginTop: folds ? 0 : CELL }}
          >
            {count}
          </Text>
        ))}
      </View>
    </View>
  );
}
