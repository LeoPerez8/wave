import { TAB_PATH, tabOfPath, type TabBarTab } from "@wave/core";

import { router } from "@/lib/timingRouter";
import { currentPath } from "@/library/routes";

/**
 * Opens [tab] from outside the app's own screens (a shortcut of Wave's icon). A page pushed over
 * the tabs (Settings, a Library album) goes away and leaves the tabs already there: `navigate`
 * alone would push a second set of tabs over it, so Back would return to that page.
 */
export const openTab = (tab: TabBarTab): void => {
  if (tabOfPath(currentPath()) === null) router.dismissTo(TAB_PATH[tab]);
  else router.navigate(TAB_PATH[tab]);
};
