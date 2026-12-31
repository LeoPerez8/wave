import { displayNames } from "@wave/core";
import { use, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { View } from "react-native";

import { makeExternalStore } from "@wave/client/externalStore";
import { currentLocalisation } from "@/localisation/localisation";
import { endFlight, endLook, flights, returnFlight, startFlight } from "@/motion/flight";
import { FlightEnd } from "@/motion/FlightLayer";
import { useThemeColor } from "@/theme/useThemeColor";

import { heldAway, heldFor, type HeldPartName, type HeldSong } from "./heldSong";
import {
  OverlayId,
  OverlayPlace,
  overlayOriginKey,
  whenOverlayCloses,
  whenOverlayOpens,
} from "./overlay";

const PARTS = ["cover", "title", "line"] as const satisfies readonly HeldPartName[];
/** How far the parts arc up between the row and the menu. */
const LIFT = 26;
/** They leave as the sheet's top edge comes up. */
const WINDOW = [0.03, 1] as const;

/** The song on its way, or in its menu's head: its head parts wait unseen until then. */
const sent = makeExternalStore<HeldSong | null>(null);

/** Leaves the row for the menu [id], once: the first of the head's parts to see it open. */
const send = (song: HeldSong, id: number, secondary: string): void => {
  if (sent.get() === song) return;
  const { language } = currentLocalisation();
  const { flight: key, cover, title, line, from } = song;
  const way = { lift: LIFT, window: WINDOW };
  song.follow(key);
  startFlight(key, {
    underChrome: true,
    parts: {
      ...(cover === undefined
        ? {}
        : { cover: { draw: { image: cover }, from: from.cover, ...way } }),
      title: { draw: { text: title, weight: 500 }, from: from.title, ...way },
      line: {
        draw: { text: displayNames(line, language), colour: secondary },
        from: from.line,
        ...way,
      },
    },
  });
  const follow = (): void => {
    const flight = flights.get().get(key);
    const away = new Map(heldAway.get());
    if (flight === undefined) away.delete(key);
    else away.set(key, PARTS.filter((part) => endLook(flight, part, "from") === "away").join(" "));
    heldAway.set(away);
    if (flight !== undefined) return;
    stopFollowing();
    song.follow(null);
  };
  const stopFollowing = flights.subscribe(follow);
  sent.set(song);
  whenOverlayCloses(id, (dismissed) => {
    // An entry of the menu may lead anywhere: only a menu put away gives the song back.
    if (!dismissed) endFlight(key);
    else returnFlight(key);
    follow();
  });
  follow();
};

/**
 * A part of a menu's head, round what the head draws there. For the song whose row was held it
 * comes from that row and goes back to it; in any other menu it is [children] alone.
 */
export function HeldPart({
  part,
  text,
  radius,
  size,
  children,
}: {
  part: HeldPartName;
  /** The words it shows, for a title or a line. */
  text?: string | undefined;
  radius?: number | undefined;
  size?: number | undefined;
  children: ReactNode;
}) {
  const id = use(OverlayId);
  // Settled as the head mounts: the row may be held for another menu while this one leaves.
  const [song] = useState(() =>
    heldFor({ id, key: id === undefined ? undefined : overlayOriginKey(id) }, part, text),
  );
  if (song === null || id === undefined) return children;
  return (
    <Coming song={song} id={id} part={part} radius={radius} size={size}>
      {children}
    </Coming>
  );
}

function Coming({
  song,
  id,
  part,
  radius,
  size,
  children,
}: {
  song: HeldSong;
  id: number;
  part: HeldPartName;
  radius: number | undefined;
  size: number | undefined;
  children: ReactNode;
}) {
  const place = use(OverlayPlace);
  const secondary = useThemeColor("secondary");
  // From the first frame of the sheet's rise until the copy covers it, its place is empty.
  const waits = useSyncExternalStore(
    flights.subscribe,
    () => flights.get().get(song.flight)?.stage === "waiting",
  );
  const left = useSyncExternalStore(sent.subscribe, () => sent.get() === song);
  useEffect(() => whenOverlayOpens(id, () => send(song, id, secondary)), [song, id, secondary]);
  return (
    <View style={{ opacity: left && !waits ? 1 : 0 }}>
      <FlightEnd flight={song.flight} part={part} radius={radius} size={size} place={place}>
        {children}
      </FlightEnd>
    </View>
  );
}
