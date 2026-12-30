import { headerTitleScale } from "@wave/core";
import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
import { FlightEnd } from "@/motion/FlightLayer";
import { usePageScroll, usePageScrollStart } from "@/pageGradient/pageScroll";
import { usePageGradient } from "@/settings/pageGradient";

import { CompactTitle, CompactTitleGround } from "./CompactTitle";
import { BackButton } from "./BackButton";
import { Text } from "./Text";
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
  titleFlight,
  titleLongPress,
}: {
  title: string;
  titleFlight: string;
  titleLongPress: TitleLongPress | undefined;
}) {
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
  const words = (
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
  );
  return (
    // The title hugs its text, so a long press's highlight does too, up to the row's room.
    <View className="mr-1 flex-1 items-start">
      <View style={{ maxWidth: "100%" }}>
        <TitlePress titleLongPress={titleLongPress}>
          <View style={{ minHeight: BACK_ROW, justifyContent: "center" }}>
            {titleFlight === "" ? (
              words
            ) : (
              <FlightEnd flight={titleFlight} part="title" size={LARGE_TITLE_SIZE}>
                {words}
              </FlightEnd>
            )}
          </View>
        </TitlePress>
      </View>
    </View>
  );
}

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
  titleFlight = "",
  titleLongPress,
  actions,
  overlay = false,
  rowStyle,
}: {
  title?: string | undefined;
  /** The flight whose `title` part lands on the title (`motion/pageFlight.ts`). */
  titleFlight?: string | undefined;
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
        <HeaderTitle title={title} titleFlight={titleFlight} titleLongPress={titleLongPress} />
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
