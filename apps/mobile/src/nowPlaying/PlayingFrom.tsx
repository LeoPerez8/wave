import { memo } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { useParty } from "@/party/party";
import { useRenderCount } from "@/perf/perf";

import { usePlayingFrom, usePlayingFromLink } from "./playingFromPage";
import { useNowPlayingShown } from "./sheet";

/** The room between the header's buttons. */
const ROOM = { marginHorizontal: CELL } as const;
/** The two lines' touch target reaches the header's height. */
const SLOP = { top: CELL, bottom: CELL } as const;

/**
 * What the playing song plays from, centred between the header's buttons (Core's `playingFrom`):
 * "Playing from" over the name of the playlist, artist or mix, whose page a tap opens, or over
 * "Magic Queue"; "Added by you" alone. Nothing while a party's pill has the place, or until the
 * name is known. Every line is in the header buttons' [ink]: over the artwork's own colours no
 * tone reads for sure, so size and weight alone rank them.
 */
export const PlayingFrom = memo(function PlayingFrom({ ink }: { ink: string }) {
  useRenderCount("PlayingFrom");
  const { strings } = useLocalisation();
  const from = usePlayingFrom(useNowPlayingShown());
  const page = from?.kind === "page" ? from.page : null;
  const link = usePlayingFromLink(page);
  const party = useParty();
  if (from === null || party !== null) return null;
  const text = strings.playbackText;
  if (from.kind === "addedByYou")
    return (
      <View className="min-w-0 flex-1 items-center" style={ROOM}>
        <Text variant="footnote" tone="none" numberOfLines={1} style={{ color: ink }}>
          {text.addedByYou}
        </Text>
      </View>
    );
  const name = page === null ? strings.itemActions.labels.magicQueue : link?.name;
  if (name === undefined) return null;
  // An untagged song's artist is said in the app's language; every other name as it is.
  const verbatim = page?.kind !== "artist";
  const spoken = text.playingFromName(name);
  const lines = (
    <>
      <Text variant="footnote" tone="none" numberOfLines={1} style={{ color: ink }}>
        {text.playingFrom}
      </Text>
      <Text
        verbatim={verbatim}
        variant="subheadline"
        weight={500}
        tone="none"
        numberOfLines={1}
        style={{ color: ink }}
      >
        {name}
      </Text>
    </>
  );
  return (
    <View className="min-w-0 flex-1 items-center" style={ROOM}>
      {link === null ? (
        <View accessible accessibilityLabel={spoken} className="max-w-full items-center">
          {lines}
        </View>
      ) : (
        <Press
          verbatim
          accessibilityRole="link"
          accessibilityLabel={spoken}
          onPress={link.open}
          haptic="selection"
          depth={0.015}
          hitSlop={SLOP}
          className="max-w-full items-center"
        >
          {lines}
        </Press>
      )}
    </View>
  );
});
