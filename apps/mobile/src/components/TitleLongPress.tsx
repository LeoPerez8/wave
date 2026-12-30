import IconDots from "@tabler/icons-react-native/IconDots";
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import type { AccessibilityActionEvent, Insets } from "react-native";

import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";

import { IconButton } from "./IconButton";
import { titleMenuButton } from "./titleMenu";

/**
 * What a long press on a screen's title opens: that screen's options. Give it
 * to `LargeTitle`, `LargeTitleScreen` or `ScreenHeader` as `titleLongPress`.
 */
export interface TitleLongPress {
  /** What the long press does, for screen readers, e.g. "Choose how playlists show". */
  readonly label: string;
  /** Optional id used by Settings to request this same anchored card after navigation. */
  readonly requestId?: string;
  /**
   * Opens the options. A card it opens with `openTitleChoices`, or with
   * `anchor: pressedRect()`, floats next to the title and keeps it highlighted;
   * a choice card from `openTitleChoices` also takes slide to choose.
   */
  readonly open: () => void;
  /**
   * What a request by [requestId] opens, when it isn't [open]: Settings › Layout
   * › Home asks for Home's editor, not for the menu the long press opens.
   */
  readonly request?: (() => void) | undefined;
  /** False when no ⋯ joins the title line for it (Home's, which has the Settings gear, #1932). */
  readonly menuButton?: boolean | undefined;
  /**
   * What a plain tap opens, anchored like the long press (Home's: Adjust recommendations, while
   * the long press opens Edit Home). TalkBack then reads the title as a button named for the tap,
   * with the long press as its action named [label].
   */
  readonly tap?: TitleTap | undefined;
}

/** What a tap on a title opens, when it opens something (Home's). */
export interface TitleTap {
  /** What the tap does, for screen readers, e.g. "Adjust recommendations". */
  readonly label: string;
  readonly open: () => void;
}

/**
 * A screen title, made to take [titleLongPress] when it has one (and drawn as
 * it is when it hasn't). A tap does nothing unless [TitleLongPress.tap] asks for
 * it; either way, scrolling from the title never opens anything.
 */
export function TitlePress({
  titleLongPress,
  hitSlop,
  children,
}: {
  titleLongPress: TitleLongPress | undefined;
  /** How far past the title it takes touches (Home's, `homeTitleSlop`). */
  hitSlop?: Insets | undefined;
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  if (titleLongPress === undefined) return children;
  const tap = titleLongPress.tap;
  return (
    <Press
      {...(tap !== undefined
        ? {
            accessibilityRole: "button",
            accessibilityLabel: tap.label,
            accessibilityActions: [{ name: "longpress", label: titleLongPress.label }],
            onAccessibilityAction: ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
              if (actionName === "longpress") titleLongPress.open();
            },
          }
        : {
            accessibilityRole: "header",
            accessibilityHint: strings.settings.titleLongPressHint(titleLongPress.label),
            accessibilityActions: [{ name: "activate", label: titleLongPress.label }],
            onAccessibilityAction: ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
              if (actionName === "activate") titleLongPress.open();
            },
          })}
      hitSlop={hitSlop}
      menuRequestId={titleLongPress.requestId}
      onMenuRequest={titleLongPress.request ?? titleLongPress.open}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        titleLongPress.open();
      }}
      opensMenu={tap !== undefined}
      // The tick comes with the tap itself: on press-in, a drag that scrolls or a long press
      // would tick too.
      onPress={
        tap === undefined
          ? undefined
          : () => {
              void Haptics.selectionAsync();
              tap.open();
            }
      }
      depth={0.02}
    >
      {children}
    </Press>
  );
}

/**
 * The ⋯ at the end of a title line: a tap opens what the title's long press
 * opens, next to the ⋯, and TalkBack names it for that card (#1705). Nothing
 * without [titleLongPress].
 */
export function TitleMenuButton({
  titleLongPress,
}: {
  titleLongPress: TitleLongPress | undefined;
}) {
  const button = titleMenuButton(titleLongPress);
  return button === undefined ? null : (
    <IconButton icon={IconDots} label={button.label} opensMenu onPress={button.open} />
  );
}
