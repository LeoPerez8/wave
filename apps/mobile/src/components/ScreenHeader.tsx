import { useLocalisation } from "@/localisation/localisation";
import IconArrowLeft from "@tabler/icons-react-native/IconArrowLeft";
import { router } from "@/lib/timingRouter";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { grid } from "@/catalog/grid";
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
 * The height of a header laid over its page (`overlay`, with no title under Back), so what the
 * page pins under it (the artist page's tabs) sits right below.
 */
export function useOverlayHeaderHeight(): number {
  return useSafeAreaInsets().top + HEADER_TOP + BACK_ROW;
}

/**
 * The header of a pushed screen: back, then the title in the same quiet voice.
 * Screens that set their title in their content (an album under its cover) omit it.
 * Given [titleLongPress], a long press on the title opens the screen's options
 * next to it, and a ⋯ at the end of its line opens them too, as on a large title.
 * Inside a `CompactTitleFrame`, the page's title appears beside Back once scrolled past.
 * With the page-top gradient on it has no ground of its own, so the tint shows behind it.
 */
export function ScreenHeader({
  title,
  titleLongPress,
  overlay = false,
}: {
  title?: string;
  titleLongPress?: TitleLongPress | undefined;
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
      <View className="flex-row items-center" style={{ paddingHorizontal: grid.margin - 12 }}>
        <View className={overlay ? "rounded-full bg-background/70" : undefined}>
          <IconButton
            icon={IconArrowLeft}
            size={BACK_ROW}
            label={strings.settings.back}
            onPress={() => router.back()}
          />
        </View>
        <CompactTitle />
      </View>
      {title !== undefined && (
        <View
          // A title that takes a long press hugs its text, so its highlight does too, and its ⋯ ends the line.
          className={
            titleLongPress === undefined ? undefined : "flex-row items-center justify-between"
          }
          style={{ paddingHorizontal: grid.margin, paddingBottom: 16 }}
        >
          <TitlePress titleLongPress={titleLongPress}>
            <Text accessibilityRole="header" numberOfLines={2} variant="title1">
              {title}
            </Text>
          </TitlePress>
          {titleLongPress !== undefined && (
            // Its dots end on the page margin, as a large title's do.
            <View style={{ marginRight: -TITLE_CONTROL_OUTDENT }}>
              <TitleMenuButton titleLongPress={titleLongPress} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}
