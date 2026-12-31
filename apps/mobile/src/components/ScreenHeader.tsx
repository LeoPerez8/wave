import { headerTitleScale } from "@wave/core";
import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
import { FlightEnd, useFlightAway, useFlightProgress } from "@/motion/FlightLayer";
import { usePageFlight } from "@/motion/pageFlight";
import { TitleEnd } from "@/motion/rowPage";
import { sceneStep } from "@/motion/sceneStep";
import { usePageScroll, usePageScrollStart } from "@/pageGradient/pageScroll";
import { usePageGradient } from "@/settings/pageGradient";

import { CompactTitle, CompactTitleGround } from "./CompactTitle";
import { BackButton } from "./BackButton";
import { PlainText, Text } from "./Text";
import { COMPACT_TITLE_SCALE, headerTitleStyle, LARGE_TITLE_SIZE } from "./textVariants";
import { TitleMenuButton, TitlePress, type TitleLongPress } from "./TitleLongPress";
import { TITLE_CONTROL, TITLE_CONTROL_OUTDENT, TITLE_LEADING_OUTDENT } from "./titleMenu";

/** The room over Back's row under the status bar, in dp. */
const HEADER_TOP = 4;

/** Back's row: one icon button's touch target. */
const BACK_ROW = TITLE_CONTROL;

/**
 * The height of a header laid over its page (`overlay`), so what the
 * page pins under it (the artist page's tabs) sits right below.
 */
export function useOverlayHeaderHeight(): number {
  return useSafeAreaInsets().top + HEADER_TOP + BACK_ROW;
}

/**
 * The title in Back's row, in Large Title, shrinking to the compact title's size as the page's
 * main list scrolls (Core's `headerTitleScale`, on the UI thread). Too wide for the row, it
 * first shrinks to fit, then ends in an ellipsis.
 */
function HeaderTitle({
  title,
  titleLongPress,
  carried,
}: {
  title: string;
  titleLongPress: TitleLongPress | undefined;
  carried: string | undefined;
}) {
  const flight = usePageFlight();
  const scroll = usePageScroll();
  const start = usePageScrollStart();
  const shrink = useAnimatedStyle(() => {
    const scale =
      scroll === null || start === null
        ? 1
        : headerTitleScale({
            scroll: scroll.get(),
            start: start.get(),
            smallest: COMPACT_TITLE_SCALE,
          });
    return headerTitleStyle(scale);
  });
  if (flight && carried !== undefined && title.includes(carried))
    return (
      <View className="mr-1 flex-1 items-start">
        <CompletedTitle title={title} flight={flight} carried={carried} shrink={shrink} />
      </View>
    );
  const words = (
    <TitlePress titleLongPress={titleLongPress}>
      <View style={{ minHeight: BACK_ROW, justifyContent: "center" }}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          animated
          style={shrink}
          minimumFontScale={COMPACT_TITLE_SCALE}
          variant="largeTitle"
        >
          {title}
        </Text>
      </View>
    </TitlePress>
  );
  return (
    // The title hugs its text, so a long press's highlight does too, up to the row's room.
    <View className="mr-1 flex-1 items-start">
      <TitleEnd title={title} size={LARGE_TITLE_SIZE} oneLine style={HUGS}>
        {words}
      </TitleEnd>
    </View>
  );
}

/**
 * Letters that keep their room and don't show. Android takes a colour of zero, which `transparent`
 * is, for none at all, and gives a text inside another its parent's ink (#3358).
 */
const UNSEEN = { color: "#00000001" } as const;

/** A title whose [carried] letters come by the flight and complete it, as the others fade in. */
function CompletedTitle({
  title,
  flight,
  carried,
  shrink,
}: {
  title: string;
  flight: string;
  carried: string;
  shrink: ComponentProps<typeof Text>["style"];
}) {
  const away = useFlightAway(flight, "name", "to");
  const progress = useFlightProgress(flight, 1);
  const others = useAnimatedStyle(() => ({ opacity: sceneStep(progress.get(), 0.4, 0.62) }));
  const at = title.lastIndexOf(carried);
  const text = { variant: "largeTitle", numberOfLines: 1, animated: true } as const;
  return (
    <View style={{ minHeight: BACK_ROW, justifyContent: "center" }}>
      <Animated.View style={others}>
        <Text {...text} accessibilityRole="header" style={shrink}>
          {title.slice(0, at)}
          <PlainText verbatim style={away ? UNSEEN : undefined}>
            {carried}
          </PlainText>
          {title.slice(at + carried.length)}
        </Text>
      </Animated.View>
      <View
        className="absolute flex-row"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Text {...text} style={[shrink, { opacity: 0 }]}>
          {title.slice(0, at)}
        </Text>
        <FlightEnd flight={flight} part="name" size={LARGE_TITLE_SIZE} oneLine>
          <Text {...text} style={[shrink, { opacity: 0 }]}>
            {carried}
          </Text>
        </FlightEnd>
      </View>
    </View>
  );
}

const HUGS = { maxWidth: "100%" } as const;

// Back's glyph and the last control's sit on the page's margins.
const ROW = {
  flexDirection: "row",
  alignItems: "center",
  paddingLeft: grid.margin - TITLE_LEADING_OUTDENT,
  paddingRight: grid.margin - TITLE_CONTROL_OUTDENT,
} as const;

/**
 * The header of a pushed screen: one row with Back, the title and the screen's [actions] at its
 * end (docs/spec.md "Title in Back's row"). Screens that set their title in their content (an
 * album under its cover) omit it; inside a `CompactTitleFrame`, that title appears beside Back
 * once scrolled past. Given [titleLongPress], a long press on the title opens the screen's
 * options next to it, and a ⋯ after it opens them too, as on a large title.
 * With the page-top gradient on it has no ground of its own, so the tint shows behind it.
 */
export function ScreenHeader({
  title,
  titleLongPress,
  actions,
  overlay = false,
  rowStyle,
  titleCarried,
}: {
  title?: string | undefined;
  titleLongPress?: TitleLongPress | undefined;
  /** The screen's controls at the end of the row (a list's sort button). */
  actions?: ReactNode;
  /**
   * Laid over the page's top (the artist page's hero photo): no ground until the compact title
   * shows, and Back on a disc of the ground so it reads over the photo.
   */
  overlay?: boolean;
  /** An animated style for the row of an [overlay] header. */
  rowStyle?: ComponentProps<typeof Animated.View>["style"];
  /** The only letters of the title the page's flight brings; the others fade in round them. */
  titleCarried?: string | undefined;
}) {
  const insets = useSafeAreaInsets();
  const gradient = usePageGradient();
  const clear = overlay || gradient !== "off";
  const row = (
    <>
      <View className={overlay ? "rounded-full bg-background/70" : undefined}>
        <BackButton />
      </View>
      {title === undefined ? (
        <View className="flex-1 flex-row items-center">
          <CompactTitle />
        </View>
      ) : (
        <HeaderTitle title={title} titleLongPress={titleLongPress} carried={titleCarried} />
      )}
      {title !== undefined && <TitleMenuButton titleLongPress={titleLongPress} />}
      {actions}
    </>
  );
  return (
    <View
      className={clear ? undefined : "bg-background"}
      style={[
        { paddingTop: insets.top + HEADER_TOP },
        overlay ? { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 } : null,
      ]}
    >
      {overlay && <CompactTitleGround />}
      {overlay ? (
        <Animated.View style={[ROW, rowStyle]}>{row}</Animated.View>
      ) : (
        <View style={ROW}>{row}</View>
      )}
    </View>
  );
}
