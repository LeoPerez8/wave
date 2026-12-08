import {
  TITLE_MARK_TOKENS,
  titleMarkFontScale,
  titleMarkPlacement,
  type TitleLine,
  type TitleMarkLayout,
} from "@wave/core";
import { useScrollToTop } from "expo-router";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  type ScrollViewInstance,
  type TextLayoutEvent,
  View,
  type RefreshControlProps,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { useChromeInset } from "@/chrome/chrome";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useRenderCount } from "@/perf/perf";
import { useThemeColor } from "@/theme/useThemeColor";

import { Text } from "./Text";
import { WaveMark } from "./WaveMark";
import { TitleMenuButton, TitlePress, type TitleLongPress } from "./TitleLongPress";
import {
  largeTitleLine,
  TITLE_CONTROL,
  TITLE_CONTROL_OUTDENT,
  titleLineControls,
} from "./titleMenu";

type Props = {
  title: string;
  /** Draws Wave's two waves before the title (Home's). */
  waves?: boolean | undefined;
  /** A single trailing control on the title line, after the title's ⋯ when it has one. */
  action?: ReactNode;
  /** What a long press on the title, and the ⋯ it brings, open: the screen's options. */
  titleLongPress?: TitleLongPress | undefined;
  children?: ReactNode;
  /** Pull to refresh (a `RefreshControl`). */
  refreshControl?: ReactElement<RefreshControlProps>;
};

/**
 * The large title's type (`--text-large-title` in global.css), in dp at the standard font scale,
 * for placing the waves; the title itself is the `largeTitle` variant.
 */
const LARGE_TITLE = { fontSize: 26, lineHeight: 32 } as const;

/**
 * Wave's two waves before a large title's word, the top one in the primary and
 * the bottom one in the secondary: 60% as tall as the word's capitals, on its
 * baseline, where [placement] puts them beside the word as drawn.
 */
// Canvas prototype: one 1.5 s flow, eased in and out, 0.6 s after Home shows.
// `globalThis.__waveHintPhase` freezes a frame for screenshots.
function useHintPhase(): number {
  const param =
    typeof location === "undefined" ? null : new URLSearchParams(location.search).get("hintPhase");
  const frozen = param === null ? undefined : Number(param);
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (frozen !== undefined) return;
    let frame = 0;
    const start = Date.now() + 600;
    const step = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / 1500));
      const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      setPhase(t >= 1 ? 0 : eased);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [frozen]);
  return frozen ?? phase;
}

function TitleWaves({ placement }: { placement: TitleMarkLayout }) {
  const [top, bottom] = useThemeColor([TITLE_MARK_TOKENS.top, TITLE_MARK_TOKENS.bottom]);
  const phase = useHintPhase();
  const { width, height, gap, baseline } = placement;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ marginRight: gap, marginBottom: baseline }}
    >
      <WaveMark size={width} height={height} colour={top} bottom={bottom} phase={phase} />
    </View>
  );
}

/**
 * Home's title: Wave's two waves, then the word. The waves take their size
 * from the word's line as the phone drew it, since Android scales large text
 * by less than the font scale, and the pair stops growing with the font scale
 * where it fills the line ([room], in dp). Until the line is measured at a
 * font scale other than the standard one, the title stays unseen, so the word
 * never shows alone and then moves aside.
 */
function WavesTitle({ title, room }: { title: string; room: number }) {
  const { fontScale } = useWindowDimensions();
  const [line, setLine] = useState<TitleLine>();
  const placement = titleMarkPlacement({ line, fontScale, type: LARGE_TITLE });
  const onTextLayout = ({ nativeEvent }: TextLayoutEvent) => {
    const drawn = nativeEvent.lines[0];
    if (drawn === undefined) return;
    // The line's ascender is the way from its top down to its baseline.
    setLine((last) =>
      last?.capHeight === drawn.capHeight &&
      last.height === drawn.height &&
      last.baseline === drawn.ascender
        ? last
        : { capHeight: drawn.capHeight, height: drawn.height, baseline: drawn.ascender },
    );
  };
  return (
    <View className="flex-row items-end" style={{ opacity: placement === undefined ? 0 : 1 }}>
      {placement === undefined ? null : <TitleWaves placement={placement} />}
      <Text
        accessibilityRole="header"
        variant="largeTitle"
        maxFontSizeMultiplier={titleMarkFontScale({
          fontScale,
          fontSize: LARGE_TITLE.fontSize,
          room,
        })}
        onTextLayout={onTextLayout}
      >
        {title}
      </Text>
    </View>
  );
}

/**
 * A tab screen's quiet large title, with at most one trailing control on its
 * line. Given [titleLongPress], a long press on the title opens the screen's
 * options next to it, and a ⋯ before [action] opens them too. With [waves], Wave's two waves lead the title.
 */
export function LargeTitle({
  title,
  waves = false,
  action,
  titleLongPress,
}: {
  title: string;
  waves?: boolean | undefined;
  action?: ReactNode;
  titleLongPress?: TitleLongPress | undefined;
}) {
  const window = useWindowDimensions();
  const controls = titleLineControls({ titleLongPress, action });
  // The line's height follows the font scale, so the controls stay level with a larger title.
  const line = largeTitleLine({ controls, lineHeight: LARGE_TITLE.lineHeight * window.fontScale });
  return (
    <View
      className="flex-row items-center justify-between pb-4"
      style={{ paddingHorizontal: grid.margin, paddingTop: line.paddingTop }}
    >
      <TitlePress titleLongPress={titleLongPress}>
        {waves ? (
          <WavesTitle
            title={title}
            room={window.width - 2 * grid.margin - controls * TITLE_CONTROL}
          />
        ) : (
          <Text accessibilityRole="header" variant="largeTitle">
            {title}
          </Text>
        )}
      </TitlePress>
      {controls > 0 && (
        <View
          className="flex-row items-center"
          style={{ marginVertical: line.controlMargin, marginRight: -TITLE_CONTROL_OUTDENT }}
        >
          <TitleMenuButton titleLongPress={titleLongPress} />
          {action}
        </View>
      )}
    </View>
  );
}

/** Space above a large title: the status bar, then two cells. */
export const useLargeTitleTop = (): number => useSafeAreaInsets().top + 16;

/**
 * A screen with a quiet large title that scrolls with the content, under the
 * floating chrome, and the page-top gradient scrolling with them. Tapping its tab
 * while it is current scrolls back to the top.
 */
export function LargeTitleScreen({
  title,
  waves,
  action,
  titleLongPress,
  children,
  refreshControl,
}: Props) {
  useRenderCount("LargeTitleScreen");
  const top = useLargeTitleTop();
  const bottom = useChromeInset();
  const scroll = useRef<ScrollViewInstance>(null);
  useScrollToTop(scroll);
  return (
    <HeldScrollView
      ref={scroll}
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}
      contentInsetAdjustmentBehavior="never"
      refreshControl={refreshControl}
    >
      <PageTopGradient inScroll />
      <LargeTitle title={title} waves={waves} action={action} titleLongPress={titleLongPress} />
      <View style={{ paddingHorizontal: grid.margin }}>{children}</View>
    </HeldScrollView>
  );
}
