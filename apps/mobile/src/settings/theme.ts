import {
  appearanceAccent,
  chooseCustomInk,
  chooseSavedInk,
  chooseThemeSwatch,
  createColourPickerPreview,
  launcherIconFor,
  MOTION_MS,
  launcherIconSwitch,
  launchTheme,
  pulledThemeChoice,
  readThemeChoice,
  removeSavedInk as withoutSavedInk,
  resetThemeChoice,
  resolveThemeChange,
  restoreSavedInk,
  sameThemeChoice,
  saveInk,
  storedThemeOnStart,
  themeFor,
  undoThemeReset,
  type Appearance,
  type AlertChoice,
  type ColourPickerPreview,
  type InkGroup,
  type LauncherIconSwitch,
  type Theme,
  type ThemeChoice,
  type ThemeColors,
  type ThemeState,
  type ThemeStateChange,
} from "@wave/core";
import { Storage } from "expo-sqlite/kv-store";
import { Uniwind } from "uniwind";

import { currentLocalisation } from "@/localisation/localisation";
import { keepSyncedSetting, persistedSetting, syncedSettingValue } from "@/lib/persistedSetting";
import { WaveNative } from "@/native/waveNative";
import { WavePlayer } from "@/native/wavePlayer";
import { motionDuration } from "@/motion/motionDuration";
import { showUndoToast } from "@/overlay/undoToast";

import { followAppearance, getAppearance } from "./appearance";
import {
  LAUNCHER,
  getLauncherIcon,
  setLauncherIcon,
  showLauncherIcon,
  storedLauncherIcon,
  useStoredLauncherIcon,
} from "./launcherIcon";
import { shouldRevealTheme, takeThemeRevealOrigin } from "./themeReveal";

/** The media notification takes the primary in the scheme Wave shows (Settings › Appearance). */
const colourNotification = (theme: Theme, appearance: Appearance): void => {
  const accent = appearanceAccent(theme, appearance);
  WavePlayer.setNotificationAccent(accent.light, accent.dark).catch((error: unknown) =>
    console.warn("[wave] Couldn't colour the notification", error),
  );
};

// Uniwind merges updates and notifies variable readers on every call. Keep both schemes
// ready for system changes, sending only the tokens that moved since the previous preview.
const appliedColours: Partial<Record<"light" | "dark", ThemeColors>> = {};
const recolour = (theme: Theme): void => {
  for (const scheme of ["light", "dark"] as const) {
    const previous = appliedColours[scheme];
    const next = theme[scheme];
    if (previous === next) continue;
    const changes: Record<string, string> = {};
    for (const token of Object.keys(next) as (keyof ThemeColors)[]) {
      if (previous?.[token] !== next[token]) changes[`--color-${token}`] = next[token];
    }
    if (Object.keys(changes).length > 0) Uniwind.updateCSSVariables(scheme, changes);
    appliedColours[scheme] = next;
  }
};

/** The custom colour the open picker shows on the app, or null with no picker open. */
let previewed: { readonly group: InkGroup; readonly hex: string } | null = null;

/**
 * Lays the chosen colours over global.css's defaults (`recolour`), the media
 * notification takes the primary, and the launcher keeps this phone's stored
 * icon. The launch splash (the choice's grounds, the icon's waves) is also
 * saved natively, since Android draws it before this code runs; on every start
 * too, so it never drifts. While the picker is open the app keeps showing its
 * colour (a Save, or a theme pulled meanwhile, doesn't drop it).
 */
const apply = (choice: ThemeChoice): void => {
  const theme = themeFor(choice);
  const origin = takeThemeRevealOrigin();
  const duration = motionDuration(MOTION_MS.tabSwitch);
  if (origin !== null && shouldRevealTheme(origin, duration)) {
    // AsyncFunction queues the old-frame capture on Android's main thread before the CSS update
    // below is committed. Android's ValueAnimator applies the system duration scale itself.
    void WaveNative.revealThemeAt?.(origin.x, origin.y, MOTION_MS.tabSwitch).catch(() => {
      // Missing native support or a capture failure leaves the theme applied immediately.
    });
  }
  recolour(
    previewed === null ? theme : themeFor(chooseCustomInk(choice, previewed.group, previewed.hex)),
  );
  colourNotification(theme, getAppearance());
  showThemeIcon(choice);
};

/** A Look can switch the icon while keeping the colours already shown in its preview. */
export const showThemeIcon = (choice: ThemeChoice): void => {
  const icon = getLauncherIcon(choice);
  showLauncherIcon(icon);
  WaveNative.setLaunchTheme(launchTheme(choice, icon)).catch((error: unknown) =>
    console.warn("[wave] Saving the launch theme failed", error),
  );
};

const THEME_KEY = "settings.theme";

// An install from before the white default with no theme stored keeps the
// teal over ember it shows (Core's `storedThemeOnStart`). Stored as it was
// read, not as a change made here, so the Wave account doesn't push it.
const keep = storedThemeOnStart({
  storedTheme: Storage.getItemSync(THEME_KEY),
  storedIcon: storedLauncherIcon()?.id ?? null,
  launchThemeSaved: WaveNative.hasLaunchTheme(),
});
if (keep !== null) Storage.setItemSync(THEME_KEY, keep);

const theme = persistedSetting<ThemeChoice>({
  key: THEME_KEY,
  synced: true,
  read: readThemeChoice,
  // A theme from a Wave before saved colours has none: this phone's are kept.
  readPulled: pulledThemeChoice,
  write: (choice) => JSON.stringify(choice),
  equals: sameThemeChoice,
  onValue: apply,
});

// Applied on import (the root layout imports this first), before anything renders.
theme.get();

followAppearance((appearance) => colourNotification(themeFor(theme.get()), appearance));

/** Yes switches the icon too; No keeps it; dismissal cancels the colour change. */
export type Confirm = (warning: LauncherIconSwitch["warning"]) => Promise<AlertChoice>;

/** The theme choice and this phone's icon as they are now. */
const themeState = (): ThemeState => ({ choice: theme.get(), icon: getLauncherIcon(theme.get()) });

/**
 * Makes `edit` to the colours, asking whether to change the icon when the new
 * colours would differ from this phone's icon. Dismissal keeps both as they
 * were. The answer applies `edit` to the colours as they are then, so a theme
 * pulled while the prompt was open stays. Gives what changed, or null when nothing did.
 */
const changeTheme = async (
  edit: (choice: ThemeChoice) => ThemeChoice,
  confirm: Confirm,
): Promise<ThemeStateChange | null> => {
  const asked = themeState();
  const change = launcherIconSwitch(
    asked.icon,
    edit(asked.choice),
    LAUNCHER,
    currentLocalisation().strings,
  );
  // No prompt: the new colours give the stored icon, so keeping it is the same as switching.
  const answer = change === null ? "alternative" : await confirm(change.warning);
  if (answer === "dismiss") return null;
  const current = themeState();
  const result = resolveThemeChange(current, edit(current.choice), answer);
  setLauncherIcon(result.icon);
  const unchanged = sameThemeChoice(current.choice, result.choice);
  theme.set(result.choice);
  if (unchanged) apply(result.choice);
  return unchanged && result.icon.id === current.icon.id
    ? null
    : { before: current, after: result };
};

/**
 * Whether a change to `group` can't touch the launcher icon: a background, or a colour at the top
 * of pages, which isn't part of the app's colours at all. Those apply without asking.
 */
const leavesIcon = (group: InkGroup): boolean => group !== "primary" && group !== "secondary";

/** Whether `group` is a Custom colour row of Colour at the Top of Pages, which never recolours the app. */
const isPageTop = (group: InkGroup): boolean => group === "topLight" || group === "topDark";

/** Picks a swatch for one group. */
export const setThemeSwatch = async (
  group: InkGroup,
  id: string,
  confirm: Confirm,
): Promise<void> => {
  const edit = (choice: ThemeChoice) => chooseThemeSwatch(choice, group, id);
  if (leavesIcon(group)) theme.set(edit(theme.get()));
  else await changeTheme(edit, confirm);
};

let preview: ColourPickerPreview | null = null;

/**
 * Starts recolouring the app with the group's custom colour as the picker
 * moves, without keeping it: the notification, the launcher icon and the
 * splash wait for Done. A drag recolours only once the finger rests or lifts
 * (Core's `createColourPickerPreview`). [applied] hears each colour the app takes.
 */
export const previewCustomInk = (
  group: InkGroup,
  applied: (hex: string) => void = () => {},
): ColourPickerPreview => {
  preview?.stop();
  preview = createColourPickerPreview({
    apply: (hex) => {
      // A colour at the top of pages leaves the app's colours as they are: only the samples follow.
      if (!isPageTop(group)) {
        previewed = { group, hex };
        recolour(themeFor(chooseCustomInk(theme.get(), group, hex)));
      }
      applied(hex);
    },
    now: Date.now,
    wait: (ms, done) => {
      const timer = setTimeout(done, ms);
      return () => clearTimeout(timer);
    },
  });
  return preview;
};

/** Ends a preview: the app goes back to the kept colours (or the ones Done just kept). */
const endPreview = (): void => {
  preview?.stop();
  preview = null;
  const shown = previewed;
  previewed = null;
  // Nothing to put back when the app never took a picked colour (a colour at the top of pages).
  if (shown !== null) recolour(themeFor(theme.get()));
};

/** The picker closed without Done: the colours go back to what they were. */
export const cancelCustomInk = (): void => endPreview();

/**
 * Keeps `hex` as the group's custom colour and chooses it (Done in the
 * picker), asking first when that switches the launcher icon.
 */
export const setCustomInk = async (
  group: InkGroup,
  hex: string,
  confirm: Confirm,
): Promise<void> => {
  try {
    if (leavesIcon(group)) theme.set(chooseCustomInk(theme.get(), group, hex));
    else await changeTheme((choice) => chooseCustomInk(choice, group, hex), confirm);
  } finally {
    endPreview();
  }
};

/**
 * Adds `hex` to the group's saved colours without applying it (Save in the
 * picker, which stays open). Core's `inkSaveState` says when it can't.
 */
export const saveCustomInk = (group: InkGroup, hex: string): void =>
  theme.set(saveInk(theme.get(), group, hex));

/**
 * Applies a saved colour (a tap on its swatch), asking first when that
 * switches the icon. The custom swatch keeps its colour.
 */
export const setSavedInk = async (
  group: InkGroup,
  hex: string,
  confirm: Confirm,
): Promise<void> => {
  const edit = (choice: ThemeChoice) => chooseSavedInk(choice, group, hex);
  if (leavesIcon(group)) theme.set(edit(theme.get()));
  else await changeTheme(edit, confirm);
};

/** The theme choice as it is kept now: a Look's preview isn't part of it. */
const keptChoice = (): ThemeChoice => readThemeChoice(syncedSettingValue(THEME_KEY));

/**
 * Takes a colour out of the group's saved colours; the colours in use stay. The toast's Undo puts
 * it back in its place.
 */
export const removeSavedInk = (group: InkGroup, hex: string): void => {
  const before = theme.get();
  const after = withoutSavedInk(before, group, hex);
  if (after === before) return;
  theme.set(after);
  void showUndoToast(currentLocalisation().strings.settings.colourRemoved, () => {
    const kept = keptChoice();
    const restored = restoreSavedInk(kept, before, group, hex);
    if (restored !== kept) keepSyncedSetting(THEME_KEY, JSON.stringify(restored));
  });
};

/**
 * Puts the shipped colours back, keeping the saved ones, asking first when the
 * stored icon isn't the shipped one. The toast's Undo brings the colours and the icon back without
 * asking, while they are still the shipped ones.
 */
export const resetTheme = async (confirm: Confirm): Promise<void> => {
  const change = await changeTheme(resetThemeChoice, confirm);
  if (change === null) return;
  void showUndoToast(currentLocalisation().strings.settings.defaultsRestored, () => {
    const choice = keptChoice();
    const restored = undoThemeReset({ choice, icon: getLauncherIcon(choice) }, change);
    if (restored === null) return;
    setLauncherIcon(restored.icon);
    keepSyncedSetting(THEME_KEY, JSON.stringify(restored.choice));
    // The icon alone may have changed, or a Look's preview may cover the colours.
    showThemeIcon(restored.choice);
  });
};

/** The persisted theme choice; re-renders when Settings changes it. */
export const useThemeChoice = theme.useValue;

/** The persisted theme choice with this phone's icon; re-renders when either changes. */
export const useThemeState = (): ThemeState => {
  const choice = theme.useValue();
  const icon = useStoredLauncherIcon();
  return { choice, icon: icon ?? launcherIconFor(choice) };
};
