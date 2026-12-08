import { useLocalisation } from "@/localisation/localisation";
import { useState } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { WaveSignInButton } from "@/sync/WaveSignInButton";

import type { GeniusAboutCard } from "./useGenius";

/** How many lines of the description show until the card is tapped. */
const FOLDED_LINES = 3;

/**
 * The About section at the top of the lyrics (docs/spec.md, "Genius About"), flat under
 * its catalog line (a heading, 8dp over the text) and closed by a hairline (#1691):
 * the first lines of Genius's description of the song, and all of it after
 * a tap (another tap folds it again). Nothing without a description, and the
 * invitation to sign in for `"signIn"`. Keyed by its original, a translation
 * arriving replaces the text and keeps the card as it is.
 */
export function GeniusAbout({ about }: { about: GeniusAboutCard | null }) {
  const { strings } = useLocalisation();
  const [expanded, setExpanded] = useState(false);
  if (about === null) return null;
  if (about === "signIn")
    return (
      <WaveSignInButton
        look="section"
        heading={strings.playbackText.aboutGenius}
        message={strings.playbackText.signInToSeeWhatGeniusSaysAboutThisSong}
      />
    );
  const description = about.shown;
  return (
    <View style={{ marginBottom: CELL * 2, paddingTop: CELL }}>
      {/* The head stands outside the button, so TalkBack reaches it as a heading; the button names Genius again for a swipe that lands on it alone. */}
      <CatalogLine header>{strings.playbackText.aboutGenius}</CatalogLine>
      <TextButton
        label={description}
        accessibilityLabel={strings.playbackText.geniusDescriptionLabel(description)}
        tone="primary"
        accessibilityState={{ expanded }}
        accessibilityHint={
          expanded ? strings.playbackText.showsLessOfIt : strings.playbackText.showsAllOfIt
        }
        onPress={() => setExpanded((was) => !was)}
        style={{ paddingTop: CELL, paddingBottom: CELL * 2 }}
      >
        <View>
          <Text variant="body" numberOfLines={expanded ? undefined : FOLDED_LINES}>
            {description}
          </Text>
          <Text variant="body" weight={500} tone="accent" style={{ marginTop: CELL }}>
            {expanded ? strings.playbackText.showLess : strings.playbackText.more}
          </Text>
        </View>
      </TextButton>
      <Hairline />
    </View>
  );
}
