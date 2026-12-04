import { useLocalisation } from "@/localisation/localisation";
import { useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { WaveSignInButton } from "@/sync/WaveSignInButton";

import type { GeniusAboutCard } from "./useGenius";

/** How many lines of the description show until the card is tapped. */
const FOLDED_LINES = 3;

/**
 * The About card at the top of the lyrics (docs/spec.md, "Genius About"):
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
        look="card"
        heading={strings.playbackText.aboutGenius}
        message={strings.playbackText.signInToSeeWhatGeniusSaysAboutThisSong}
      />
    );
  const description = about.shown;
  return (
    <TextButton
      label={strings.playbackText.aboutThisSongFromGeniusValue(description)}
      tone="primary"
      accessibilityState={{ expanded }}
      accessibilityHint={
        expanded ? strings.playbackText.showsLessOfIt : strings.playbackText.showsAllOfIt
      }
      onPress={() => setExpanded((was) => !was)}
      className="rounded-2xl bg-surface"
      style={{ padding: CELL * 2, marginBottom: CELL * 2 }}
    >
      <View>
        <Text variant="footnote" weight={500} tone="secondary">
          {strings.playbackText.aboutGenius}
        </Text>
        <Text
          variant="body"
          numberOfLines={expanded ? undefined : FOLDED_LINES}
          style={{ marginTop: CELL / 2 }}
        >
          {description}
        </Text>
        <Text variant="footnote" weight={500} tone="accent" style={{ marginTop: CELL }}>
          {expanded ? strings.playbackText.showLess : strings.playbackText.more}
        </Text>
      </View>
    </TextButton>
  );
}
