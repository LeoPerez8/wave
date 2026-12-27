import {
  isSmartRulesId,
  madeForYouLine,
  type MadeForYouId,
  ownSmartRules,
  parseSmartRules,
  sameStoredSmartRules,
  smartRulesSetting,
  storedSmartRules,
  SMART_RULES_IDS,
  type SmartRules,
  type SmartRulesId,
  type StoredSmartRules,
} from "@wave/core";
import { useSyncExternalStore } from "react";

import { useLocalisation } from "@/localisation/localisation";
import { persistedSetting } from "@/lib/persistedSetting";

/** The owner's rules of every editable smart playlist, by id (null: its original rules). */
export type SmartRulesNow = Readonly<Record<SmartRulesId, StoredSmartRules | null>>;

/**
 * The owner's rules for Forgotten favorites, Just arrived and Never played
 * (Core's `smartRules.ts`): one synced setting per playlist, nothing stored
 * while it follows its original rules. A newer Wave's rules are kept as they
 * came, never rewritten here. Free of screens and queries, so Android Auto's
 * service reads them too.
 */
const settings: Readonly<Record<SmartRulesId, ReturnType<typeof setting>>> = {
  "forgotten-favorites": setting("forgotten-favorites"),
  "just-arrived": setting("just-arrived"),
  "never-played": setting("never-played"),
};

function setting(id: SmartRulesId) {
  return persistedSetting<StoredSmartRules | null>({
    key: smartRulesSetting(id),
    synced: true,
    read: parseSmartRules,
    write: (rules) => storedSmartRules(id, rules),
    equals: sameStoredSmartRules,
  });
}

let snapshot: SmartRulesNow | null = null;
const listeners = new Set<() => void>();
for (const id of SMART_RULES_IDS) {
  settings[id].subscribe(() => {
    snapshot = null;
    for (const listener of listeners) listener();
  });
}

/**
 * Every editable playlist's rules now: the same object until one changes, so
 * Made for you works its lists out again only then.
 */
export const smartRulesNow = (): SmartRulesNow =>
  (snapshot ??= {
    "forgotten-favorites": settings["forgotten-favorites"].get(),
    "just-arrived": settings["just-arrived"].get(),
    "never-played": settings["never-played"].get(),
  });

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Every editable playlist's rules (`smartRulesNow`); re-renders when one changes. */
export const useSmartRules = (): SmartRulesNow => useSyncExternalStore(subscribe, smartRulesNow);

/** Whether [rules] has a playlist following the owner's rules this Wave reads. */
export const anyOwnSmartRules = (rules: SmartRulesNow): boolean =>
  SMART_RULES_IDS.some((id) => ownSmartRules(id, rules[id])?.kind === "rules");

/** Saves [rules] for [id]: rules equal to the original store nothing. */
export const saveSmartRules = (id: SmartRulesId, rules: SmartRules): void =>
  settings[id].set(ownSmartRules(id, { kind: "rules", rules }));

/** Restore Original: [id] follows Wave's own rules again. */
export const restoreSmartRules = (id: SmartRulesId): void => settings[id].set(null);

/** Each Home card describes the same criteria as the opened playlist, including edits. */
export function useSmartCaption() {
  const rules = useSmartRules();
  const { strings } = useLocalisation();
  return (id: MadeForYouId) =>
    madeForYouLine(id, strings, Date.now(), isSmartRulesId(id) ? rules[id] : null);
}
