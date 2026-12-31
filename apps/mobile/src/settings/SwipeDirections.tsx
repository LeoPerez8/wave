import { SettingsNote } from "@/settings/SettingsPage";
import { useLocalisation } from "@/localisation/localisation";
import type { Icon } from "@tabler/icons-react-native";
import IconSwipeLeft from "@tabler/icons-react-native/IconSwipeLeft";
import IconSwipeRight from "@tabler/icons-react-native/IconSwipeRight";
import {
  ICON,
  SWIPE_CHOICES,
  swipeChoiceLabelFor,
  type RowSwipeSide,
  type SwipeChoice,
  type Catalogue,
} from "@wave/core";
import { View } from "react-native";

import { Hairline } from "@/catalog/Hairline";
import { router } from "@/lib/timingRouter";
import { MotionGlyph } from "@/motion/MotionGlyph";
import { pushPage } from "@/motion/pushPage";
import { useThemeColor } from "@/theme/useThemeColor";

import { ChoiceRow } from "./ChoiceRow";
import { SettingsPageRow, SettingsPageScreen } from "./SettingsPage";
import { setSwipeChoice, useSwipeSettings } from "./swipeActions";

interface SwipeDirection {
  /** Its row's title, its picker's header and what a screen reader calls it. */
  readonly title: (strings: Catalogue) => string;
  /** Where its picker is (also `wave://settings/swipe-actions/<side>`). */
  readonly route: "/settings/swipe-actions/left" | "/settings/swipe-actions/right";
  readonly icon: Icon;
}

const DIRECTIONS: Readonly<Record<RowSwipeSide, SwipeDirection>> = {
  left: {
    title: (strings) => strings.settings.swipeLeft,
    route: "/settings/swipe-actions/left",
    icon: IconSwipeLeft,
  },
  right: {
    title: (strings) => strings.settings.swipeRight,
    route: "/settings/swipe-actions/right",
    icon: IconSwipeRight,
  },
};

/** The two directions, in the order Settings › Swipe actions lists them. */
export const SWIPE_SIDES: readonly RowSwipeSide[] = ["left", "right"];

/**
 * A direction's row on Settings › Swipe actions: its glyph, its name and the
 * action it runs under it; a tap opens its picker. With swipes off it stays,
 * dimmed and inert, so the page still says what each direction would run.
 */
export function SwipeDirectionRow({
  side,
  chosen,
  enabled,
}: {
  side: RowSwipeSide;
  chosen: SwipeChoice;
  enabled: boolean;
}) {
  const { language, strings } = useLocalisation();
  const { route, icon: Glyph } = DIRECTIONS[side];
  const title = DIRECTIONS[side].title(strings);
  const foreground = useThemeColor("foreground");
  const tertiary = useThemeColor("tertiary");
  const action = swipeChoiceLabelFor(language)(chosen);
  return (
    <SettingsPageRow
      title={title}
      summary={action}
      disabled={!enabled}
      accessibilityHint={enabled ? strings.settings.swipeHint(side) : undefined}
      opens={route}
      onPress={() => pushPage(route)}
      leading={
        <MotionGlyph
          icon={Glyph}
          size={ICON.button.size}
          color={enabled ? foreground : tertiary}
          swapKey={enabled ? "foreground" : "tertiary"}
          strokeWidth={ICON.button.stroke}
        />
      }
    />
  );
}

/** Back to Swipe actions, there being nothing under a picker opened from a link. */
const closePicker = (): void => {
  if (router.canGoBack()) router.back();
  else router.replace("/settings/swipe-actions");
};

/**
 * A direction's picker: its title, then a row per action (Core's
 * `SWIPE_CHOICES`), the chosen one checked, and under them what a choice does
 * on a song it doesn't fit. A tap saves that direction alone at once and goes
 * back to Swipe actions; Back leaves it as it was.
 */
export function SwipeChoicePickerScreen({ side }: { side: RowSwipeSide }) {
  const { language, strings } = useLocalisation();
  const choiceLabel = swipeChoiceLabelFor(language);
  const title = DIRECTIONS[side].title(strings);
  const chosen = useSwipeSettings()[side];
  return (
    <SettingsPageScreen title={title}>
      <View>
        <Hairline />
        <View accessibilityRole="radiogroup" accessibilityLabel={title}>
          {SWIPE_CHOICES.map((choice) => {
            const label = choiceLabel(choice);
            return (
              <ChoiceRow
                key={choice}
                label={label}
                accessibilityLabel={`${label}, ${title.toLowerCase()}`}
                chosen={choice === chosen}
                onPress={() => {
                  setSwipeChoice(side, choice);
                  closePicker();
                }}
              />
            );
          })}
        </View>
        <SettingsNote>{strings.settings.removeTakesASongOutOfThe}</SettingsNote>
      </View>
    </SettingsPageScreen>
  );
}
