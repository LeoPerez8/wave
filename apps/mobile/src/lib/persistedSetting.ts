import { pendingWriteDelay } from "@wave/core";
import { Storage } from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

/** A setting kept in the key-value store, readable from React and from plain code. */
export interface PersistedSetting<A> {
  /** The current value (read from storage the first time it's asked for). */
  readonly get: () => A;
  /** Saves `value` and tells every reader; a value equal to the current one does nothing. */
  readonly set: (value: A) => void;
  /** The current value; re-renders when it changes. */
  readonly useValue: () => A;
}

export interface PersistedSettingOptions<A> {
  readonly key: string;
  /** The value from what's stored (null when nothing is); Core's readers fall back to defaults. */
  readonly read: (stored: string | null) => A;
  /**
   * With `synced`: the value from what the Wave account pulled, given the
   * current one, for a value an older Wave pushes without some of its fields.
   * Absent: `read`.
   */
  readonly readPulled?: (stored: string | null, current: A) => A;
  /** What to store; null removes the key. */
  readonly write: (value: A) => string | null;
  readonly equals?: (a: A, b: A) => boolean;
  /** Waits this long after the last change before writing, so a dragged slider doesn't hit storage every frame. */
  readonly persistDelayMs?: number;
  /**
   * With `persistDelayMs`: a change waits at most this long however many
   * follow it, so a steady stream (an import's answers) is still kept every
   * so often (Core's `pendingWriteDelay`). Absent: each change puts it off.
   */
  readonly persistMaxDelayMs?: number;
  /**
   * Writes on a later turn, through the store's asynchronous write: a large
   * value (Home's saved mixes) is neither stringified nor written on the
   * turn that changed it, and changes in one turn are written once (#1582).
   * Readers see the value at once, as always.
   */
  readonly asyncWrite?: boolean;
  /** Runs with the first value read and with every change (e.g. to apply it). */
  readonly onValue?: (value: A) => void;
  /**
   * A preference the Wave account keeps (docs/spec.md, "Wave account and
   * sync"): every change is told to `onSyncedSettingChange`'s listener, and
   * the account reads and applies it by key (`syncedSettingValue`,
   * `applySyncedSetting`).
   */
  readonly synced?: boolean;
  /**
   * Runs with every value pulled from the Wave account (`applySyncedSetting`),
   * changed or not, before it's saved: for a synced setting whose value also
   * lives elsewhere and takes more than `onValue` to follow (Download in best
   * quality's native switch).
   */
  readonly onApplied?: (value: A) => void;
}

let syncedChange: ((key: string) => void) | null = null;

/**
 * Tells [listener] the key of every synced setting (`synced`) the owner
 * changes, as it changes: the Library store stamps it for the Wave account.
 */
export const onSyncedSettingChange = (listener: (key: string) => void): void => {
  syncedChange = listener;
};

let beforeSyncedChange: ((key: string) => void) | null = null;

/**
 * Calls [listener] with a synced setting's key just before the owner changes it here, ahead
 * of anything the change does: a Look's preview keeps the Look first, so the change lands on
 * it (#1839). One listener; a later call replaces it.
 */
export const onBeforeSyncedSettingChange = (listener: (key: string) => void): void => {
  beforeSyncedChange = listener;
};

/** A synced setting as the Wave account reads and writes it: what's stored for it. */
interface SyncedSetting {
  readonly stored: () => string | null;
  readonly apply: (stored: string | null) => void;
  readonly preview: (stored: string | null | undefined) => void;
}

/** Every synced setting made so far, by key. */
const syncedSettings = new Map<string, SyncedSetting>();

/**
 * What the key-value store holds for the synced setting [key] (null: nothing,
 * its default), as the Wave account keeps it: the value being written too.
 */
export const syncedSettingValue = (key: string): string | null =>
  syncedSettings.get(key)?.stored() ?? Storage.getItemSync(key);

/**
 * Applies a synced setting's value from the Wave account ([stored], as the
 * key-value store holds it): saved and shown at once, as a change in Settings
 * is, but not told to `onSyncedSettingChange`'s listener, as it wasn't made
 * here. False when no setting has [key] (one a newer Wave syncs).
 */
export const applySyncedSetting = (key: string, stored: string | null): boolean => {
  const setting = syncedSettings.get(key);
  setting?.apply(stored);
  return setting !== undefined;
};

/**
 * Keeps [stored] for the synced setting [key] as a change made here, told to the Wave account even
 * when it's the value kept already, so the choice still beats an older one from another phone.
 * Unlike the setting's `set`, it changes the kept value under a preview, which goes on: a Look
 * applying, and Undo.
 */
export const keepSyncedSetting = (key: string, stored: string | null): void => {
  applySyncedSetting(key, stored);
  syncedChange?.(key);
};

/**
 * Shows [stored] for the synced setting [key] across the app without keeping
 * it (a Look's preview): readers get it, but nothing is written, the Wave
 * account pushes and pulls the kept value underneath, and Wave opens in the
 * kept value if killed. Undefined ends it and shows the kept value again, as it
 * is then. A change made here ends it too.
 */
export const previewSyncedSetting = (key: string, stored: string | null | undefined): void =>
  syncedSettings.get(key)?.preview(stored);

/** Equality for settings stored as flat records: every field the same. */
export const sameFields = <A extends object>(a: A, b: A): boolean =>
  (Object.keys(a) as (keyof A)[]).every((field) => Object.is(a[field], b[field]));

/** Writes waiting for their delay, run at once when Wave leaves the foreground. */
const pendingWrites = new Set<() => void>();
let flushOnLeave: { remove: () => void } | null = null;

const followLeaving = (): void => {
  // Wave in the background may be killed without a word: what waits is written now.
  flushOnLeave ??= AppState.addEventListener("change", (state) => {
    // Each write takes itself out, which a Set's iteration allows.
    if (state !== "active") for (const persist of pendingWrites) persist();
  });
};

export function persistedSetting<A>({
  key,
  read,
  readPulled = read,
  write,
  equals = Object.is,
  persistDelayMs,
  persistMaxDelayMs,
  asyncWrite = false,
  onValue,
  synced = false,
  onApplied,
}: PersistedSettingOptions<A>): PersistedSetting<A> & {
  /** Calls [listener] after each change; gives the function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Writes a change still waiting for its delay now; resolves once storage has every change. */
  readonly flush: () => Promise<void>;
} {
  let loaded = false;
  /** The kept value: what's stored, pushed and pulled. */
  let current: A;
  /** What a preview shows instead of it (`previewSyncedSetting`), never stored. */
  let shown: { readonly value: A } | null = null;
  let pending: ReturnType<typeof setTimeout> | undefined;
  /** When the first change not yet written was made. */
  let firstChangeAt = 0;
  /** The asynchronous writes under way (`asyncWrite`), in order. */
  let writing: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const get = (): A => {
    if (!loaded) {
      current = read(Storage.getItemSync(key));
      loaded = true;
      onValue?.(current);
    }
    return current;
  };

  /** What readers see: the preview's value while there is one, else the kept value. */
  const visible = (): A => (shown === null ? get() : shown.value);

  const tell = (): void => {
    for (const listener of listeners) listener();
  };

  const persist = (): void => {
    if (pending !== undefined) clearTimeout(pending);
    pending = undefined;
    pendingWrites.delete(persist);
    const stored = write(current);
    if (!asyncWrite) {
      if (stored === null) Storage.removeItemSync(key);
      else Storage.setItemSync(key, stored);
      return;
    }
    // One after another, so a later value is never overwritten by an earlier one.
    writing = writing
      .then(() => (stored === null ? Storage.removeItem(key) : Storage.setItem(key, stored)))
      .catch(() => {});
  };

  const change = (value: A, here: boolean): void => {
    // Choosing what's already shown changes nothing: a preview stays a preview.
    if (here && equals(value, visible())) return;
    if (synced && here) beforeSyncedChange?.(key);
    // A change made here ends a preview: what's chosen is shown.
    if (here && shown !== null) {
      const previewed = shown.value;
      shown = null;
      if (equals(value, get())) {
        if (!equals(previewed, value)) {
          onValue?.(value);
          tell();
        }
        return;
      }
    }
    if (equals(value, get())) return;
    current = value;
    const now = Date.now();
    if (pending === undefined) firstChangeAt = now;
    else clearTimeout(pending);
    // A value from the Wave account is written at once: no drag to wait out.
    const delayMs = persistDelayMs ?? (asyncWrite ? 0 : undefined);
    if (delayMs === undefined || !here) persist();
    else {
      pending = setTimeout(
        persist,
        pendingWriteDelay(
          { firstChangeAt, now },
          persistMaxDelayMs === undefined
            ? { delayMs }
            : { delayMs, maxDelayMs: persistMaxDelayMs },
        ),
      );
      pendingWrites.add(persist);
      followLeaving();
    }
    if (synced && here) syncedChange?.(key);
    // Under a preview, the kept value changes unseen until it ends.
    if (shown !== null) return;
    onValue?.(value);
    tell();
  };

  const set = (value: A): void => change(value, true);

  if (synced) {
    syncedSettings.set(key, {
      stored: () => write(get()),
      apply: (stored) => {
        const value = readPulled(stored, get());
        onApplied?.(value);
        change(value, false);
      },
      preview: (stored) => {
        const before = visible();
        shown = stored === undefined ? null : { value: readPulled(stored, get()) };
        const after = visible();
        if (equals(after, before)) return;
        onValue?.(after);
        tell();
      },
    });
  }

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const flush = async (): Promise<void> => {
    if (pending !== undefined) persist();
    await writing;
  };

  return {
    get: visible,
    set,
    subscribe,
    flush,
    useValue: () => useSyncExternalStore(subscribe, visible),
  };
}
