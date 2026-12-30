import { MOTION_MS, RADIUS, type OverlayRect, type PlaylistMarkCell } from "@wave/core";
import { use, useCallback, useEffect, useRef, useState, type ComponentRef, type Ref } from "react";
import { Pressable, View } from "react-native";
import Animated, { withTiming } from "react-native-reanimated";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { endFlight, startFlight } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { measureRectNow } from "@/motion/measureRect";
import { layoutDuration, motionDuration, timingConfig } from "@/motion/motionDuration";
import { OverlayId, whenOverlayCloses } from "@/overlay/overlay";

import { landingStep, type LandingWait } from "./landingStep";

const FLIGHT = "playlist-landing";
/** The cover as it comes up in the card, and as it goes into the mosaic. */
const COVER = CELL * 6;
const LANDED = CELL * 2.5;

/** What the tapped playlist's row says while the song goes in. */
interface Row {
  readonly detail: string;
  readonly trailing?: PlaylistMarkCell | undefined;
  readonly spokenDetail?: string | undefined;
}

export interface Landing extends Row {
  readonly playlistId: number;
  readonly cover: string;
  /** The song is in: the mosaic takes it and the count steps up. */
  readonly landed: boolean;
  /** Another tap ended it: its cover leaves with the card. */
  readonly over: boolean;
}

interface Tap {
  readonly playlistId: number;
  readonly cover: string;
  /** The row as it was tapped, kept while the playlists are read again under it. */
  readonly row: Row;
  /** The row's line once [added] songs are in. */
  readonly counted: (added: number) => string;
  /** How many songs went in; 0 when none did. */
  readonly added: Promise<number>;
}

/** The middle of the mosaic, at the size the cover goes into it. */
const middle = (rect: OverlayRect | undefined): OverlayRect | undefined => {
  if (rect === undefined) return undefined;
  const x = (rect.left + rect.right) / 2;
  const y = (rect.top + rect.bottom) / 2;
  return {
    left: x - LANDED / 2,
    top: y - LANDED / 2,
    right: x + LANDED / 2,
    bottom: y + LANDED / 2,
  };
};

/**
 * A song's cover dropping into the playlist tapped in Add to Playlist, after which the card closes
 * by itself. The song is added by the tap, whatever happens to the picture; `finish` ends it and
 * closes the card at once.
 */
export function usePlaylistLanding(close: () => void) {
  const [landing, setLanding] = useState<Landing | null>(null);
  const cover = useRef<ComponentRef<typeof View>>(null);
  const mosaic = useRef<ComponentRef<typeof View>>(null);
  const loaded = useRef<(uri: string | undefined) => void>(() => {});
  /** Stops what is still to come; null while nothing lands. */
  const stop = useRef<(() => void) | null>(null);

  const drop = useCallback(() => {
    if (stop.current === null) return;
    stop.current();
    stop.current = null;
    setLanding((now) => now && { ...now, over: true });
    endFlight(FLIGHT);
  }, []);
  const finish = useCallback(() => {
    drop();
    close();
  }, [drop, close]);

  const card = use(OverlayId);
  useEffect(() => {
    const unfollow = card === undefined ? undefined : whenOverlayCloses(card, drop);
    return () => {
      unfollow?.();
      drop();
    };
  }, [card, drop]);

  const start = useCallback(
    ({ playlistId, cover: art, row, counted, added }: Tap) => {
      let live = true;
      const timers: ReturnType<typeof setTimeout>[] = [];
      const after = (ms: number, run: () => void) =>
        void timers.push(setTimeout(() => live && run(), motionDuration(ms)));
      stop.current = () => {
        live = false;
        for (const timer of timers) clearTimeout(timer);
      };
      setLanding({ ...row, playlistId, cover: art, landed: false, over: false });

      let picture: string | undefined;
      let wait: LandingWait = { risen: false, ready: false, added: undefined, late: false };
      const land = (count: number) => {
        if (!live) return;
        setLanding(
          (now) =>
            now && { playlistId, cover: art, detail: counted(count), landed: true, over: false },
        );
        endFlight(FLIGHT);
        after(MOTION_MS.artworkSwap, finish);
      };
      const next = (change: Partial<LandingWait>) => {
        if (!live) return;
        const before = landingStep(wait);
        wait = { ...wait, ...change };
        const step = landingStep(wait);
        if (before !== "wait" || step === "wait") return;
        const count = wait.added;
        if (step === "close" || picture === undefined || count === undefined) finish();
        else
          startFlight(FLIGHT, {
            parts: {
              cover: {
                draw: { image: picture },
                from: { at: () => cover.current, radius: RADIUS.row },
                to: { at: () => middle(measureRectNow(mosaic.current)) },
              },
            },
            onEnd: () => land(count),
          });
      };
      loaded.current = (uri) => {
        picture = uri;
        next({ ready: uri !== undefined });
      };
      after(MOTION_MS.tap, () => next({ risen: true }));
      after(MOTION_MS.artworkSwap, () => next({ late: true }));
      void added.then((count) => next({ added: count }));
    },
    [finish],
  );
  const onReady = useCallback((uri: string | undefined) => loaded.current(uri), []);
  return { landing, start, finish, cover, mosaic, onReady };
}

const rise = () => {
  "worklet";
  const duration = layoutDuration(MOTION_MS.tap);
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.6 }] },
    animations: {
      opacity: withTiming(1, timingConfig(duration)),
      transform: [{ scale: withTiming(1, timingConfig(duration)) }],
    },
  };
};

/** The song's cover, up at the card's top right until it leaves for the playlist. */
export function LandingCover({
  landing,
  view,
  onReady,
}: {
  landing: Landing;
  view: Ref<ComponentRef<typeof View>>;
  onReady: (uri: string | undefined) => void;
}) {
  const away = useFlightAway(FLIGHT, "cover", "from");
  return (
    <View
      ref={view}
      collapsable={false}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        top: 0,
        right: 0,
        opacity: away || landing.landed || landing.over ? 0 : 1,
      }}
    >
      <Animated.View entering={rise}>
        <Artwork uri={landing.cover} size={COVER} radius={RADIUS.row} onReady={onReady} />
      </Animated.View>
    </View>
  );
}

/** Over the whole card while a cover lands: a tap anywhere closes it, and adds nothing twice. */
export function LandingShield({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessible={false}
      importantForAccessibility="no"
      onPress={onPress}
      style={{
        position: "absolute",
        top: -CELL * 2,
        right: -CELL * 2,
        bottom: -CELL * 2,
        left: -CELL * 2,
      }}
    />
  );
}
