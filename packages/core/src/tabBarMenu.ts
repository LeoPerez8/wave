import { catalogueOf, type AppLanguage, type Catalogue } from "./localisation.ts";
import type { UpdateButtonLook } from "./updatePolicy.ts";
import { versionHistoryRowLine } from "./versionHistory.ts";

/** What an entry of the tab card does. */
export type TabBarMenuId = "settings" | "versionHistory" | "editTabBar";

export interface TabBarMenuEntry {
  readonly id: TabBarMenuId;
  readonly label: string;
}

/**
 * The card a long press on any tab opens (#1800): Settings, Version History and the tab bar's
 * editor, so both pages are a press away from any screen.
 */
export const tabBarMenu = (strings: Catalogue): readonly TabBarMenuEntry[] => [
  { id: "settings", label: strings.settings.settings },
  { id: "versionHistory", label: strings.settings.pages.versionHistory },
  { id: "editTabBar", label: strings.arrangement.editTabBar },
];

/**
 * What the tab card's Version History row shows on its right edge (#1801): a button to check,
 * the update action's progress, Install Now, or a tick once a check the card ran found nothing.
 */
export type TabCardUpdateMark = "check" | "upToDate" | Exclude<UpdateButtonLook, "idle">;

export const tabCardUpdateMark = ({
  look,
  upToDate,
}: {
  readonly look: UpdateButtonLook;
  /** A check the card ran said Wave is up to date, while the card stays open. */
  readonly upToDate: boolean;
}): TabCardUpdateMark => (look === "idle" ? (upToDate ? "upToDate" : "check") : look);

/** The tab card's Version History line: Settings' row line, or "up to date" after the card's check. */
export const tabCardVersionLine = ({
  runningVersion,
  look,
  upToDate,
  language,
}: {
  readonly runningVersion: string | null;
  readonly look: UpdateButtonLook;
  readonly upToDate: boolean;
  readonly language: AppLanguage;
}): string | null =>
  look === "idle" && upToDate
    ? catalogueOf(language).appUpdates.upToDate
    : versionHistoryRowLine({ runningVersion, look, language });

/** Version History's strip at the top of its page (#1799): its line and its Install Now. */
export interface VersionHistoryStrip {
  readonly text: string;
  readonly install: "none" | "enabled" | "disabled";
}

/**
 * The strip over Version History's releases: a check or a download as it runs, then Install Now
 * while an update is ready (held while Android installs it). Null with nothing to show.
 */
export const versionHistoryStrip = ({
  look,
  language,
}: {
  readonly look: UpdateButtonLook;
  readonly language: AppLanguage;
}): VersionHistoryStrip | null => {
  const strings = catalogueOf(language).appUpdates;
  if (typeof look === "object")
    return { text: strings.downloading(look.downloading), install: "none" };
  switch (look) {
    case "idle":
      return null;
    case "checking":
      return { text: strings.checking, install: "none" };
    case "installNow":
      return { text: strings.updateReady, install: "enabled" };
    case "installing":
      return { text: strings.updateReady, install: "disabled" };
  }
};
