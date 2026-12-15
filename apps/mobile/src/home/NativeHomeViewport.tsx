import { useLayoutEffect, useMemo, useRef } from "react";
import { requireNativeView } from "expo";
import { processColor, type NativeSyntheticEvent, type ViewProps } from "react-native";
import type { NativeMenuPlan } from "@wave/core";

import { useLocalisation } from "@/localisation/localisation";
import { perfMark } from "@/perf/perf";
import { useLongPressDelayMs } from "@/settings/longPressDelay";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  homeMenuCommand,
  homeMenuPlans,
  homeViewportBody,
  type HomeCardMenu,
  type HomeViewportEvent,
  type HomeViewportSection,
} from "./homeViewport";

interface MenuTiming {
  readonly gesture: number;
  readonly phase?: "open" | "focus" | "dismiss";
  readonly atMs?: number;
  readonly inputMs?: number;
  readonly readyMs?: number;
  readonly drawMs?: number;
}

interface NativeProps extends ViewProps {
  snapshot: string;
  onWindow: (event: NativeSyntheticEvent<{ first: number }>) => void;
  onAction: (event: NativeSyntheticEvent<HomeViewportEvent>) => void;
  onTiming: (event: NativeSyntheticEvent<MenuTiming>) => void;
}
const NativeHomeViewport = requireNativeView<NativeProps>("WaveNative", "HomeViewportView");

const number = (color: ReturnType<typeof processColor>): number =>
  typeof color === "number" ? color : 0;

/**
 * Every shelf's revisions come from one counter: a shelf only needs each snapshot it is given to
 * be newer than the last, and an unchanged body keeps its memoized revision.
 */
let revisions = 0;

/**
 * The plans Home's shelves published last, by card: an unchanged menu keeps its plan and
 * revision across renders and remounts, so a menu open on a remounted shelf isn't superseded.
 */
const published = new Map<string, NativeMenuPlan>();
const PUBLISHED_PLANS = 1_024;
const keepPublished = (plans: ReadonlyMap<string, NativeMenuPlan>): void => {
  for (const [id, plan] of plans) {
    published.delete(id);
    published.set(id, plan);
  }
  for (const id of published.keys()) {
    if (published.size <= PUBLISHED_PLANS) break;
    published.delete(id);
  }
};

/**
 * One native Home shelf (#2253), at the height its section gives it: it never scrolls vertically
 * and never reports a height back. Each card's menu is planned from [menus] and published with
 * it, so a hold opens the Activity's native menu host (#2251) without asking JavaScript; a row
 * the host accepts runs here if the card's current plan drew it.
 */
export function HomeViewport({
  section,
  menus,
  onPress,
  onFirst,
  ...props
}: ViewProps & {
  section: HomeViewportSection;
  menus: ReadonlyMap<string, HomeCardMenu>;
  onPress: (cardId: string) => void;
  onFirst?: ((first: number) => void) | undefined;
}) {
  const { language } = useLocalisation();
  const longPressDelayMs = useLongPressDelayMs();
  const tokens = useThemeColor([
    "background",
    "fill",
    "foreground",
    "secondary",
    "accent",
    "surface",
    "destructive",
    "separator",
    "scrim",
  ] as const);
  const [background, fill, foreground, secondary, accent, surface, danger, hairline, scrim] =
    tokens.map((color) => number(processColor(color)));
  // Planned once per change of the cards or their menus: an unchanged render publishes nothing.
  const plans = useMemo(() => {
    const next = homeMenuPlans(published, section.cards, menus, language);
    keepPublished(next);
    return next;
  }, [section, menus, language]);
  const signature = useMemo(() => {
    const body = homeViewportBody({
      longPressDelayMs,
      colors: {
        background: background!,
        fill: fill!,
        foreground: foreground!,
        secondary: secondary!,
        accent: accent!,
      },
      menuTheme: {
        surface: surface!,
        ink: foreground!,
        danger: danger!,
        hairline: hairline!,
        scrim: scrim!,
      },
      section: {
        ...section,
        cards: section.cards.map((card) => {
          const menu = plans.get(card.id);
          return menu ? { ...card, menu } : card;
        }),
      },
    });
    return body === null ? null : JSON.stringify(body);
  }, [
    section,
    plans,
    longPressDelayMs,
    background,
    fill,
    foreground,
    secondary,
    accent,
    surface,
    danger,
    hairline,
    scrim,
  ]);
  // One revision per changed body; the shelf refuses any snapshot older than the one it has.
  const snapshot = useMemo(
    () => (signature === null ? null : { revision: ++revisions, signature }),
    [signature],
  );
  const lastRequest = useRef(0);
  const lastGesture = useRef(0);
  const current = useRef({ plans, menus, onPress, revision: snapshot?.revision ?? 0 });
  useLayoutEffect(() => {
    current.current = { plans, menus, onPress, revision: snapshot?.revision ?? 0 };
  }, [plans, menus, onPress, snapshot]);
  if (snapshot === null) return null;
  return (
    <NativeHomeViewport
      {...props}
      snapshot={`{"revision":${snapshot.revision},${snapshot.signature.slice(1)}`}
      onWindow={({ nativeEvent }) => onFirst?.(nativeEvent.first)}
      onTiming={({ nativeEvent: e }) => {
        if (e.phase) {
          perfMark("menu." + e.phase, JSON.stringify({ gesture: e.gesture, atMs: e.atMs }));
          return;
        }
        perfMark(
          "interaction",
          JSON.stringify({
            id: e.gesture,
            kind: "longPressMenu",
            origin: "hold",
            outcome: e.drawMs === undefined ? "failed" : "settled",
            inputMs: e.inputMs,
            contentMs: e.readyMs,
            drawMs: e.drawMs,
          }),
        );
      }}
      onAction={({ nativeEvent: event }) => {
        if (event.requestId <= lastRequest.current) return;
        const shown = current.current;
        if (event.action === "menu") {
          // A native menu row: the card's current plan decides, whatever the shelf's revision.
          const command = homeMenuCommand(shown.plans, lastGesture.current, event);
          if (command === null) return;
          lastRequest.current = event.requestId;
          lastGesture.current = command.gesture;
          shown.menus.get(event.cardId)?.run(command.action);
          return;
        }
        if (event.action !== "press" || event.revision !== shown.revision) return;
        lastRequest.current = event.requestId;
        shown.onPress(event.cardId);
      }}
    />
  );
}
