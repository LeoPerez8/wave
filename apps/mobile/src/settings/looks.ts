import {
  checkedLook,
  communityLookId,
  lookChangedNotice,
  lookForApply,
  lookIconSwitch,
  lookCopy,
  lookPreviewStep,
  lookPublishOffer,
  lookSaveOffer,
  publishedLooks,
  lookSnapshot,
  lookStoredSettings,
  LOOKS_PUBLISHED_MAX,
  readLookRows,
  readLookSnapshot,
  readThemeChoice,
  renamedLooks,
  restoredLooks,
  suggestedLookName,
  updatedLook,
  writeLookRows,
  writeLookSnapshot,
  type LookChangedNotice,
  type LookPreview,
  type LookPreviewEvent,
  type LookPreviewOrigin,
  type LookPublishOffer,
  type LauncherIconSwitch,
  type LookRow,
  type LookSaveOffer,
  type LookSnapshot,
  type StoredAppearance,
  type SyncLook,
  type YourLookMenu,
  type YourLooksRow,
  yourLookMenu,
  yourLooksRow,
} from "@wave/core";
import type { SyncLooks } from "@wave/client/sync/syncCycle";
import { useSyncExternalStore } from "react";
import { Dimensions } from "react-native";

import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import {
  keepSyncedSetting,
  onBeforeSyncedSettingChange,
  persistedSetting,
  previewSyncedSetting,
  syncedSettingValue,
} from "@/lib/persistedSetting";

// Each setting a Look holds registers itself on import; applying a Look writes through them.
import { useAppearance } from "./appearance";
import { retakeAppliedGlass, useGlassSettings } from "./glass";
import { useNowPlayingColours, usePageGradient } from "./pageGradient";
import { getLauncherIcon, LAUNCHER, setLauncherIcon } from "./launcherIcon";
import { LOOKS_KEY, lookChanged } from "./lookChanges";
import { revealing, settleReveal } from "./revealTheme";
import { lookReveal, takeThemeRevealOrigin, type LookOrigin } from "./themeReveal";
import { showThemeIcon, useThemeState, type Confirm } from "./theme";

/** The synced settings a Look holds, by its field. The launcher icon is this phone's own. */
const KEYS = {
  appearance: "settings.appearance",
  theme: "settings.theme",
  pageGradient: "settings.pageGradient",
  nowPlayingColours: "settings.nowPlayingColours",
  glass: "settings.glass",
} as const satisfies Record<Exclude<keyof StoredAppearance, "icon">, string>;

const FIELDS = Object.keys(KEYS) as (keyof typeof KEYS)[];

/** The theme as it is kept now, whose saved colours a Look applies over. */
const keptTheme = (): string | null => syncedSettingValue(KEYS.theme);

/** The Appearance as it is kept now: a preview isn't part of it. */
const currentAppearance = (): StoredAppearance => {
  const theme = keptTheme();
  return {
    appearance: syncedSettingValue(KEYS.appearance),
    theme,
    pageGradient: syncedSettingValue(KEYS.pageGradient),
    nowPlayingColours: syncedSettingValue(KEYS.nowPlayingColours),
    glass: syncedSettingValue(KEYS.glass),
    icon: getLauncherIcon(readThemeChoice(theme)).id,
  };
};

/**
 * Keeps each synced option given through its own setting, so the app, the
 * launch splash and the notification follow as they do from Settings, and
 * tells the Wave account, as a change made in Settings does.
 */
const keep = (stored: Partial<StoredAppearance>): void => {
  for (const field of FIELDS) {
    const value = stored[field];
    if (value === undefined) continue;
    keepSyncedSetting(KEYS[field], value);
  }
};

// Saved Looks stay on this phone; signed in, the Wave account syncs them (`syncedLooks`).
const rows = persistedSetting<readonly LookRow[]>({
  key: LOOKS_KEY,
  read: readLookRows,
  write: (looks) => (looks.length === 0 ? null : writeLookRows(looks)),
});

/** Whether the change being made came from the Wave account, which isn't told back. */
let fromAccount = false;
/** The Looks as last seen, to tell which ones a change saved, changed or deleted. */
let seen: readonly LookRow[] | null = null;

// Every change here, however it's made, is told by id (`onLookChange`).
rows.subscribe(() => {
  const before = new Map((seen ?? []).map((look) => [look.id, look]));
  const now = rows.get();
  seen = now;
  if (fromAccount) return;
  for (const look of now) {
    if (before.get(look.id) !== look) lookChanged(look.id, false);
    before.delete(look.id);
  }
  for (const id of before.keys()) lookChanged(id, true);
});
seen = rows.get();

/**
 * The saved Looks as the Wave account reads and applies them (`syncCycle`'s `looks`): one
 * from the account is kept at once and shown, and one deleted there goes, a preview of it
 * cancelled first.
 */
export const syncedLooks: SyncLooks = {
  look: (id) => {
    const look = rows.get().find((each) => each.id === id);
    if (look === undefined) return null;
    const { name, snapshot, published, updatedAt } = look;
    return { name, snapshot, published, updatedAt };
  },
  apply: (pulled: readonly SyncLook[]) => {
    const kept = new Map(rows.get().map((look) => [look.id, look]));
    for (const row of pulled) {
      if (row.deleted) {
        kept.delete(row.id);
      } else {
        const { id, name, snapshot, published, updatedAt } = row;
        kept.set(id, { id, name, snapshot, published, updatedAt });
      }
    }
    fromAccount = true;
    try {
      rows.set([...kept.values()]);
    } finally {
      fromAccount = false;
    }
  },
  publishRefused: (ids) => {
    let after = rows.get();
    for (const id of ids) after = publishedLooks(after, id, false);
    rows.set(after);
    const text = currentLocalisation().strings.looks;
    void showToast(text.publishRefused(LOOKS_PUBLISHED_MAX));
  },
};

/** The saved Looks, in the order saved; re-renders when one is saved or deleted. */
const useLooks = rows.useValue;

/** The id of the Look last applied or saved on this phone, which the check and Update follow. */
const applied = persistedSetting<string | null>({
  key: "looks.applied",
  read: (stored) => stored,
  write: (id) => id,
});

/**
 * The community Look last applied on this phone, so its card keeps the check with no gallery
 * loaded; null after one's own Look is applied or saved.
 */
const appliedCommunity = persistedSetting<LookRow | null>({
  key: "looks.appliedCommunity",
  read: (stored) => readLookRows(`[${stored}]`)[0] ?? null,
  write: (look) => (look === null ? null : JSON.stringify(look)),
});

/** The Looks the check can be on: one's own and the community Look last applied. */
const checkable = (): readonly LookRow[] => {
  const community = appliedCommunity.get();
  return community === null ? rows.get() : [...rows.get(), community];
};

const communityAppliedListeners = new Set<(id: string) => void>();

/**
 * Calls [listener] with a community Look's gallery id each time Apply keeps one (never on a
 * preview or Cancel), so the apply is recorded for Popular. Gives the unsubscribe.
 */
export const onCommunityLookApplied = (listener: (id: string) => void): (() => void) => {
  communityAppliedListeners.add(listener);
  return () => communityAppliedListeners.delete(listener);
};

/** What Save offers now: a new Look, or Update / Save as New after the applied Look changed. */
export const saveOffer = (): LookSaveOffer =>
  lookSaveOffer(applied.get(), rows.get(), currentAppearance(), currentLocalisation().strings);

/** The id of the Look carrying the check, or null. */
const checkedLookId = (): string | null =>
  checkedLook(applied.get(), checkable(), currentAppearance());

/** Re-renders when a Look, the applied one or any Appearance option changes. */
const useLookStates = (): void => {
  useLooks();
  applied.useValue();
  appliedCommunity.useValue();
  useAppearance();
  useThemeState();
  usePageGradient();
  useNowPlayingColours();
  useGlassSettings();
};

/** The Look carrying the check; re-renders when a Look or any Appearance option changes. */
export const useCheckedLookId = (): string | null => {
  // The stores are read outside React, so the React Compiler would keep the first answer.
  "use no memo";
  useLookStates();
  return checkedLookId();
};

/**
 * Your Looks as the row shows them (Core's `yourLooksRow`): each card's state line and badge,
 * whether the Current card leads, and the kept Appearance's snapshot it draws; re-renders when a Look or any Appearance option changes.
 */
export const useYourLooksRow = (): YourLooksRow & { readonly snapshot: string } => {
  // The stores are read outside React, so the React Compiler would keep the first answer.
  "use no memo";
  useLookStates();
  const current = currentAppearance();
  return {
    ...yourLooksRow(applied.get(), rows.get(), current),
    // The Current card's mini screen: the Appearance as it is kept now.
    snapshot: writeLookSnapshot(lookSnapshot(current)),
  };
};

/**
 * The notice under Your Looks while this phone's applied Look of yours is Changed (Core's
 * `lookChangedNotice`), or null; re-renders when a Look or any Appearance option changes.
 */
export const useLookChangedNotice = (): LookChangedNotice | null => {
  // The stores are read outside React, so the React Compiler would keep the first answer.
  "use no memo";
  useLookStates();
  return lookChangedNotice(
    applied.get(),
    rows.get(),
    currentAppearance(),
    currentLocalisation().strings,
  );
};

/** The snapshot JSON of the Appearance as it is kept now, which the Save sheet draws. */
export const currentSnapshot = (): string => writeLookSnapshot(lookSnapshot(currentAppearance()));

/** The name the Save sheet suggests now (Core's `suggestedLookName`). */
export const suggestedName = (): string =>
  suggestedLookName(rows.get(), currentLocalisation().strings);

// The Publish sheet shows every time since #1838: the note an older Wave remembered goes.
const noticeSeen = persistedSetting<string | null>({
  key: "looks.publishNoticeSeen",
  read: (stored) => stored,
  write: (stored) => stored,
});
if (noticeSeen.get() !== null) noticeSeen.set(null);

/** What Publish does for the Look [id] now (Core's `lookPublishOffer`): Unpublish, sign-in, or the Publish sheet. */
export const publishOffer = (id: string, signedIn: boolean): LookPublishOffer =>
  lookPublishOffer(rows.get(), id, { signedIn }, currentLocalisation().strings);

/**
 * Your Look [id]'s menu as it stands now (Core's `yourLookMenu`): [publishing] on a build with a
 * Wave account. Null when it isn't one of yours (a community Look, or one deleted meanwhile).
 */
export const lookMenu = (id: string, publishing: boolean): YourLookMenu | null =>
  yourLookMenu(
    id,
    applied.get(),
    rows.get(),
    currentAppearance(),
    { publishing },
    currentLocalisation().strings,
  );

/** [lookMenu], re-rendered when a Look or any Appearance option changes. */
export const useLookMenu = (id: string, publishing: boolean): YourLookMenu | null => {
  // The stores are read outside React, so the React Compiler would keep the first answer.
  "use no memo";
  useLookStates();
  return lookMenu(id, publishing);
};

/** Publishes or unpublishes the saved Look [id]; the Wave account hears of it as of any change. */
export const setLookPublished = (id: string, published: boolean): void =>
  rows.set(publishedLooks(rows.get(), id, published));

/** A new row's id: unique on this phone and across the ones it will sync with. */
const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Saves the Appearance as it is now as a Look called [name] (checked by Core's `checkLookName`). */
export const saveLook = (name: string): LookRow => {
  const look: LookRow = {
    id: newId(),
    name,
    snapshot: writeLookSnapshot(lookSnapshot(currentAppearance())),
    published: false,
    updatedAt: Date.now(),
  };
  rows.set([...rows.get(), look]);
  appliedCommunity.set(null);
  applied.set(look.id);
  return look;
};

/** Overwrites a saved Look with the Appearance as it is now, keeping its id and name. */
export const updateLook = (id: string): void => {
  rows.set(
    rows
      .get()
      .map((look) => (look.id === id ? updatedLook(look, currentAppearance(), Date.now()) : look)),
  );
};

/** Renames the saved Look [id] (checked by Core's `checkLookName`), stamped so it syncs. */
export const renameLook = (id: string, name: string): void =>
  rows.set(renamedLooks(rows.get(), id, name, Date.now()));

/** A deleted Look as it was, where it was, and whether it was the applied one: what Undo restores. */
export interface DeletedLook {
  readonly look: LookRow;
  readonly index: number;
  readonly wasApplied: boolean;
}

/** Deletes a saved Look; one being previewed is cancelled first. Gives what Undo needs, or null. */
export const deleteLook = (id: string): DeletedLook | null => {
  const index = rows.get().findIndex((look) => look.id === id);
  const look = rows.get()[index];
  if (look === undefined) return null;
  rows.set(rows.get().filter((each) => each.id !== id));
  const wasApplied = applied.get() === id;
  if (wasApplied) applied.set(null);
  return { look, index, wasApplied };
};

/** Undo after Delete: the Look comes back as it was, published included, and applied if it was. */
export const restoreLook = ({ look, index, wasApplied }: DeletedLook): void => {
  rows.set(restoredLooks(rows.get(), look, index));
  if (wasApplied && applied.get() === null) applied.set(look.id);
};

/** Save to My Looks: an unpublished copy of [look] (a community Look) among yours, last. */
export const saveLookCopy = (look: LookRow): LookRow => {
  const copy = lookCopy(look, newId(), Date.now());
  rows.set([...rows.get(), copy]);
  return copy;
};

/**
 * The Look shown across the app before Apply or Cancel (#1839), with its author and where it
 * was picked. It lives only here and in each setting's preview (`previewSyncedSetting`):
 * nothing is stored or synced, so Wave killed during one opens in the kept Appearance. Core's
 * `lookPreviewStep` decides what starts, swaps and ends it.
 */
const preview = (() => {
  let current: LookPreview | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next: LookPreview | null) => {
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
})();

const announceListeners = new Set<(text: string) => void>();

/** Calls [listener] with what TalkBack says as a preview starts or swaps. Gives the unsubscribe. */
export const onLookPreviewAnnounced = (listener: (text: string) => void): (() => void) => {
  announceListeners.add(listener);
  return () => announceListeners.delete(listener);
};

/** Shows [stored]'s options over the kept ones; an option it leaves out shows the kept one. */
const show = (stored: Partial<StoredAppearance> | null): void => {
  for (const field of FIELDS) previewSyncedSetting(KEYS[field], stored?.[field]);
  // The app's glass changes at once, even while Appearance holds it.
  retakeAppliedGlass();
};

/** Where the Look being previewed came from, which it goes back to. */
let shownFrom: LookOrigin = { card: undefined, touch: null };

/**
 * Moves the preview on by Core's rules; gives the Look whose options to keep now, if any.
 * [quiet]: an internal start (Apply from a menu) that TalkBack doesn't hear as a preview.
 * [card] is where a Look that starts is on screen: the app grows out of it.
 */
const step = (
  event: LookPreviewEvent,
  { quiet = false, card }: { quiet?: boolean; card?: LookOrigin["card"] } = {},
): LookRow | null => {
  settleReveal();
  const next = lookPreviewStep(preview.get(), event, currentLocalisation().strings);
  preview.set(next.preview);
  if (next.show !== undefined && next.keep === null) {
    const look = next.show;
    const touch = takeThemeRevealOrigin();
    if (event.kind === "start") shownFrom = { card, touch };
    // The account changing the Look on show isn't a move from anywhere.
    const moves = event.kind === "start" || look === null;
    revealing(
      moves ? lookReveal(look !== null, shownFrom, touch, Dimensions.get("window")) : null,
      () =>
        show(
          look === null ? null : lookStoredSettings(readLookSnapshot(look.snapshot), keptTheme()),
        ),
    );
  }
  if (next.announce !== null && !quiet) {
    for (const listener of announceListeners) listener(next.announce);
  }
  return next.keep;
};

// Your Looks changing (here or by the account) ends a preview of one deleted, and shows one
// changed as it is now.
rows.subscribe(() => {
  if (preview.get() !== null) step({ kind: "looksChanged", rows: rows.get() });
});

// An Appearance option changed during a preview keeps the Look first (its icon waits for
// Apply), so the change lands on it: one of yours then reads Changed.
const LOOK_KEYS: ReadonlySet<string> = new Set<string>(Object.values(KEYS));
onBeforeSyncedSettingChange((key) => {
  if (preview.get() === null || !LOOK_KEYS.has(key)) return;
  const kept = step({ kind: "optionChanged" });
  if (kept === null) return;
  keep(lookStoredSettings(readLookSnapshot(kept.snapshot), keptTheme()));
  show(null);
  remember(kept);
});

/** Remembers [look] as the one applied here: the check, Update and the Changed notice follow it. */
const remember = (look: LookRow): void => {
  appliedCommunity.set(communityLookId(look.id) === null ? null : look);
  applied.set(look.id);
};

/** The page a preview started on, by its origin: its card is there, and the preview bar goes back to it. */
export const LOOKS_PATH = {
  appearance: "/settings/appearance",
  community: "/settings/community-looks",
} as const satisfies Record<LookPreviewOrigin, string>;

/** The Look being previewed now, or null. */
// fallow-ignore-next-line unused-export
export const previewedLook = (): LookRow | null => preview.get()?.look ?? null;

/** The preview now (the Look, its author, where it started), or null. */
export const currentLookPreview = (): LookPreview | null => preview.get();

/** The Look being previewed, or null; re-renders when that changes. */
export const usePreviewedLook = (): LookRow | null =>
  useSyncExternalStore(preview.subscribe, previewedLook);

/** The preview (the Look, its author, where it started), or null; re-renders when that changes. */
export const useLookPreview = (): LookPreview | null =>
  useSyncExternalStore(preview.subscribe, preview.get);

/**
 * Shows [look] across the app without keeping it: its options show, but nothing is stored, the
 * Wave account isn't told and the launcher icon waits for Apply. [author] names a community
 * Look's; [origin] is where a tap on the preview bar returns (by default where the preview
 * already started, else Appearance). [card] reads where its card is: the app grows out of it, and
 * goes back into it on Cancel. Tapping another Look while one is previewed swaps it; an
 * option the new one doesn't hold shows the kept one. Leaving the screen doesn't end it.
 */
export const previewLook = (
  look: LookRow,
  {
    author = null,
    origin,
    card,
  }: { author?: string | null; origin?: LookPreviewOrigin; card?: LookOrigin["card"] } = {},
): void => {
  step(
    origin === undefined
      ? { kind: "start", look, author }
      : { kind: "start", look, author, origin },
    { card },
  );
};

/** Shows the kept Appearance again, with any change the Wave account made meanwhile. */
export const cancelLookPreview = (): void => {
  step({ kind: "cancel" });
};

/**
 * Keeps the previewed Look. When its app icon differs from this phone's, the
 * launcher icon warning asks first: Yes switches the icon too, No keeps the
 * icon and applies the rest, and dismissing it leaves the preview open.
 */
export const applyLook = async (confirm: Confirm): Promise<void> => {
  const shown = preview.get();
  if (shown === null) return;
  const look = lookForApply(shown.look);
  const snapshot = readLookSnapshot(look.snapshot);
  const answer = await askIcon(snapshot, confirm);
  if (answer === null || preview.get() !== shown) return;
  if (step({ kind: "apply", id: shown.look.id }) === null) return;
  keepSnapshot(snapshot, answer);
  show(null);
  remember(look);
  const community = communityLookId(shown.look.id);
  if (community !== null) for (const listener of communityAppliedListeners) listener(community);
};

/**
 * Apply from a Look's menu: keeps [look] at once, through the launcher icon prompt when its icon
 * differs. While the prompt asks, the bar shows [look] with [author] (a community Look's). TalkBack
 * hears the Apply, not a preview. Dismissing the prompt shows again the preview that was showing
 * before, if any, and else the kept Appearance.
 */
export const applyLookFromMenu = async (
  look: LookRow,
  author: string | null,
  confirm: Confirm,
): Promise<void> => {
  const before = preview.get();
  if (before?.look.id !== look.id) step({ kind: "start", look, author }, { quiet: true });
  await applyLook(confirm);
  if (preview.get()?.look.id !== look.id) return;
  // Dismissed: the preview showing before the menu shows again, or none.
  if (before === null) cancelLookPreview();
  else if (before.look.id !== look.id) {
    step(
      { kind: "start", look: before.look, author: before.author, origin: before.origin },
      { quiet: true },
    );
  }
};

/**
 * Undo Changes on the Changed notice: applies the saved Look [id]'s options again, through the
 * launcher icon prompt when its icon differs from this phone's (dismissing it changes nothing).
 * Gives whether it applied.
 */
export const undoLookChanges = async (id: string, confirm: Confirm): Promise<boolean> => {
  cancelLookPreview();
  const look = rows.get().find((each) => each.id === id);
  if (look === undefined) return false;
  const snapshot = readLookSnapshot(lookForApply(look).snapshot);
  const answer = await askIcon(snapshot, confirm);
  if (answer === null) return false;
  keepSnapshot(snapshot, answer);
  applied.set(id);
  return true;
};

/** The icon switch applying [snapshot] asks about, if any, and the answer; null once dismissed. */
type IconAnswer = { readonly change: LauncherIconSwitch | null; readonly switchIcon: boolean };

const askIcon = async (snapshot: LookSnapshot, confirm: Confirm): Promise<IconAnswer | null> => {
  const change = lookIconSwitch(
    getLauncherIcon(readThemeChoice(syncedSettingValue(KEYS.theme))),
    snapshot,
    LAUNCHER,
    currentLocalisation().strings,
  );
  if (change === null) return { change, switchIcon: false };
  const answer = await confirm(change.warning);
  return answer === "dismiss" ? null : { change, switchIcon: answer === "action" };
};

/** Keeps [snapshot]'s options, switching the launcher icon too when [answer] says so. */
const keepSnapshot = (snapshot: LookSnapshot, { change, switchIcon }: IconAnswer): void => {
  if (change !== null && switchIcon) setLauncherIcon(change.icon);
  keep(lookStoredSettings(snapshot, keptTheme()));
  if (switchIcon) showThemeIcon(readThemeChoice(keptTheme()));
};
