import {
  editHomeArrangement,
  homeTitlePresses,
  type Catalogue,
  type HomeArrangementEdit,
  type HomeTitleActionId,
  type OverlayRect,
} from "@wave/core";

import type { TitleLongPress } from "@/components/TitleLongPress";
import { pressedRect } from "@/motion/pressedRect";
import { openOverlay } from "@/overlay/overlay";

import { openDiscoverSettings } from "./DiscoverSettings";
import { HomeEditorCard } from "./HomeEditor";
import { homeTitleMenuOpened } from "./homeTitleHint";

import { currentHomeArrangement, setHomeArrangement } from "./homeArrangementSetting";
export { useHomeArrangement } from "./homeArrangementSetting";

/** Applies [change] to Home's arrangement and saves it at once (Settings › Layout › Home). */
export const editSavedHomeArrangement = (change: HomeArrangementEdit): void =>
  setHomeArrangement(editHomeArrangement(currentHomeArrangement(), change));

/**
 * Home's editor, a card at [anchor]. Done saves the arrangement; Back or a tap
 * outside leaves Home as it was.
 */
const openHomeEditor = (strings: Catalogue, anchor: OverlayRect | undefined): void => {
  openOverlay({
    label: strings.home.edit,
    anchor,
    render: (close) => (
      <HomeEditorCard
        initial={currentHomeArrangement()}
        done={(arrangement) => {
          close();
          setHomeArrangement(arrangement);
        }}
      />
    ),
  });
};

/**
 * The Home title's tap and long press (Core's `homeTitlePresses`): a tap opens
 * Adjust recommendations and a long press opens Edit Home, each card next to
 * the title, with no ⋯ on the line, which holds the Settings gear (#1932). With
 * YT Music off a tap opens Edit Home too. Opening either ends the waves' hint
 * (#1998). Settings › Layout › Home asks for Home's editor at the title.
 */
export const homeTitleLongPress = (strings: Catalogue, ytMusic: boolean): TitleLongPress => {
  const presses = homeTitlePresses({ ytMusic }, strings);
  const open = (id: HomeTitleActionId): void => {
    // Found: the waves stop hinting at it (#1998).
    homeTitleMenuOpened();
    const anchor = pressedRect();
    if (id === "adjustRecommendations") openDiscoverSettings(anchor);
    else openHomeEditor(strings, anchor);
  };
  return {
    label: presses.longPress.label,
    requestId: "layout-home",
    open: () => open(presses.longPress.id),
    request: () => openHomeEditor(strings, pressedRect()),
    menuButton: false,
    tap: { label: presses.tap.label, open: () => open(presses.tap.id) },
  };
};
