import {
  editHomeArrangement,
  entryDivider,
  homeMenu,
  type Catalogue,
  type HomeArrangementEdit,
  type HomeMenuId,
  type OverlayRect,
} from "@wave/core";
import IconAdjustmentsHorizontal from "@tabler/icons-react-native/IconAdjustmentsHorizontal";
import IconLayoutDashboard from "@tabler/icons-react-native/IconLayoutDashboard";

import type { TitleLongPress } from "@/components/TitleLongPress";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import type { ActionIcon } from "@/playback/actionIcons";
import { ytMusicEnabled } from "@/settings/ytMusic";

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

const MENU_ICONS: Record<HomeMenuId, ActionIcon> = {
  edit: IconLayoutDashboard,
  adjustRecommendations: IconAdjustmentsHorizontal,
};

function HomeMenuCard({
  strings,
  anchor,
  close,
}: {
  strings: Catalogue;
  anchor: OverlayRect | undefined;
  close: () => void;
}) {
  const flow = useOverlayFlow();
  const entries = homeMenu({ ytMusic: ytMusicEnabled() }, strings);
  const run: Record<HomeMenuId, () => void> = {
    edit: () => openHomeEditor(strings, anchor),
    adjustRecommendations: () => openDiscoverSettings(anchor),
  };
  return (
    <CardEntries>
      {entries.map((entry, index) => (
        <MenuRow
          key={entry.id}
          icon={MENU_ICONS[entry.id]}
          label={entry.label}
          divider={entryDivider(index, entries.length, flow)}
          onPress={() => {
            close();
            run[entry.id]();
          }}
        />
      ))}
    </CardEntries>
  );
}

/**
 * Home's menu (Core's `homeMenu`): Edit Home and Adjust recommendations, a
 * card next to the title its tap or long press opens it from; the card each
 * entry opens takes the same place.
 */
const openHomeMenu = (strings: Catalogue): void => {
  // Found: the waves stop hinting at it (#1998).
  homeTitleMenuOpened();
  const anchor = pressedRect();
  openOverlay({
    label: strings.home.options,
    anchor,
    render: (close) => <HomeMenuCard strings={strings} anchor={anchor} close={close} />,
  });
};

/**
 * The Home title's tap and long press: Home's menu (#1997), with no ⋯ on the
 * line, which holds the Settings gear (#1932). Settings › Layout › Home asks
 * for Home's editor itself, so its request opens the editor at the title.
 */
export const homeTitleLongPress = (strings: Catalogue): TitleLongPress => ({
  label: strings.home.options,
  requestId: "layout-home",
  open: () => openHomeMenu(strings),
  request: () => openHomeEditor(strings, pressedRect()),
  menuButton: false,
  tap: true,
});
