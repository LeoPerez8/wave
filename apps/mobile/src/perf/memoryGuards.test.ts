import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ATTACHED_TABS_LIMIT, parseTabScreens, switchedTabs } from "@wave/core";

import { MODULE_COLLECTIONS } from "./performancePolicy.ts";
import { mobileSources } from "./sourceAudit.mjs";

// Memory (docs/spec.md › Fluidity, #1358): hidden tabs follow no store, screens under a push stay
// frozen, and every collection a module keeps for the session says what bounds it (Performance
// rules, 12).

const app = join(import.meta.dirname, "..", "..");
const repo = join(app, "..", "..");
const sources = mobileSources(join(app, "src"));

// #1535 measured the frozen tab's return costing each switch's first frame, so a hidden tab is no
// longer frozen; its stores still pause, and #1534 keeps the navigator's renders out of it.
test("a hidden tab is detached and follows no store, and a strong phone doesn't freeze it (#1358, #1535)", () => {
  const screens = parseTabScreens(undefined, "full");
  assert.equal(screens.freeze, false);
  assert.equal(screens.detach, true);
  assert.equal(screens.followHidden, false);
  const tabs = sources["chrome/tabScreens.tsx"]!;
  // Only a tab kept in the window (`overlay`, or Home under `home-overlay`) stays active hidden.
  assert.match(tabs, /freezeOnBlur=\{screens\.freeze && !inWindow\}/);
  assert.match(
    tabs,
    /activityState=\{isFocused \? 2 : overlaid \? \(screens\.detach \? 1 : 2\) : 0\}/,
  );
});

// On the Xiaomi a return to Home cost one UI frame of about 430 ms unfrozen, 150 to 180 ms
// frozen (#1550, #1557): a phone the effects verdict calls weak freezes its hidden tabs, and
// still detaches them and pauses their stores. A strong phone keeps #1535's thaw.
test("a weak phone freezes its hidden tabs, a strong one doesn't, as the measured verdict says (#1557)", () => {
  const weak = parseTabScreens(undefined, "simple");
  assert.equal(weak.freeze, true);
  assert.equal(weak.detach, true);
  assert.equal(weak.keepLayout, false);
  assert.equal(weak.followHidden, false);
  assert.equal(weak.freezeStacks, true);
  assert.equal(parseTabScreens(undefined, "full").freeze, false);
  const tabs = sources["chrome/tabScreens.tsx"]!;
  // The measured frame-time verdict (#1357) picks, never the owner's Full glass or a model list;
  // No setting overrides it on an installed release (#1893).
  assert.match(
    tabs,
    /export const TAB_SCREENS = tabScreensOf\(\s*tabModeFor\(TAB_PLATFORM, process\.env\.EXPO_PUBLIC_WAVE_TABS\),\s*tabScreensEffects\(measuredVerdict\(\)\),?\s*\);/,
  );
  assert.doesNotMatch(tabs, /phoneEffects\(\)/);
  assert.match(
    sources["glass/phoneEffects.ts"]!,
    /export const measuredVerdict = \(\): EffectsVerdict \| null =>\s*currentSession\(\)\.verdict;/,
  );
  // The tab slide (#1551) follows the measured verdict too: Full glass doesn't bring it back
  // (#1653).
  assert.match(
    sources["chrome/tabEntry.ts"]!,
    /const still = tabScreensEffects\(measuredVerdict\(\)\) === "simple";/,
  );
  assert.doesNotMatch(sources["chrome/tabEntry.ts"]!, /usePhoneEffects/);
  assert.match(
    tabs,
    /renderTabScreens =\s*\(\s*kept: readonly string\[\],\s*screens: TabScreens = TAB_SCREENS,/,
  );
  // The startup line names the choice.
  assert.match(sources["app/_layout.tsx"]!, /useEffect\(\(\) => logTabScreens\(\), \[\]\);/);
});

// #1601: under `ui-switch` the tabs the UI thread switches stay attached with their display lists
// while hidden; the Xiaomi already sits at 1.1 GB PSS (#1557). Home and the two latest others at
// most, every other kept tab out of sight. It is opt-in through `EXPO_PUBLIC_WAVE_TABS` (#2346).
test("the UI thread's tab switch keeps at most Home and two other tabs attached (#1601)", () => {
  assert.equal(ATTACHED_TABS_LIMIT, 3);
  const every = ["library", "songs", "albums", "artists", "index"] as const;
  assert.deepEqual(switchedTabs(parseTabScreens("ui-switch"), every), [
    "library",
    "songs",
    "index",
  ]);
  for (const effects of ["simple", "full"] as const)
    assert.equal(parseTabScreens(undefined, effects).uiSwitch, false);
  const tabs = sources["chrome/tabScreens.tsx"]!;
  assert.doesNotMatch(sources["chrome/tabMode.ts"]!, /\? "ui-switch"/);
  assert.match(tabs, /NativeSurface\s*\n\s*name=\{props\.name\}/);
  assert.doesNotMatch(tabs, /ControlTab|EXPO_PUBLIC_WAVE_PERF === "1"/);
  assert.match(tabs, /outOfSight: \{ display: "none" \}/);
  assert.match(tabs, /attached=\{attached\.includes\(name\)\}/);
});

test("no release build picks how hidden tabs are kept: only a perf comparison bundle does", () => {
  const workflows = join(repo, ".github", "workflows");
  const files = [
    ...readdirSync(workflows).map((name) => join(workflows, name)),
    join(app, "eas.json"),
    join(app, "app.config.ts"),
    join(app, "app.json"),
  ].filter((path) => existsSync(path));
  const setting = files.filter((path) => readFileSync(path, "utf8").includes("WAVE_TABS"));
  assert.deepEqual(setting, []);
});

/** Module-level collections, `path#name`: what a module keeps for the whole session. */
const moduleCollections = (files: Record<string, string>): string[] =>
  Object.entries(files).flatMap(([path, source]) =>
    [
      ...source.matchAll(
        /^(?:export )?(?:const|let) (\w+)(?:: ([^=\n]+))? = (?:new (?:Map|Set)\b|knownPages\b)/gm,
      ),
    ]
      // A fixed lookup table, or the set of a store's listeners (bounded by who listens).
      .filter(([, , type]) => !/^Readonly(Map|Set)</.test(type ?? ""))
      .filter(([, name]) => !/(^l|L)isteners$|^followers$/.test(name!))
      .map(([, name]) => `${path}#${name}`),
  );

test("every collection a module keeps says what bounds it (Performance rules, 12)", () => {
  const found = moduleCollections(sources).sort();
  const listed = Object.keys(MODULE_COLLECTIONS).sort();
  assert.deepEqual(
    found.filter((owner) => !listed.includes(owner)),
    [],
    "add the collection to MODULE_COLLECTIONS (perf/performancePolicy.ts) with what bounds it",
  );
  assert.deepEqual(
    listed.filter((owner) => !found.includes(owner)),
    [],
    "MODULE_COLLECTIONS lists a collection that is gone",
  );
  for (const [owner, { bound }] of Object.entries(MODULE_COLLECTIONS))
    assert.ok(bound.length >= 20, `${owner}: say what bounds it`);
});

/** The most pages a `knownPages` keeps: a few dozen of each kind (docs/spec.md › Fluidity). */
const KNOWN_PAGES_MOST = 64;

test("each knownPages keeps at most a few dozen pages, by a number in its module", () => {
  const limits = Object.entries(sources).flatMap(([path, source]) =>
    [...source.matchAll(/= knownPages<.*?>\((\w+)\);/g)].map(([, limit]) => {
      const named = new RegExp(`const ${limit} = (\\d+);`).exec(source)?.[1];
      return [path, Number(/^\d+$/.test(limit!) ? limit : named)] as const;
    }),
  );
  assert.ok(limits.length >= 5, "the guard still finds the knownPages caches");
  for (const [path, limit] of limits) {
    assert.ok(Number.isInteger(limit), `${path}: knownPages takes a number literal or a const`);
    assert.ok(limit <= KNOWN_PAGES_MOST, `${path}: knownPages(${limit}) keeps too many`);
  }
});

test("a planted unbounded cache fails the guard", () => {
  const planted = {
    "planted.ts": [
      "const pages = new Map<string, string>();",
      "const NAMES: ReadonlySet<string> = new Set();",
      "const listeners = new Set<() => void>();",
      "export let seen = new Set<string>();",
      "const kept = knownPages<string>(8);",
    ].join("\n"),
  };
  assert.deepEqual(moduleCollections(planted), [
    "planted.ts#pages",
    "planted.ts#seen",
    "planted.ts#kept",
  ]);
});

test("a screen under a push is frozen, whatever hidden tabs do (#1423, #1535)", () => {
  const stacks = Object.entries(sources).filter(([, text]) => /<Stack(?![.\w])/.test(text));
  assert.ok(stacks.length >= 3, "the root, Library and section-tab stacks are found");
  for (const [file, text] of stacks) {
    for (const [stack] of text.matchAll(/<Stack(?![.\w])[^>]*?(?:\/>|>)/gs)) {
      assert.match(stack, /screenOptions=\{screenOptions\}/, `${file}: ${stack}`);
      // A frozen screen follows the theme through its layout's `UniwindRoot` (#2698).
      assert.match(stack, /screenLayout=\{pageScreenLayout\}/, `${file}: ${stack}`);
    }
    assert.match(text, /const screenOptions = useStackScreenOptions\(\);/, file);
  }
  assert.equal(parseTabScreens(undefined).freezeStacks, true);
  const tabs = sources["chrome/tabScreens.tsx"]!;
  assert.match(tabs, /freezeOnBlur: TAB_SCREENS\.freezeStacks/);
});

test("every stack's push and pop follow the effects in use (#1608)", () => {
  const tabs = sources["chrome/tabScreens.tsx"]!;
  assert.match(tabs, /const transition = stackTransition\(usePhoneEffects\(\)\);/);
  assert.match(tabs, /\.\.\.transition,/);
});

// #1570's `HeldRootState` hands a kept tab the root navigation state from its own last render, so
// a tab shown by a switch it didn't render for sees the state before the switch. Only expo-router's
// navigators may read it; app code asks for its own route instead.
test("no app code reads the root navigation state a kept tab holds (#1570)", () => {
  const readers = Object.entries(sources)
    .filter(([path]) => path !== "chrome/navigationState.tsx" && !path.endsWith(".test.ts"))
    .filter(([, text]) => /useRootNavigationState|RootNavigationStateContext/.test(text))
    .map(([path]) => path);
  assert.deepEqual(readers, []);
});
