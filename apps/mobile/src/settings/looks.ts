import {
  checkedLook,
  communityLookId,
  lookIconSwitch,
  lookPublishOffer,
  lookSaveOffer,
  publishedLooks,
  lookSnapshot,
  lookStoredSettings,
  LOOKS_PUBLISHED_MAX,
  readLookRows,
  readLookSnapshot,
  readThemeChoice,
  updatedLook,
  writeLookRows,
  writeLookSnapshot,
  type LookPublishOffer,
  type LookRow,
  type LookSaveOffer,
  type StoredAppearance,
  type SyncLook,
} from "@wave/core";
import type { SyncLooks } from "@wave/client/sync/syncCycle";
import { useSyncExternalStore } from "react";

import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import {
  applySyncedSetting,
  persistedSetting,
  stampSyncedSetting,
  syncedSettingValue,
} from "@/lib/persistedSetting";

// Each setting a Look holds registers itself on import; applying a Look writes through them.
import { useAppearance } from "./appearance";
import { useGlassSettings } from "./glass";
import { usePageGradient } from "./pageGradient";
import { getLauncherIcon, LAUNCHER, setLauncherIcon, showLauncherIcon } from "./launcherIcon";
import { LOOKS_KEY, lookChanged } from "./lookChanges";
import { useThemeState, type Confirm } from "./theme";

export { onLookChange } from "./lookChanges";

/** The synced settings a Look holds, by its field. The launcher icon is this phone's own. */
const KEYS = {
  appearance: "settings.appearance",
  theme: "settings.theme",
  pageGradient: "settings.pageGradient",
  glass: "settings.glass",
} as const satisfies Record<Exclude<keyof StoredAppearance, "icon">, string>;

const FIELDS = Object.keys(KEYS) as (keyof typeof KEYS)[];

/** The Appearance as it is stored now. */
const currentAppearance = (): StoredAppearance => {
  const theme = syncedSettingValue(KEYS.theme);
  return {
    appearance: syncedSettingValue(KEYS.appearance),
    theme,
    pageGradient: syncedSettingValue(KEYS.pageGradient),
    glass: syncedSettingValue(KEYS.glass),
    icon: getLauncherIcon(readThemeChoice(theme)).id,
  };
};

/**
 * Writes each synced option given through its own setting, so the app,
 * the launch splash and the notification follow as they do from Settings.
 * [kept] also tells the Wave account, as a change made in Settings does.
 */
const write = (stored: Partial<StoredAppearance>, kept: boolean): void => {
  for (const field of FIELDS) {
    const value = stored[field];
    if (value === undefined) continue;
    applySyncedSetting(KEYS[field], value);
    if (kept) stampSyncedSetting(KEYS[field]);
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
        if (preview.get()?.look.id === row.id) cancelLookPreview();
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
export const useLooks = rows.useValue;

/** The saved Looks, in the order saved. */
export const lookRows = rows.get;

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

const communityApplied = new Set<(id: string) => void>();

/**
 * Calls [listener] with a community Look's gallery id each time Apply keeps one (never on a
 * preview or Cancel), so the apply is recorded for Popular. Gives the unsubscribe.
 */
export const onCommunityLookApplied = (listener: (id: string) => void): (() => void) => {
  communityApplied.add(listener);
  return () => communityApplied.delete(listener);
};

/** What Save offers now: a new Look, or Update / Save as New after the applied Look changed. */
export const saveOffer = (): LookSaveOffer =>
  lookSaveOffer(applied.get(), rows.get(), currentAppearance(), currentLocalisation().strings);

/** The id of the Look carrying the check, or null. */
export const checkedLookId = (): string | null =>
  checkedLook(applied.get(), checkable(), currentAppearance());

/** The Look carrying the check; re-renders when a Look or any Appearance option changes. */
export const useCheckedLookId = (): string | null => {
  useLooks();
  applied.useValue();
  appliedCommunity.useValue();
  useAppearance();
  useThemeState();
  usePageGradient();
  useGlassSettings();
  return checkedLookId();
};

/** Whether the note that a published Look shows the account's Google name and photo was shown. */
const noticeSeen = persistedSetting<boolean>({
  key: "looks.publishNoticeSeen",
  read: (stored) => stored === "seen",
  write: (shown) => (shown ? "seen" : null),
});

/** What Publish does for the Look [id] now (Core's `lookPublishOffer`). */
export const publishOffer = (id: string, signedIn: boolean): LookPublishOffer =>
  lookPublishOffer(
    rows.get(),
    id,
    { signedIn, noticeSeen: noticeSeen.get() },
    currentLocalisation().strings,
  );

/** The note before the first publish was shown and accepted: it doesn't show again. */
export const publishNoticeSeen = (): void => noticeSeen.set(true);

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

/** Deletes a saved Look; one being previewed is cancelled first. */
export const deleteLook = (id: string): void => {
  if (preview.get()?.look.id === id) cancelLookPreview();
  rows.set(rows.get().filter((look) => look.id !== id));
  if (applied.get() === id) applied.set(null);
};

/** The Look shown across the app before Apply or Cancel, and the Appearance from before it. */
interface Preview {
  readonly look: LookRow;
  readonly before: StoredAppearance;
}

const preview = (() => {
  let current: Preview | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next: Preview | null) => {
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
})();

/** The Look being previewed, or null; re-renders when that changes. */
export const usePreviewedLook = (): LookRow | null =>
  useSyncExternalStore(preview.subscribe, () => preview.get()?.look ?? null);

/**
 * Shows [look] across the app without keeping it: its options apply, but the
 * Wave account isn't told and the launcher icon waits for Apply. Tapping
 * another Look while one is previewed swaps it; Cancel still goes back to the
 * Appearance from before the first.
 */
export const previewLook = (look: LookRow): void => {
  const before = preview.get()?.before ?? currentAppearance();
  preview.set({ look, before });
  write(lookStoredSettings(readLookSnapshot(look.snapshot)), false);
};

/** Puts back exactly the Appearance from before the preview. */
export const cancelLookPreview = (): void => {
  const shown = preview.get();
  if (shown === null) return;
  preview.set(null);
  write(shown.before, false);
};

/**
 * Keeps the previewed Look. When its app icon differs from this phone's, the
 * launcher icon warning asks first: Yes switches the icon too, No keeps the
 * icon and applies the rest, and dismissing it leaves the preview open.
 */
export const applyLook = async (confirm: Confirm): Promise<void> => {
  const shown = preview.get();
  if (shown === null) return;
  const snapshot = readLookSnapshot(shown.look.snapshot);
  const change = lookIconSwitch(
    getLauncherIcon(readThemeChoice(syncedSettingValue(KEYS.theme))),
    snapshot,
    LAUNCHER,
    currentLocalisation().strings,
  );
  const answer = change === null ? "alternative" : await confirm(change.warning);
  if (answer === "dismiss" || preview.get() !== shown) return;
  preview.set(null);
  if (change !== null && answer === "action") {
    setLauncherIcon(change.icon);
    showLauncherIcon(change.icon);
  }
  write(lookStoredSettings(snapshot), true);
  const community = communityLookId(shown.look.id);
  appliedCommunity.set(community === null ? null : shown.look);
  applied.set(shown.look.id);
  if (community !== null) for (const listener of communityApplied) listener(community);
};
