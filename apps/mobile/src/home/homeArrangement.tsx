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
import IconSettings from "@tabler/icons-react-native/IconSettings";

import type { TitleLongPress } from "@/components/TitleLongPress";
import { router } from "@/lib/timingRouter";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import type { ActionIcon } from "@/playback/actionIcons";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { openDiscoverSettings } from "./DiscoverSettings";
import { HomeEditorCard } from "./HomeEditor";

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
  settings: IconSettings,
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
    settings: () => router.push("/settings"),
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
 * Home's menu (Core's `homeMenu`): Edit Home, Adjust recommendations and
 * Settings, a card next to what was pressed. Home's title ⋯ and its long
 * press both open it; the card each entry opens takes the same place.
 */
export const openHomeMenu = (strings: Catalogue): void => {
  const anchor = pressedRect();
  openOverlay({
    label: strings.home.options,
    anchor,
    render: (close) => <HomeMenuCard strings={strings} anchor={anchor} close={close} />,
  });
};

/**
 * The Home title's long press: Home's menu. Settings › Layout › Home asks for
 * Home's editor itself, so its request opens the editor at the title.
 */
export const homeTitleLongPress = (strings: Catalogue): TitleLongPress => ({
  label: strings.home.options,
  requestId: "layout-home",
  open: () => openHomeMenu(strings),
  request: () => openHomeEditor(strings, pressedRect()),
});
