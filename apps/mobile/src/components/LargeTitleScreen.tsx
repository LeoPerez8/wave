import {
  drawnTextScale,
  TITLE_MARK_TOKENS,
  titleMarkFontScale,
  titleMarkPlacement,
  type TitleLine,
  type TitleMarkLayout,
} from "@wave/core";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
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
import { TitleEnd } from "@/motion/rowPage";
import { useChromeInset } from "@/chrome/chrome";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { useRenderCount } from "@/perf/perf";
import { HiddenWhileSelecting } from "@/selection/HiddenWhileSelecting";
import { useThemeColor } from "@/theme/useThemeColor";

import { Text } from "./Text";
import { LARGE_TITLE_SIZE } from "./textVariants";
import { WaveMark, type WaveFlow } from "./WaveMark";
import { TitleMenuButton, TitlePress, type TitleLongPress } from "./TitleLongPress";
import {
  largeTitleLine,
  homeTitleSlop,
  TITLE_CONTROL,
  TITLE_CONTROL_OUTDENT,
  TITLE_LEADING_OUTDENT,
  titleLineControls,
} from "./titleMenu";

type Props = {
  /** The scroll view anchors the first visible section. Sections supply their own margins. */
  anchorSections?: boolean;
  title: string;
  /** Draws Wave's two waves before the title (Home's). */
  waves?: boolean | undefined;
  /** The waves' flow while one runs or is about to (`WaveMark`'s `flow`); absent, still. */
  wavesFlow?: WaveFlow | undefined;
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
function TitleWaves({
  placement,
  flow,
}: {
  placement: TitleMarkLayout;
  flow: WaveFlow | undefined;
}) {
  const [top, bottom] = useThemeColor([TITLE_MARK_TOKENS.top, TITLE_MARK_TOKENS.bottom]);
  const { width, height, gap, baseline } = placement;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ marginRight: gap, marginBottom: baseline }}
    >
      <WaveMark size={width} height={height} colour={top} bottom={bottom} flow={flow} />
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
function WavesTitle({
  title,
  room,
  flow,
}: {
  title: string;
  room: number;
  flow: WaveFlow | undefined;
}) {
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
      {placement === undefined ? null : <TitleWaves placement={placement} flow={flow} />}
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
 * A [leading] 48dp control (`BackButton`) goes before the title, its glyph on the
 * page margin, overhanging the line evenly instead of growing it: the same screen pushed from
 * elsewhere (a Library section opened from Library) keeps its tab's layout (#2384).
 */
export function LargeTitle({
  title,
  waves = false,
  wavesFlow,
  action,
  titleLongPress,
  leading,
}: {
  title: string;
  waves?: boolean | undefined;
  wavesFlow?: WaveFlow | undefined;
  action?: ReactNode;
  titleLongPress?: TitleLongPress | undefined;
  leading?: ReactNode;
}) {
  const window = useWindowDimensions();
  const controls = titleLineControls({ titleLongPress, action });
  // The line's height as drawn, so the controls stay level with a larger title.
  const lineHeight =
    LARGE_TITLE.lineHeight * drawnTextScale(useDrawnTextSizes(), LARGE_TITLE.fontSize);
  const line = largeTitleLine({ controls, lineHeight });
  const words = (
    <Text accessibilityRole="header" variant="largeTitle">
      {title}
    </Text>
  );
  return (
    <HiddenWhileSelecting>
      <View
        className="flex-row items-center justify-between pb-4"
        style={{ paddingHorizontal: grid.margin, paddingTop: waves ? 8 : line.paddingTop }}
      >
        <View className="flex-shrink flex-row items-center">
          {leading != null && (
            <View
              style={{
                marginLeft: -TITLE_LEADING_OUTDENT,
                marginVertical: -Math.max(0, TITLE_CONTROL - lineHeight) / 2,
              }}
            >
              {leading}
            </View>
          )}
          <TitlePress
            titleLongPress={titleLongPress}
            hitSlop={waves ? homeTitleSlop(grid.margin).title : undefined}
          >
            {waves ? (
              <WavesTitle
                title={title}
                room={window.width - 2 * grid.margin - controls * TITLE_CONTROL}
                flow={wavesFlow}
              />
            ) : leading == null ? (
              words
            ) : (
              <TitleEnd title={title} size={LARGE_TITLE_SIZE}>
                {words}
              </TitleEnd>
            )}
          </TitlePress>
        </View>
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
    </HiddenWhileSelecting>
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
  anchorSections = false,
  title,
  waves,
  wavesFlow,
  action,
  titleLongPress,
  children,
  refreshControl,
}: Props) {
  useRenderCount("LargeTitleScreen");
  // Home's 48 dp gear, centred on the 32 dp wordmark, keeps 8 dp clear of the status bar (#3221).
  const top = useSafeAreaInsets().top + (waves ? 8 : 16);
  const bottom = useChromeInset();
  const scroll = useRef<ScrollViewInstance>(null);
  useTabScrollToTop(scroll);
  return (
    <HeldScrollView
      ref={scroll}
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}
      contentInsetAdjustmentBehavior="never"
      refreshControl={refreshControl}
      maintainVisibleContentPosition={anchorSections ? { minIndexForVisible: 0 } : undefined}
    >
      <PageTopGradient inScroll />
      <LargeTitle
        title={title}
        waves={waves}
        wavesFlow={wavesFlow}
        action={action}
        titleLongPress={titleLongPress}
      />
      {anchorSections ? (
        children
      ) : (
        <View style={{ paddingHorizontal: grid.margin }}>{children}</View>
      )}
    </HeldScrollView>
  );
}
