import { editHomeArrangement, type Catalogue, type HomeArrangementEdit } from "@wave/core";

import IconAdjustmentsHorizontal from "@tabler/icons-react-native/IconAdjustmentsHorizontal";
import IconLayoutDashboard from "@tabler/icons-react-native/IconLayoutDashboard";
import IconSettings from "@tabler/icons-react-native/IconSettings";
import { router } from "@/lib/timingRouter";

import type { TitleLongPress } from "@/components/TitleLongPress";
import { CardEntries } from "@/overlay/CardEntries";
import { MenuRow } from "@/overlay/MenuRow";
import { pressedRect } from "@/motion/pressedRect";
import { openOverlay } from "@/overlay/overlay";

import { openDiscoverSettings } from "./DiscoverSettings";
import { HomeEditorCard } from "./HomeEditor";

import { currentHomeArrangement, setHomeArrangement } from "./homeArrangementSetting";
export { useHomeArrangement } from "./homeArrangementSetting";

/** Applies [change] to Home's arrangement and saves it at once (Settings › Layout › Home). */
export const editSavedHomeArrangement = (change: HomeArrangementEdit): void =>
  setHomeArrangement(editHomeArrangement(currentHomeArrangement(), change));

/**
 * The Home title's long press: Home's editor, a card next to the title. Done
 * saves the arrangement; Back or a tap outside leaves Home as it was.
 */
export const homeTitleLongPress = (strings: Catalogue): TitleLongPress => ({
  label: strings.home.options,
  requestId: "layout-home",
  // Mock of 4 Dec: the title's ⋯ and long press open Home's options (Edit Home, Adjust
  // recommendations, Settings); the gear and Discover's own adjust icon are gone.
  open: () => {
    const anchor = pressedRect();
    openOverlay({
      label: strings.home.options,
      anchor,
      render: (close) => (
        <CardEntries>
          <MenuRow
            icon={IconLayoutDashboard}
            label={strings.home.edit}
            onPress={() => {
              close();
              openHomeEditor(strings, anchor);
            }}
            divider
          />
          <MenuRow
            icon={IconAdjustmentsHorizontal}
            label={strings.home.adjustRecommendations}
            onPress={() => {
              close();
              openDiscoverSettings(anchor);
            }}
            divider
          />
          <MenuRow
            icon={IconSettings}
            label={strings.home.settings}
            onPress={() => {
              close();
              router.push("/settings");
            }}
            divider={false}
          />
        </CardEntries>
      ),
    });
  },
});

const openHomeEditor = (strings: Catalogue, anchor: ReturnType<typeof pressedRect>): void => {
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
