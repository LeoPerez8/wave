import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  DEFAULT_THEME_CHOICE,
  chooseCustomInk,
  chooseThemeSwatch,
  readThemeChoice,
  saveInk,
  type LaunchTheme,
} from "@wave/core";

import { compile } from "../perf/reactCompilerBuilds.ts";
import { countingReanimated } from "../perf/renderHarness.ts";

// Exercise the actual settings and persistence. Only Android, SQLite KV and
// Uniwind are replaced at their platform boundaries.
let fixtureId = 0;
/**
 * Loads the settings on a phone holding `stored`. `launchThemeSaved`: an
 * earlier Wave ran here and saved its launch theme natively (an update).
 * `appliedAlias`: the launcher alias an earlier Wave last left on.
 */
const loadLooks = async (
  stored: Record<string, string> = {},
  {
    launchThemeSaved = false,
    appliedAlias = null,
    animations = 1,
  }: { launchThemeSaved?: boolean; appliedAlias?: string | null; animations?: number } = {},
) => {
  const id = ++fixtureId;
  const boundary = `data:text/javascript,${encodeURIComponent(`
    export const fixture = ${id};
    const kept = new Map(Object.entries(${JSON.stringify(stored)}));
    export const Storage = {
      getItemSync: key => kept.get(key) ?? null,
      setItemSync: (key, value) => kept.set(key, value),
      removeItemSync: key => kept.delete(key),
    };
    export const device = { alias: null, recents: undefined, launch: null, css: {}, reveals: [] };
    export const Uniwind = {
      setTheme: () => {},
      updateCSSVariables: (mode, values) => { device.css[mode] = values; },
    };
    export const WaveNative = {
      setAppearance: async () => {},
      setLauncherIcon: async alias => { device.alias = alias; },
      setRecentsIcon: async alias => { device.recents = alias; },
      setLaunchTheme: async theme => { device.launch = theme; },
      revealThemeAt: async (x, y) => { device.reveals.push(["point", x, y, accent()]); return true; },
      revealThemeFromCard: async (card, opening) => {
        device.reveals.push([opening ? "open" : "close", ...card, accent()]);
        return true;
      },
      playThemeReveal: async () => { device.reveals.push(["play"]); },
      hasLaunchTheme: () => ${launchThemeSaved},
      appliedLauncherAlias: () => ${JSON.stringify(appliedAlias)},
    };
    /** The accent on screen as a frame is taken: always the one from before the change. */
    const accent = () => device.css.dark?.["--color-accent"];
    export const motionDuration = ms => ms * ${animations};
    export const Dimensions = { get: () => ({ width: 384, height: 832 }) };
    export const phoneLanguages = () => [];
    export const subscribePhoneLanguages = () => () => {};
    export const WavePlayer = { setNotificationAccent: async () => {} };
    export const AppState = { addEventListener: () => ({ remove: () => {} }) };
    export const useColorScheme = () => "dark";
    export const showError = async () => {};
  `)}`;
  const src = new URL("../", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "react-native-reanimated")
        return { url: countingReanimated, shortCircuit: true };
      if (
        [
          "uniwind",
          "react-native",
          "expo-sqlite/kv-store",
          "@/native/waveNative",
          "@/native/wavePlayer",
          "@/overlay/alert",
          "@/motion/motionDuration",
        ].includes(specifier)
      )
        return { url: boundary, shortCircuit: true };
      if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), src).href;
      if (specifier.startsWith(".") || specifier.startsWith("file:")) {
        const url = new URL(specifier, context.parentURL);
        if (url.href.startsWith(src.href)) {
          if (!url.pathname.endsWith(".ts") && existsSync(new URL(`${url.pathname}.ts`, url)))
            url.pathname += ".ts";
          url.search = `fixture=${id}`;
          return nextResolve(url.href, context);
        }
      }
      return nextResolve(specifier, context);
    },
    // The Looks as a release has them: the React Compiler can freeze what their hooks read.
    load(url, context, nextLoad) {
      if (!url.startsWith(new URL("./looks.ts", import.meta.url).href))
        return nextLoad(url, context);
      return {
        format: "module-typescript",
        source: compile(fileURLToPath(new URL("./looks.ts", import.meta.url)), true),
        shortCircuit: true,
      };
    },
  });
  try {
    const looks = (await import(`./looks.ts?fixture=${id}`)) as typeof import("./looks.ts");
    const { onLookChange } = (await import(
      `./lookChanges.ts?fixture=${id}`
    )) as typeof import("./lookChanges.ts");
    const settings = (await import(
      `../lib/persistedSetting.ts?fixture=${id}`
    )) as typeof import("../lib/persistedSetting.ts");
    const { device, Storage } = (await import(boundary)) as {
      device: {
        alias: string;
        /** The alias Recents was last given; null for the manifest's icon, undefined before any. */
        recents: string | null | undefined;
        launch: LaunchTheme;
        css: Record<string, Record<string, string>>;
        reveals: (string | number | undefined)[][];
      };
      Storage: {
        getItemSync: (key: string) => string | null;
        setItemSync: (key: string, value: string) => void;
      };
    };
    const toast = (await import(
      `../overlay/toast.ts?fixture=${id}`
    )) as typeof import("../overlay/toast.ts");
    const glass = (await import(`./glass.ts?fixture=${id}`)) as typeof import("./glass.ts");
    const appearance = (await import(
      `./appearance.ts?fixture=${id}`
    )) as typeof import("./appearance.ts");
    const colours = (await import(
      `./pageGradient.ts?fixture=${id}`
    )) as typeof import("./pageGradient.ts");
    const { rememberThemeRevealOrigin: touch } = (await import(
      `./themeReveal.ts?fixture=${id}`
    )) as typeof import("./themeReveal.ts");
    return {
      touch,
      looks,
      onLookChange,
      colours,
      settings,
      device,
      Storage,
      toast,
      glass,
      appearance,
    };
  } finally {
    hooks.deregister();
  }
};

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The id of the Look carrying the check, as the Looks screens read it (`useCheckedLookId`). */
const checkedLookId = (looks: typeof import("./looks.ts")): string | null => {
  let checked: string | null = null;
  const Probe = () => {
    checked = looks.useCheckedLookId();
    return null;
  };
  let shown: ReactTestRenderer | undefined;
  act(() => {
    shown = create(createElement(Probe));
  });
  act(() => shown?.unmount());
  return checked;
};

/** A tuned phone: Dark, a slate ground with a pink primary, Primary colour at the top, heavy glass. */
const TUNED = {
  "settings.appearance": "dark",
  "settings.theme": JSON.stringify(
    chooseCustomInk(chooseThemeSwatch(DEFAULT_THEME_CHOICE, "dark", "slate"), "primary", "#f08cb0"),
  ),
  "settings.pageGradient": "primary",
  "settings.nowPlayingColours": "on",
  "settings.glass": JSON.stringify({ blur: 48, refraction: 0, tint: 50, rim: true, rimLevel: 200 }),
};

const KEYS = Object.keys(TUNED) as (keyof typeof TUNED)[];

test("the player keeps its old background once, even when the page tint changes before playback", async () => {
  for (const [page, expected] of [
    ["off", "off"],
    ["on", "on"],
    ["primary", "on"],
  ] as const) {
    const phone = await loadLooks(page === "off" ? {} : { "settings.pageGradient": page });
    phone.colours.setPageGradient(page === "off" ? "cover" : "off");
    assert.equal(phone.Storage.getItemSync("settings.nowPlayingColours"), expected);
    assert.equal(phone.colours.inheritedPlayerColours.cursor(), "0");
    phone.colours.inheritedPlayerColours.advance("45");
    const reopened = await loadLooks({
      "settings.pageGradient": page === "off" ? "on" : "off",
      "settings.nowPlayingColours": expected,
      "settings.nowPlayingColours.inherited": phone.colours.inheritedPlayerColours.cursor()!,
    });
    assert.equal(reopened.settings.syncedSettingValue("settings.nowPlayingColours"), expected);
    assert.equal(reopened.colours.inheritedPlayerColours.cursor(), "45");
    reopened.settings.applySyncedSetting("settings.nowPlayingColours", expected);
    assert.equal(reopened.colours.inheritedPlayerColours.cursor(), null);
  }
});

test("Now Playing cover colours and all three page tints change and sync independently", async () => {
  const { colours, settings, Storage } = await loadLooks();
  const stamped: string[] = [];
  settings.onSyncedSettingChange((key) => stamped.push(key));
  for (const [mode, stored] of [
    ["off", null],
    ["cover", "on"],
    ["custom", "primary"],
  ] as const) {
    colours.setPageGradient(mode);
    assert.equal(settings.syncedSettingValue("settings.nowPlayingColours"), "off");
    stamped.length = 0;
    colours.setNowPlayingColours(true);
    assert.equal(colours.inheritedPlayerColours.cursor(), null);
    assert.deepEqual(stamped, ["settings.nowPlayingColours"]);
    assert.equal(Storage.getItemSync("settings.nowPlayingColours"), "on");
    assert.equal(settings.syncedSettingValue("settings.pageGradient"), stored);
    settings.applySyncedSetting("settings.nowPlayingColours", "off");
    assert.equal(Storage.getItemSync("settings.nowPlayingColours"), "off");
    assert.equal(settings.syncedSettingValue("settings.pageGradient"), stored);
    assert.deepEqual(stamped, ["settings.nowPlayingColours"]);
  }
});

const unexpected = async (): Promise<never> => {
  throw new Error("The icon is the same: Apply must not ask");
};

/**
 * A Look saved on a tuned phone, and another phone as shipped (holding
 * [stored]) to apply it on, which holds the Look too, as a synced one would be.
 */
const savedTunedLook = async (
  stored: Record<string, string> = {},
  options: Parameters<typeof loadLooks>[1] = {},
) => {
  const tuned = await loadLooks(TUNED);
  const look = tuned.looks.saveLook("Night");
  return { ...(await loadLooks({ ...stored, looks: JSON.stringify([look]) }, options)), look };
};

const CARD = { left: 24, top: 390, right: 136, bottom: 550, radius: 16 };
const RECT = [24, 390, 136, 550, 16];
/** The old frame's copy came back, so the colours change. */
const held = () => new Promise((resolve) => setImmediate(resolve));
const committed = () => new Promise((resolve) => setTimeout(resolve, 40));

test("a tapped Look grows out of its card before its colours land, and Cancel puts it back there", async () => {
  const { looks, device, look } = await savedTunedLook();
  const before = device.css.dark?.["--color-accent"];
  looks.previewLook(look, { card: () => CARD });
  assert.deepEqual(device.reveals, [["open", ...RECT, before]]);
  assert.equal(device.css.dark?.["--color-accent"], before, "the old frame is taken first");
  await held();
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  await committed();
  assert.deepEqual(device.reveals.at(-1), ["play"]);
  device.reveals.length = 0;
  looks.cancelLookPreview();
  assert.deepEqual(device.reveals, [["close", ...RECT, "#f08cb0"]]);
  await held();
  assert.equal(device.css.dark?.["--color-accent"], before);
});

test("Cancel right after the tap turns the Look round, and the app ends in the kept colours", async () => {
  const { looks, device, look } = await savedTunedLook();
  const before = device.css.dark?.["--color-accent"];
  looks.previewLook(look, { card: () => CARD });
  looks.cancelLookPreview();
  assert.deepEqual(
    device.reveals.map(([kind]) => kind),
    ["open", "close"],
  );
  await held();
  assert.equal(device.css.dark?.["--color-accent"], before);
});

test("with its card out of reach Cancel spreads from the finger, and Apply moves nothing", async () => {
  const { looks, device, look, touch } = await savedTunedLook();
  let card: typeof CARD | undefined = CARD;
  looks.previewLook(look, { card: () => card });
  await held();
  card = undefined;
  device.reveals.length = 0;
  touch(300, 700);
  looks.cancelLookPreview();
  assert.deepEqual(device.reveals, [["point", 300, 700, "#f08cb0"]]);
  looks.previewLook(look, { card: () => CARD });
  device.reveals.length = 0;
  await looks.applyLook(async () => "alternative");
  assert.deepEqual(
    device.reveals.filter(([kind]) => kind !== "play"),
    [],
  );
});

test("with Remove animations a Look's colours are simply there", async () => {
  const { looks, device, look } = await savedTunedLook({}, { animations: 0 });
  looks.previewLook(look, { card: () => CARD });
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  looks.cancelLookPreview();
  await committed();
  assert.deepEqual(device.reveals, []);
});

test("Light and Dark spread from the finger, and choosing the one shown does nothing", async () => {
  const { appearance, device, touch } = await loadLooks();
  touch(40, 200);
  appearance.setAppearance("light");
  assert.deepEqual(device.reveals[0]?.slice(0, 3), ["point", 40, 200]);
  device.reveals.length = 0;
  touch(40, 200);
  appearance.setAppearance("light");
  assert.deepEqual(
    device.reveals.filter(([kind]) => kind !== "play"),
    [],
  );
});

test("previewing a Look shows it without syncing it, and Cancel restores exactly what was there", async () => {
  const phone = await loadLooks();
  // What each setting holds, as it writes it (a default it never wrote reads the same).
  const held = () => [
    ...KEYS.map(phone.settings.syncedSettingValue),
    phone.Storage.getItemSync("settings.launcherIcon"),
  ];
  const before = held();
  const stamped: string[] = [];
  phone.settings.onSyncedSettingChange((key) => stamped.push(key));
  const { look } = await savedTunedLook();
  phone.looks.previewLook(look);
  assert.equal(phone.device.css.dark?.["--color-accent"], "#f08cb0");
  phone.looks.cancelLookPreview();
  assert.deepEqual(held(), before);
  assert.deepEqual(stamped, []);
});

test("Apply keeps the previewed Look and tells the Wave account", async () => {
  const { looks, settings, Storage, look } = await savedTunedLook();
  const stamped: string[] = [];
  settings.onSyncedSettingChange((key) => stamped.push(key));
  looks.previewLook(look);
  await looks.applyLook(async () => "alternative");
  for (const key of KEYS)
    if (key !== "settings.theme") assert.equal(Storage.getItemSync(key), TUNED[key]);
  // The Look's colours, with this phone's saved colours (none) in place of the tuned phone's.
  assert.equal(
    Storage.getItemSync("settings.theme"),
    JSON.stringify({ ...JSON.parse(TUNED["settings.theme"]), savedDark: [] }),
  );
  assert.deepEqual(stamped.sort(), [...KEYS].sort());
});

test("a Look shows and applies over this phone's saved colours, which it leaves as they are", async () => {
  const mine = saveInk(saveInk(DEFAULT_THEME_CHOICE, "primary", "#e8c454"), "secondary", "#00e5ff");
  const { looks, device, Storage, look } = await savedTunedLook({
    "settings.theme": JSON.stringify(mine),
  });
  looks.previewLook(look);
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  looks.cancelLookPreview();
  assert.equal(Storage.getItemSync("settings.theme"), JSON.stringify(mine));
  looks.previewLook(look);
  await looks.applyLook(async () => "action");
  const applied = readThemeChoice(Storage.getItemSync("settings.theme"));
  assert.equal(applied.customPrimary, "#f08cb0");
  assert.deepEqual(applied.savedPrimary, ["#e8c454"]);
  assert.deepEqual(applied.savedSecondary, ["#00e5ff"]);
  assert.deepEqual(applied.savedDark, []);
  assert.equal(checkedLookId(looks), look.id);
});

test("a Look with another icon asks first; No applies the rest and keeps the icon", async () => {
  const { looks, Storage, device, look } = await savedTunedLook({
    "settings.launcherIcon": "teal_ember",
  });
  let asked = 0;
  looks.previewLook(look);
  await looks.applyLook(async () => {
    asked += 1;
    return "alternative";
  });
  assert.equal(asked, 1);
  assert.equal(Storage.getItemSync("settings.appearance"), "dark");
  assert.equal(Storage.getItemSync("settings.launcherIcon"), "teal_ember");
  assert.equal(device.alias, "LauncherIcon_teal_ember");
});

test("Yes switches the icon too", async () => {
  const { looks, Storage, device, look } = await savedTunedLook({
    "settings.launcherIcon": "teal_ember",
  });
  const icon = JSON.parse(look.snapshot).icon as string;
  looks.previewLook(look);
  await looks.applyLook(async () => "action");
  assert.equal(Storage.getItemSync("settings.launcherIcon"), icon);
  assert.equal(device.alias, `LauncherIcon_${icon}`);
});

test("the same icon applies without asking, and dismissing the prompt keeps the preview open", async () => {
  const tuned = await loadLooks(TUNED);
  const same = { ...tuned, look: tuned.looks.saveLook("Night") };
  same.looks.previewLook(same.look);
  await same.looks.applyLook(unexpected);
  assert.equal(same.Storage.getItemSync("settings.pageGradient"), "primary");

  const other = await savedTunedLook({ "settings.launcherIcon": "teal_ember" });
  other.looks.previewLook(other.look);
  await other.looks.applyLook(async () => "dismiss");
  other.looks.cancelLookPreview();
  assert.equal(other.Storage.getItemSync("settings.appearance"), null);
});

test("Looks are kept on this phone in the rows the account will sync, and Delete removes one", async () => {
  const { looks, Storage } = await loadLooks(TUNED);
  const look = looks.saveLook("Night");
  const second = looks.saveLook("Day");
  const rows = JSON.parse(Storage.getItemSync("looks")!) as { id: string; name: string }[];
  assert.deepEqual(
    rows.map((row) => row.name),
    ["Night", "Day"],
  );
  assert.deepEqual(Object.keys(rows[0]!).sort(), [
    "id",
    "name",
    "published",
    "snapshot",
    "updatedAt",
  ]);
  looks.deleteLook(look.id);
  assert.deepEqual(
    (JSON.parse(Storage.getItemSync("looks")!) as { id: string }[]).map((row) => row.id),
    [second.id],
  );
});

test("after changing an applied Look, Save offers Update, which keeps its id and name", async () => {
  const { looks, settings, look } = await savedTunedLook();
  assert.equal(looks.saveOffer().kind, "new");
  looks.previewLook(look);
  await looks.applyLook(async () => "action");
  assert.equal(looks.saveOffer().kind, "new");
  settings.applySyncedSetting("settings.pageGradient", null);
  const offer = looks.saveOffer();
  assert.ok(offer.kind === "updateOrNew");
  assert.equal(offer.look.id, look.id);
  looks.updateLook(look.id);
  const row = looks.syncedLooks.look(look.id);
  assert.equal(row?.name, "Night");
  assert.notEqual(row?.snapshot, look.snapshot);
  assert.equal(looks.saveOffer().kind, "new");
  assert.equal(checkedLookId(looks), look.id);
});

test("the check follows the applied Look while the Appearance matches it", async () => {
  const { looks, settings, look } = await savedTunedLook();
  assert.equal(checkedLookId(looks), null);
  looks.previewLook(look);
  assert.equal(checkedLookId(looks), null);
  await looks.applyLook(async () => "action");
  assert.equal(checkedLookId(looks), look.id);
  settings.applySyncedSetting("settings.appearance", "light");
  assert.equal(checkedLookId(looks), null);
  settings.applySyncedSetting("settings.appearance", "dark");
  assert.equal(checkedLookId(looks), look.id);
  looks.deleteLook(look.id);
  assert.equal(checkedLookId(looks), null);
});

test("Save as New checks the new Look", async () => {
  const { looks } = await loadLooks(TUNED);
  const look = looks.saveLook("Night");
  assert.equal(checkedLookId(looks), look.id);
});

test("saving and deleting a Look tells the Wave account, and a Look from the account doesn't", async () => {
  const { looks, onLookChange } = await loadLooks(TUNED);
  const told: [string, boolean][] = [];
  onLookChange((id, deleted) => told.push([id, deleted]));
  const night = looks.saveLook("Night");
  looks.deleteLook(night.id);
  assert.deepEqual(told, [
    [night.id, false],
    [night.id, true],
  ]);

  const pulled = {
    id: "look-from-b",
    changedAt: 5,
    phoneId: "b",
    deleted: false as const,
    name: "Day",
    snapshot: '{"appearance":"light"}',
    published: false,
    updatedAt: 5,
  };
  looks.syncedLooks.apply([pulled]);
  assert.deepEqual(looks.syncedLooks.look("look-from-b"), {
    name: "Day",
    snapshot: '{"appearance":"light"}',
    published: false,
    updatedAt: 5,
  });
  looks.syncedLooks.apply([{ ...pulled, name: "Dawn", changedAt: 6 }]);
  assert.equal(looks.syncedLooks.look("look-from-b")?.name, "Dawn");
  looks.syncedLooks.apply([{ id: "look-from-b", changedAt: 7, phoneId: "b", deleted: true }]);
  assert.equal(looks.syncedLooks.look("look-from-b"), null);
  assert.deepEqual(told.length, 2);
});

test("a Look being previewed that the account deletes is cancelled first", async () => {
  const { looks, device, look } = await savedTunedLook();
  looks.syncedLooks.apply([
    { ...JSON.parse(JSON.stringify(look)), changedAt: 1, phoneId: "b", deleted: false },
  ]);
  looks.previewLook(look);
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  looks.syncedLooks.apply([{ id: look.id, changedAt: 2, phoneId: "b", deleted: true }]);
  assert.notEqual(device.css.dark?.["--color-accent"], "#f08cb0");
  assert.deepEqual(looks.syncedLooks.look(look.id), null);
});

test("publishing and unpublishing a Look changes only its published, and tells the Wave account", async () => {
  const { looks, onLookChange } = await loadLooks(TUNED);
  const told: [string, boolean][] = [];
  onLookChange((id, deleted) => told.push([id, deleted]));
  const night = looks.saveLook("Night");
  looks.setLookPublished(night.id, true);
  const { id: _, ...saved } = night;
  assert.deepEqual(looks.syncedLooks.look(night.id), { ...saved, published: true });
  looks.setLookPublished(night.id, false);
  assert.equal(looks.syncedLooks.look(night.id)?.published, false);
  assert.deepEqual(told, [
    [night.id, false],
    [night.id, false],
    [night.id, false],
  ]);
});

test("Publish shows the sheet every time, and the note an older Wave remembered goes", async () => {
  const { looks, Storage } = await loadLooks({ ...TUNED, "looks.publishNoticeSeen": "seen" });
  assert.equal(Storage.getItemSync("looks.publishNoticeSeen"), null);
  const night = looks.saveLook("Night");
  const offer = (signedIn: boolean) => looks.publishOffer(night.id, signedIn);
  assert.equal(offer(false).kind, "signIn");
  const sheet = offer(true);
  assert.equal(sheet.kind === "sheet" && sheet.line, "0 of 20 published");
  looks.setLookPublished(night.id, true);
  assert.equal(offer(true).kind, "unpublish");
});

test("renaming a Look keeps its options and tells the Wave account", async () => {
  const { looks, onLookChange } = await loadLooks(TUNED);
  const night = looks.saveLook("Night");
  looks.setLookPublished(night.id, true);
  const told: [string, boolean][] = [];
  onLookChange((id, deleted) => told.push([id, deleted]));
  looks.renameLook(night.id, "Midnight");
  const renamed = looks.syncedLooks.look(night.id);
  assert.equal(renamed?.name, "Midnight");
  assert.equal(renamed?.snapshot, night.snapshot);
  assert.equal(renamed?.published, true);
  assert.deepEqual(told, [[night.id, false]]);
});

test("Undo after Delete puts the Look back where it was, published and applied as it was", async () => {
  const { looks, onLookChange } = await loadLooks(TUNED);
  const night = looks.saveLook("Night");
  const mist = looks.saveLook("Mist");
  looks.setLookPublished(night.id, true);
  const told: [string, boolean][] = [];
  onLookChange((id, deleted) => told.push([id, deleted]));
  const nightGone = looks.deleteLook(night.id);
  assert.ok(nightGone !== null);
  looks.restoreLook(nightGone);
  const { id: _, ...kept } = nightGone.look;
  assert.equal(kept.published, true);
  assert.deepEqual(looks.syncedLooks.look(night.id), kept);
  // Mist, the applied Look, comes back applied.
  assert.equal(checkedLookId(looks), mist.id);
  const mistGone = looks.deleteLook(mist.id);
  assert.ok(mistGone !== null);
  assert.equal(checkedLookId(looks), null);
  looks.restoreLook(mistGone);
  assert.equal(checkedLookId(looks), mist.id);
  assert.deepEqual(told, [
    [night.id, true],
    [night.id, false],
    [mist.id, true],
    [mist.id, false],
  ]);
  assert.equal(looks.deleteLook("gone"), null);
});

test("Save to My Looks keeps an unpublished copy of a community Look, applied nowhere", async () => {
  const { looks } = await loadLooks(TUNED);
  const peach = {
    id: "community:g1",
    name: "Peach",
    snapshot: '{"appearance":"light"}',
    published: false,
    updatedAt: 0,
  };
  const copy = looks.saveLookCopy(peach);
  assert.notEqual(copy.id, peach.id);
  assert.deepEqual(looks.syncedLooks.look(copy.id), {
    name: "Peach",
    snapshot: peach.snapshot,
    published: false,
    updatedAt: copy.updatedAt,
  });
  assert.deepEqual(
    looks.lookMenu(copy.id, true)?.entries.map((entry) => entry.action),
    ["apply", "update", "rename", "publish", "delete"],
  );
});

test("a publish the account refuses past its limit is undone here, and says so", async () => {
  const { looks, onLookChange, toast } = await loadLooks(TUNED);
  const night = looks.saveLook("Night");
  looks.setLookPublished(night.id, true);
  const told: string[] = [];
  onLookChange((id) => told.push(id));
  looks.syncedLooks.publishRefused?.([night.id]);
  assert.equal(looks.syncedLooks.look(night.id)?.published, false);
  assert.deepEqual(told, [night.id]);
  assert.match(toast.currentToast.get()?.text ?? "", /20 published Looks/);
});

/** A community Look as the gallery lists it, holding the tuned phone's Appearance. */
const tunedCommunityLook = async () => {
  const tuned = await loadLooks(TUNED);
  const { snapshot } = tuned.looks.saveLook("Night");
  return {
    id: "5f0c1a2b3c4d5e6f708192a3b4c5d6e7",
    name: "Night",
    snapshot,
    author: { name: "Ana Lima", photoUrl: null },
  };
};

const contrastingLook = async () => {
  const { communityLookRow } = await import("@wave/core");
  const gallery = await tunedCommunityLook();
  const theme = chooseCustomInk(
    chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#000000"),
    "secondary",
    "#004bc0",
  );
  return communityLookRow({
    ...gallery,
    snapshot: JSON.stringify({ theme, icon: "vivid89_teal" }),
  });
};

test("community icon follows the Look's colours even when the phone already shows the author's icon", async () => {
  const row = await contrastingLook();
  const { looks, device, Storage } = await loadLooks({ "settings.launcherIcon": "vivid89_teal" });
  await looks.applyLookFromMenu(row, "Ana", async () => "action");
  assert.equal(device.alias, "LauncherIcon_ink858585_ink4488ee");
  assert.equal(Storage.getItemSync("settings.launcherIcon"), "ink858585_ink4488ee");
  assert.equal(checkedLookId(looks), row.id);
});

test("accepting a community icon from preview updates the next cold start", async () => {
  const row = await contrastingLook();
  const { looks, device, Storage } = await loadLooks({ "settings.launcherIcon": "teal_ember" });
  looks.previewLook(row);
  await looks.applyLook(async () => "action");
  const again = await loadLooks({
    "settings.theme": Storage.getItemSync("settings.theme")!,
    "settings.launcherIcon": Storage.getItemSync("settings.launcherIcon")!,
  });
  assert.equal(device.alias, "LauncherIcon_ink858585_ink4488ee");
  assert.deepEqual(device.launch, again.device.launch);
});

test("declining the community icon keeps this phone's icon and applies the colours", async () => {
  const row = await contrastingLook();
  const { looks, device, Storage } = await loadLooks({ "settings.launcherIcon": "teal_ember" });
  looks.previewLook(row);
  await looks.applyLook(async () => "alternative");
  assert.equal(device.alias, "LauncherIcon_teal_ember");
  assert.equal(Storage.getItemSync("settings.launcherIcon"), "teal_ember");
  assert.equal(readThemeChoice(Storage.getItemSync("settings.theme")).customSecondary, "#004bc0");
});

test("matching colours skip the icon prompt for community and personal Looks", async () => {
  const row = await contrastingLook();
  const { looks, device } = await loadLooks({ "settings.launcherIcon": "ink858585_ink4488ee" });
  await looks.applyLookFromMenu(row, "Ana", unexpected);
  await looks.applyLookFromMenu({ ...row, id: "mine" }, null, unexpected);
  assert.equal(device.alias, "LauncherIcon_ink858585_ink4488ee");
});

test("Yes on a personal Look replaces a previous Look's icon on the launcher and splash", async () => {
  const row = { ...(await contrastingLook()), id: "mine" };
  for (const previous of ["vivid89_teal", "vivid39_vivid119"]) {
    const { looks, device, Storage } = await loadLooks({
      "settings.launcherIcon": previous,
      looks: JSON.stringify([row]),
    });
    looks.previewLook(row);
    await looks.applyLook(async () => "action");
    assert.equal(device.alias, "LauncherIcon_ink858585_ink4488ee");
    assert.equal(checkedLookId(looks), row.id);
    const again = await loadLooks({
      "settings.theme": Storage.getItemSync("settings.theme")!,
      "settings.launcherIcon": Storage.getItemSync("settings.launcherIcon")!,
    });
    assert.equal(again.device.alias, device.alias);
    assert.equal(again.device.launch.dark.primary, "#858585");
    assert.equal(again.device.launch.dark.secondary, "#4488ee");
  }
});

test("No keeps the icon, and Undo Changes offers the personal Look's colours again", async () => {
  const row = { ...(await contrastingLook()), id: "mine" };
  const { looks, device } = await loadLooks({
    "settings.launcherIcon": "teal_ember",
    looks: JSON.stringify([row]),
  });
  await looks.applyLookFromMenu(row, null, async () => "alternative");
  assert.equal(device.alias, "LauncherIcon_teal_ember");
  assert.equal(checkedLookId(looks), null);
  assert.equal(await looks.undoLookChanges(row.id, async () => "action"), true);
  assert.equal(device.alias, "LauncherIcon_ink858585_ink4488ee");
  assert.equal(checkedLookId(looks), row.id);
});

test("an applied community Look carries the check while the Appearance matches it, and Save offers only a new Look", async () => {
  const gallery = await tunedCommunityLook();
  const { looks, settings } = await loadLooks();
  const { communityLookRow } = await import("@wave/core");
  const row = communityLookRow(gallery);
  looks.previewLook(row);
  assert.equal(checkedLookId(looks), null);
  await looks.applyLook(async () => "action");
  assert.equal(checkedLookId(looks), row.id);
  assert.equal(looks.saveOffer().kind, "new");
  settings.applySyncedSetting("settings.appearance", "light");
  assert.equal(checkedLookId(looks), null);
  assert.equal(looks.saveOffer().kind, "new");
  settings.applySyncedSetting("settings.appearance", "dark");
  assert.equal(checkedLookId(looks), row.id);
});

test("a screen showing the check follows it as community Looks are applied", async () => {
  const { communityLookRow } = await import("@wave/core");
  const row = communityLookRow(await tunedCommunityLook());
  const { looks, settings } = await loadLooks();
  let checked: string | null = null;
  const Screen = () => {
    checked = looks.useCheckedLookId();
    return null;
  };
  let shown: ReactTestRenderer | undefined;
  act(() => {
    shown = create(createElement(Screen));
  });
  assert.equal(checked, null);
  await act(() => looks.applyLookFromMenu(row, "Ana", async () => "action"));
  assert.equal(checked, row.id);
  act(() => void settings.applySyncedSetting("settings.appearance", "light"));
  assert.equal(checked, null);
  act(() => shown?.unmount());
});

test("the applied community Look keeps its check after the app restarts, with no gallery loaded", async () => {
  const gallery = await tunedCommunityLook();
  const first = await loadLooks();
  const { communityLookRow } = await import("@wave/core");
  const row = communityLookRow(gallery);
  first.looks.previewLook(row);
  await first.looks.applyLook(async () => "action");
  const kept = Object.fromEntries(
    [...KEYS, "settings.launcherIcon", "looks.applied", "looks.appliedCommunity"].map((key) => [
      key,
      first.Storage.getItemSync(key) ?? "",
    ]),
  );
  const again = await loadLooks(kept);
  assert.equal(checkedLookId(again.looks), row.id);
});

test("Apply on a community Look tells who records applies; a preview, a cancel and one's own Looks don't", async () => {
  const gallery = await tunedCommunityLook();
  const { looks } = await loadLooks();
  const { communityLookRow } = await import("@wave/core");
  const told: string[] = [];
  looks.onCommunityLookApplied((id) => told.push(id));
  looks.previewLook(communityLookRow(gallery));
  looks.cancelLookPreview();
  assert.deepEqual(told, []);
  const own = looks.saveLook("Mine");
  looks.previewLook(own);
  await looks.applyLook(async () => "alternative");
  assert.deepEqual(told, []);
  looks.previewLook(communityLookRow(gallery));
  await looks.applyLook(async () => "alternative");
  assert.deepEqual(told, [gallery.id]);
});

/** What the key-value store holds for each option a Look holds. */
const storedOptions = (Storage: { getItemSync: (key: string) => string | null }) =>
  Object.fromEntries(
    [...KEYS, "settings.launcherIcon"].map((key) => [key, Storage.getItemSync(key)]),
  );

test("a preview never reaches storage: Wave killed during one opens in the kept Appearance", async () => {
  const { looks, Storage, device, look } = await savedTunedLook();
  const kept = storedOptions(Storage);
  looks.previewLook(look);
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  assert.deepEqual(storedOptions(Storage), kept);
});

test("a sync during a preview pushes the kept Appearance, and Cancel keeps what it pulled", async () => {
  const { looks, settings, device, look } = await savedTunedLook();
  const stamped: string[] = [];
  settings.onSyncedSettingChange((key) => stamped.push(key));
  const kept = KEYS.map(settings.syncedSettingValue);
  looks.previewLook(look);
  // What a push reads now is the kept Appearance, not the preview.
  assert.deepEqual(KEYS.map(settings.syncedSettingValue), kept);
  // A pull changes what's kept, under the preview, which still shows.
  settings.applySyncedSetting("settings.pageGradient", "on");
  assert.equal(settings.syncedSettingValue("settings.pageGradient"), "on");
  assert.equal(device.css.dark?.["--color-accent"], "#f08cb0");
  looks.cancelLookPreview();
  assert.equal(settings.syncedSettingValue("settings.pageGradient"), "on");
  assert.deepEqual(
    KEYS.filter((key) => key !== "settings.pageGradient").map(settings.syncedSettingValue),
    kept.filter((_, index) => KEYS[index] !== "settings.pageGradient"),
  );
  assert.deepEqual(stamped, []);
});

test("previewing a second Look shows the kept option for one it leaves out, not the first Look's", async () => {
  const { looks, settings, look } = await savedTunedLook();
  const kept = settings.syncedSettingValue("settings.pageGradient");
  const keptTheme = settings.syncedSettingValue("settings.theme");
  looks.previewLook(look);
  // Holds only the appearance, and a page gradient this Wave can't read.
  looks.previewLook({
    ...look,
    id: "light-only",
    snapshot: JSON.stringify({ appearance: "light", pageGradient: "sideways" }),
  });
  await looks.applyLook(unexpected);
  assert.equal(settings.syncedSettingValue("settings.appearance"), "light");
  assert.equal(settings.syncedSettingValue("settings.pageGradient"), kept);
  assert.equal(settings.syncedSettingValue("settings.theme"), keptTheme);
});

test("a Look being previewed that the account changes shows as changed", async () => {
  const { looks, settings, look } = await savedTunedLook();
  looks.previewLook(look);
  const snapshot = JSON.stringify({ ...JSON.parse(look.snapshot), appearance: "light" });
  looks.syncedLooks.apply([
    {
      ...look,
      snapshot,
      updatedAt: look.updatedAt + 1,
      changedAt: 9,
      phoneId: "b",
      deleted: false,
    },
  ]);
  await looks.applyLook(async () => "alternative");
  assert.equal(settings.syncedSettingValue("settings.appearance"), "light");
});

/** The glass the app's floating surfaces draw now (`useAppliedGlassSettings`). */
const appliedGlass = (glass: typeof import("./glass.ts")) => {
  let seen: unknown = null;
  const Probe = () => {
    seen = glass.useAppliedGlassSettings();
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Probe));
  });
  act(() => renderer?.unmount());
  return seen as { blur: number };
};

test("an option changed during a preview keeps the Look first, then the change, and the Look reads Changed", async () => {
  const { looks, appearance, Storage, look } = await savedTunedLook();
  looks.previewLook(look);
  appearance.setAppearance("light");
  assert.equal(looks.previewedLook(), null);
  assert.equal(Storage.getItemSync("settings.pageGradient"), TUNED["settings.pageGradient"]);
  assert.equal(Storage.getItemSync("settings.glass"), TUNED["settings.glass"]);
  assert.equal(Storage.getItemSync("settings.appearance"), "light");
  const offer = looks.saveOffer();
  assert.ok(offer.kind === "updateOrNew");
  assert.equal(offer.look.id, look.id);
});

test("an option changed during a preview leaves the launcher icon for Apply", async () => {
  const { looks, appearance, Storage, look } = await savedTunedLook({
    "settings.launcherIcon": "teal_ember",
  });
  looks.previewLook(look);
  appearance.setAppearance("light");
  assert.equal(Storage.getItemSync("settings.launcherIcon"), "teal_ember");
});

test("leaving the preview open across screens keeps it until Cancel", async () => {
  const { looks, look } = await savedTunedLook();
  looks.previewLook(look, { origin: "community", author: null });
  assert.equal(looks.currentLookPreview()?.origin, "community");
  looks.cancelLookPreview();
  assert.equal(looks.currentLookPreview(), null);
});

test("the app's glass, held on Appearance, follows a preview at once and goes back on Cancel", async () => {
  const { looks, glass, look } = await savedTunedLook();
  const before = appliedGlass(glass).blur;
  const release = glass.holdAppliedGlass();
  looks.previewLook(look);
  assert.equal(appliedGlass(glass).blur, 48);
  looks.cancelLookPreview();
  assert.equal(appliedGlass(glass).blur, before);
  release();
});

test("a Look previews the player switch live and older Looks restore it from the page tint", async () => {
  const { looks, colours, look } = await savedTunedLook();
  let displayed: boolean | undefined;
  const Player = () => {
    displayed = colours.useNowPlayingColours();
    return null;
  };
  let shown: ReactTestRenderer | undefined;
  act(() => {
    shown = create(createElement(Player));
  });
  assert.equal(displayed, false);
  act(() => looks.previewLook(look));
  assert.equal(displayed, true);
  act(() => looks.cancelLookPreview());
  assert.equal(displayed, false);
  act(() => colours.setNowPlayingColours(true));
  assert.equal(displayed, true);
  const older = { ...look, id: "older", snapshot: JSON.stringify({ pageGradient: "off" }) };
  act(() => looks.previewLook(older));
  assert.equal(displayed, false);
  await act(async () => {
    await looks.applyLook(unexpected);
  });
  assert.equal(displayed, false);
  act(() => shown?.unmount());
});

test("TalkBack hears a preview start and a swap", async () => {
  const { looks, look } = await savedTunedLook();
  const heard: string[] = [];
  looks.onLookPreviewAnnounced((text) => heard.push(text));
  looks.previewLook(look);
  looks.previewLook(look);
  looks.previewLook({ ...look, id: "other", name: "Day" });
  assert.deepEqual(heard, ["Previewing Night", "Previewing Day"]);
});

test("Apply from a community Look's menu shows its author while the icon prompt asks, and TalkBack hears no preview", async () => {
  const { looks, look } = await savedTunedLook({ "settings.launcherIcon": "teal_ember" });
  const heard: string[] = [];
  looks.onLookPreviewAnnounced((text) => heard.push(text));
  let during = null as ReturnType<typeof looks.currentLookPreview>;
  await looks.applyLookFromMenu(look, "Rafa", async () => {
    during = looks.currentLookPreview();
    return "dismiss";
  });
  assert.equal(during?.author, "Rafa");
  assert.equal(looks.currentLookPreview(), null, "dismissed with nothing previewed before");
  assert.deepEqual(heard, []);
});

test("a dismissed Apply from a menu shows again the earlier preview, with its author and origin, unheard", async () => {
  const { looks, look } = await savedTunedLook({ "settings.launcherIcon": "teal_ember" });
  const other = { ...look, id: "other", name: "Day" };
  looks.previewLook(other, { author: "Rafa", origin: "community" });
  const heard: string[] = [];
  looks.onLookPreviewAnnounced((text) => heard.push(text));
  await looks.applyLookFromMenu(look, null, async () => "dismiss");
  const shown = looks.currentLookPreview();
  assert.equal(shown?.look.id, "other");
  assert.equal(shown?.author, "Rafa");
  assert.equal(shown?.origin, "community");
  assert.deepEqual(heard, []);
});
