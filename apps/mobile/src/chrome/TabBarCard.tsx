import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconHistory from "@tabler/icons-react-native/IconHistory";
import IconLayoutBottombar from "@tabler/icons-react-native/IconLayoutBottombar";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import {
  entryDivider,
  ICON,
  MOTION_MS,
  tabBarMenu,
  tabCardUpdateMark,
  tabCardVersionLine,
  type OverlayRect,
  type TabBarMenuId,
  type TabCardUpdateMark,
} from "@wave/core";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { router } from "@/lib/timingRouter";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import type { ActionIcon } from "@/playback/actionIcons";
import { useThemeColor } from "@/theme/useThemeColor";
import {
  pullToCheckForUpdates,
  takeUpdateNotices,
  tapInstallNow,
  useUpdateButtonLook,
} from "@/updates/appUpdates";
import { RUNNING_VERSION } from "@/updates/runningVersion";

import { openTabBarEditorAt } from "./TabBarEditor";

const ICONS: Record<TabBarMenuId, ActionIcon> = {
  versionHistory: IconHistory,
  editTabBar: IconLayoutBottombar,
};

/**
 * Version History's right edge on the tab card (#1801): a button that checks for updates now, the
 * check's spinner, the download's spinner, Install Now, or a tick once the card's check found
 * nothing (Core's `tabCardUpdateMark`). A row's height square, so the row keeps its height.
 */
function UpdateMark({ upToDate }: { upToDate: boolean }) {
  const look = useUpdateButtonLook();
  const mark = tabCardUpdateMark({ look, upToDate });
  // One spinner turns through the check and the download, and Install Now dims itself.
  const face =
    mark === "check" || mark === "upToDate"
      ? mark
      : mark === "installNow" || mark === "installing"
        ? "install"
        : "busy";
  return (
    <Crossfade swapKey={face} duration={MOTION_MS.tabSwitch}>
      <UpdateMarkFace mark={mark} />
    </Crossfade>
  );
}

function UpdateMarkFace({ mark }: { mark: TabCardUpdateMark }) {
  const { strings } = useLocalisation();
  const accent = useThemeColor("accent");
  if (mark === "installNow" || mark === "installing") {
    return (
      <TextButton
        label={strings.appUpdates.installNow}
        disabled={mark === "installing"}
        onPress={tapInstallNow}
      />
    );
  }
  const square = {
    width: grid.row,
    height: grid.row,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  if (mark === "check") {
    return (
      <IconButton
        icon={IconRefresh}
        size={grid.row}
        label={strings.appUpdates.checkForUpdates}
        onPress={pullToCheckForUpdates}
      />
    );
  }
  if (mark === "upToDate") {
    return (
      <View style={square} accessible accessibilityLabel={strings.appUpdates.upToDate}>
        <IconCheck size={ICON.menu.size} color={accent} strokeWidth={ICON.menu.stroke} />
      </View>
    );
  }
  return (
    <View style={square}>
      <ActivityIndicator size="small" color={accent} />
    </View>
  );
}

/**
 * The card a long press on any tab opens (#1800): Version History, whose row checks for
 * updates on its right edge, and Edit tab bar, which opens the bar's editor in its place. While the
 * card is open, "Wave is up to date" from its check shows on its row instead of as a toast.
 */
function TabBarCard({
  anchor,
  close,
  onUpToDate,
}: {
  anchor: OverlayRect | undefined;
  close: () => void;
  /** Hands the card's way to show "up to date" to its opener, or null once it's gone. */
  onUpToDate: (show: (() => void) | null) => void;
}) {
  const { language, strings } = useLocalisation();
  const flow = useOverlayFlow();
  const look = useUpdateButtonLook();
  const [upToDate, setUpToDate] = useState(false);
  useEffect(() => {
    onUpToDate(() => setUpToDate(true));
    return () => onUpToDate(null);
  }, [onUpToDate]);
  const entries = tabBarMenu(strings);
  const run: Record<TabBarMenuId, () => void> = {
    versionHistory: () => router.push("/settings/version-history"),
    editTabBar: () => openTabBarEditorAt(anchor),
  };
  const versionLine =
    tabCardVersionLine({ runningVersion: RUNNING_VERSION, look, upToDate, language }) ?? undefined;
  return (
    <CardEntries>
      {entries.map((entry, index) => (
        <MenuRow
          key={entry.id}
          icon={ICONS[entry.id]}
          label={entry.label}
          line={entry.id === "versionHistory" ? versionLine : undefined}
          lineRead="label"
          trailing={entry.id === "versionHistory" ? <UpdateMark upToDate={upToDate} /> : undefined}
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
 * Opens the tab card next to the pressed tab (call it from a tab's long press). The card takes
 * "up to date" in place of its toast only until it starts closing, so a check that ends during
 * its fade-out still gets the toast.
 */
export const openTabBarCard = (): void => {
  const anchor = pressedRect();
  // How the drawn card shows "up to date"; null until it's drawn and once it's gone.
  let showUpToDate: (() => void) | null = null;
  const onUpToDate = (show: (() => void) | null): void => {
    showUpToDate = show;
  };
  const release = takeUpdateNotices((notice) => {
    if (notice !== "upToDate" || showUpToDate === null) return false;
    showUpToDate();
    return true;
  });
  openOverlay({
    label: currentLocalisation().strings.tabBar.options,
    anchor,
    onDismiss: release,
    onClosed: release,
    render: (close) => (
      <TabBarCard
        anchor={anchor}
        onUpToDate={onUpToDate}
        close={() => {
          release();
          close();
        }}
      />
    ),
  });
};
