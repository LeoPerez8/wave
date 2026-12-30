import { MOTION_MS } from "@wave/core";
import { memo, type ReactNode } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { Press } from "@/motion/Press";
import { useParty } from "@/party/party";
import { useRenderCount } from "@/perf/perf";

import { usePlayingFrom, usePlayingFromLink } from "./playingFromPage";
import { useNowPlayingShown } from "./sheet";

/** The room between the header's buttons. */
const ROOM = { flex: 1, minWidth: 0, alignItems: "center", marginHorizontal: CELL } as const;
/** With nothing to say it takes no part in the header's row. */
const AWAY = { position: "absolute" } as const;
/** The two lines' touch target reaches the header's height. */
const SLOP = { top: CELL, bottom: CELL } as const;

/**
 * What the playing song plays from, centred between the header's buttons (Core's `playingFrom`):
 * "Playing from" over the name of the playlist, artist or mix, whose page a tap opens, or over
 * "Magic Queue"; "Added by you" alone. Nothing while a party's pill has the place, or until the
 * name is known. Every line is in the header buttons' [ink]: over the artwork's own colours no
 * tone reads for sure, so size and weight alone rank them.
 */
export const PlayingFrom = memo(function PlayingFrom({
  ink,
  showing = true,
}: {
  ink: string;
  /** Whether the player is the screen on show: over Lyrics and the Queue it's away. */
  showing?: boolean;
}) {
  useRenderCount("PlayingFrom");
  const { strings } = useLocalisation();
  const shown = useNowPlayingShown();
  const from = usePlayingFrom(shown);
  const page = from?.kind === "page" ? from.page : null;
  const link = usePlayingFromLink(page);
  const party = useParty();
  const text = strings.playbackText;
  const says = (what: string | null, content: ReactNode) => (
    <Crossfade
      active={shown}
      swapKey={what === null ? "nothing" : `${what} ${ink}`}
      duration={MOTION_MS.tabSwitch}
      style={what === null ? AWAY : ROOM}
    >
      {content}
    </Crossfade>
  );
  if (!showing || from === null || party !== null) return says(null, null);
  if (from.kind === "addedByYou")
    return says(
      text.addedByYou,
      <Text variant="footnote" tone="none" numberOfLines={1} style={{ color: ink }}>
        {text.addedByYou}
      </Text>,
    );
  const name = page === null ? strings.itemActions.labels.magicQueue : link?.name;
  if (name === undefined) return says(null, null);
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
  return says(
    spoken,
    link === null ? (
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
    ),
  );
});
