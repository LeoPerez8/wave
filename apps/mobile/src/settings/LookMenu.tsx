import IconWorld from "@tabler/icons-react-native/IconWorld";
import {
  communityLookMenu,
  ICON,
  type LookMenuAction,
  type LookMenuEntry,
  type LookRow,
  type OverlayRect,
} from "@wave/core";
import type { ReactNode } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { CardHeading } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import type { MenuAction } from "@/playback/actionIcons";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  applyFlow,
  deleteFlow,
  publishFlow,
  renameFlow,
  saveCopyFlow,
  updateFlow,
} from "./lookActions";
import { lookMenu, useLookMenu } from "./looks";
import { LookScreen } from "./LookScreen";
import {
  rememberThemeRevealOrigin,
  rememberThemeTouch,
  takeThemeRevealOrigin,
} from "./themeReveal";
import { waveAccountAvailable } from "./waveAccount";

/** The heading's mini screen, as in the mock. */
const HEADING_SCREEN = CELL * 5.5;

/** Each menu entry's row action, which picks its icon. */
const ROW_ACTION: { readonly [A in LookMenuAction]: MenuAction } = {
  apply: "applyLook",
  update: "updateLook",
  rename: "renameLook",
  publish: "publishLook",
  unpublish: "unpublishLook",
  delete: "delete",
  saveCopy: "saveLookCopy",
};

/** Where a Look's menu opens and what it knows of a community Look's author. */
export interface LookMenuOptions {
  /** The rect it floats next to (`pressedRect()` for a long-pressed card); centred without one. */
  readonly anchor?: OverlayRect | undefined;
  /** A community Look's author, for its "by <author>" line; null when it has none. */
  readonly author?: string | null;
  /** Offers Publish or Unpublish: a build with a Wave account by default (the canvas forces it). */
  readonly publishing?: boolean;
}

/**
 * Opens [look]'s menu (#1838) from anywhere: Settings' cards, See All, or the preview bar's •••
 * (#1839). One of yours gets Apply, Update with Current Appearance, Rename, Publish or Unpublish
 * and Delete; any other Look (a community one, `communityLookRow`) gets Apply and Save to My Looks.
 */
export const openLookMenu = (
  look: LookRow,
  { anchor, author = null, publishing = waveAccountAvailable }: LookMenuOptions = {},
): void => {
  const yours = lookMenu(look.id, publishing) !== null;
  openOverlay({
    label: look.name,
    anchor,
    render: (close) =>
      yours ? (
        <YourLookMenuCard id={look.id} publishing={publishing} anchor={anchor} close={close} />
      ) : (
        <CommunityLookMenuCard look={look} author={author} anchor={anchor} close={close} />
      ),
  });
};

/** Apply spreads the Look from the finger, or from [anchor] for one that slid here from the card. */
const applyFrom = (anchor: OverlayRect | undefined, look: LookRow, author: string | null): void => {
  const touch = takeThemeRevealOrigin();
  if (touch !== null) rememberThemeRevealOrigin(touch.x, touch.y);
  else if (anchor !== undefined)
    rememberThemeRevealOrigin((anchor.left + anchor.right) / 2, (anchor.top + anchor.bottom) / 2);
  void applyFlow(look, author);
};

/** The heading both menus share: the mini screen, the name, and a line under it. */
function MenuHeading({ look, line }: { look: LookRow; line: ReactNode }) {
  return (
    <CardHeading always>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <LookScreen snapshot={look.snapshot} width={HEADING_SCREEN} />
      </View>
      <View className="flex-1">
        <Text variant="body" weight={600} numberOfLines={1} accessibilityRole="header">
          {look.name}
        </Text>
        {line}
      </View>
    </CardHeading>
  );
}

/** Core's entries as menu rows, each closing the card before it runs. */
const choices = (
  entries: readonly LookMenuEntry[],
  close: () => void,
  run: (action: LookMenuAction) => void,
): MenuChoice[] =>
  entries.map((entry) => ({
    action: ROW_ACTION[entry.action],
    label: entry.label,
    detail: entry.detail ?? undefined,
    destructive: entry.destructive,
    onPress: () => {
      close();
      run(entry.action);
    },
  }));

/** Your Look's menu, kept up to date while open (its state and Update follow the Appearance). */
function YourLookMenuCard({
  id,
  publishing,
  anchor,
  close,
}: {
  id: string;
  publishing: boolean;
  anchor: OverlayRect | undefined;
  close: () => void;
}) {
  const menu = useLookMenu(id, publishing);
  const secondary = useThemeColor("secondary");
  if (menu === null) return null;
  const { look } = menu;
  const run = (action: LookMenuAction): void => {
    switch (action) {
      case "apply":
        applyFrom(anchor, look, null);
        return;
      case "update":
        updateFlow(look);
        return;
      case "rename":
        void renameFlow(look);
        return;
      case "publish":
      case "unpublish":
        void publishFlow(look);
        return;
      case "delete":
        deleteFlow(look);
        return;
      case "saveCopy":
        return;
    }
  };
  return (
    <>
      <MenuHeading
        look={look}
        line={
          menu.stateText === null ? null : (
            <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
              {menu.state === "published" ? (
                <IconWorld
                  size={ICON.caption.size}
                  strokeWidth={ICON.caption.stroke}
                  color={secondary}
                />
              ) : null}
              <Text variant="footnote" tone="secondary" numberOfLines={1}>
                {menu.stateText}
              </Text>
            </View>
          )
        }
      />
      <View onTouchStart={rememberThemeTouch}>
        <MenuChoices cards={[]} entries={choices(menu.entries, close, run)} />
      </View>
    </>
  );
}

/** A community Look's menu: its name and author, Apply and Save to My Looks. */
function CommunityLookMenuCard({
  look,
  author,
  anchor,
  close,
}: {
  look: LookRow;
  author: string | null;
  anchor: OverlayRect | undefined;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const menu = communityLookMenu(look.name, author, strings);
  const run = (action: LookMenuAction): void => {
    if (action === "apply") applyFrom(anchor, look, author);
    else if (action === "saveCopy") saveCopyFlow(look);
  };
  return (
    <>
      <MenuHeading
        look={look}
        line={
          menu.byline === null ? null : (
            <Text variant="footnote" tone="secondary" numberOfLines={1}>
              {menu.byline}
            </Text>
          )
        }
      />
      <View onTouchStart={rememberThemeTouch}>
        <MenuChoices cards={[]} entries={choices(menu.entries, close, run)} />
      </View>
    </>
  );
}
