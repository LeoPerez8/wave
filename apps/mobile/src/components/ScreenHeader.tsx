import { useLocalisation } from "@/localisation/localisation";
import IconArrowLeft from "@tabler/icons-react-native/IconArrowLeft";
import { router } from "@/lib/timingRouter";
import { headerTitleScale } from "@wave/core";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
import { usePageScroll, usePageScrollStart } from "@/pageGradient/pageScroll";
import { usePageGradient } from "@/settings/pageGradient";

import { CompactTitle, CompactTitleGround } from "./CompactTitle";
import { IconButton } from "./IconButton";
import { Text } from "./Text";
import { TitleMenuButton, TitlePress, type TitleLongPress } from "./TitleLongPress";
import { TITLE_CONTROL_OUTDENT } from "./titleMenu";

/** The room over Back's row under the status bar, in dp. */
const HEADER_TOP = 4;

/** Back's row: one icon button's touch target. */
const BACK_ROW = 48;

/**
 * The height of a header laid over its page (`overlay`), so what the
 * page pins under it (the artist page's tabs) sits right below.
 */
export function useOverlayHeaderHeight(): number {
  return useSafeAreaInsets().top + HEADER_TOP + BACK_ROW;
}

/** Where the title ends up as the list scrolls: the compact title's Body over Large Title. */
const SMALLEST_TITLE = 16 / 26;

/**
 * The title in Back's row, in Large Title, shrinking to the compact title's size as the page's
 * main list scrolls (Core's `headerTitleScale`, on the UI thread). Too wide for the row, it
 * first shrinks to fit, then ends in an ellipsis.
 */
function HeaderTitle({
  title,
  titleLongPress,
}: {
  title: string;
  titleLongPress: TitleLongPress | undefined;
}) {
  const scroll = usePageScroll();
  const start = usePageScrollStart();
  const shrink = useAnimatedStyle(() => {
    const scale =
      scroll === null || start === null
        ? 1
        : headerTitleScale({ scroll: scroll.get(), start: start.get(), smallest: SMALLEST_TITLE });
    return {
      fontSize: 26 * scale,
      lineHeight: 6 + 26 * scale,
      fontWeight: scale <= SMALLEST_TITLE ? "500" : "300",
    };
  });
  return (
    // The title hugs its text, so a long press's highlight does too, up to the row's room.
    <View className="mr-1 flex-1 items-start">
      <View style={{ maxWidth: "100%" }}>
        <TitlePress titleLongPress={titleLongPress}>
          <View style={{ minHeight: BACK_ROW, justifyContent: "center" }}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              animated
              style={shrink}
              minimumFontScale={SMALLEST_TITLE}
              variant="largeTitle"
            >
              {title}
            </Text>
          </View>
        </TitlePress>
      </View>
    </View>
  );
}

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
}) {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const gradient = usePageGradient();
  const clear = overlay || gradient !== "off";
  return (
    <View
      className={clear ? undefined : "bg-background"}
      style={[
        { paddingTop: insets.top + HEADER_TOP },
        overlay ? { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 } : null,
      ]}
    >
      {overlay && <CompactTitleGround />}
      <View
        className="flex-row items-center"
        // Back's glyph and the last control's sit on the page's margins.
        style={{ paddingLeft: grid.margin - 12, paddingRight: grid.margin - TITLE_CONTROL_OUTDENT }}
      >
        <View className={overlay ? "rounded-full bg-background/70" : undefined}>
          <IconButton
            icon={IconArrowLeft}
            size={BACK_ROW}
            label={strings.settings.back}
            onPress={() => router.back()}
          />
        </View>
        {title === undefined ? (
          <View className="flex-1 flex-row items-center">
            <CompactTitle />
          </View>
        ) : (
          <HeaderTitle title={title} titleLongPress={titleLongPress} />
        )}
        {title !== undefined && <TitleMenuButton titleLongPress={titleLongPress} />}
        {actions}
      </View>
    </View>
  );
}
