import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ATTACHED_TABS_LIMIT,
  attachedTabs,
  describeTabScreens,
  keepTabs,
  overlaidTab,
  parseTabScreens,
  readTabScreensChoice,
  sameKeptTabs,
  sessionEffects,
  switchedTabs,
  TAB_SCREENS_CHOICES,
  tabScreensOf,
  tabScreensEffects,
  tabScreensLine,
  warmTab,
  writeTabScreensChoice,
  type EffectsVerdict,
} from "./index.ts";

type Tab = "index" | "library" | "songs" | "albums" | "search";
const bar: Tab[] = ["index", "library", "songs", "search"];

describe("tabs kept mounted", () => {
  test("a visited tab is kept, the latest first", () => {
    let kept: readonly Tab[] = [];
    for (const tab of ["index", "library", "index"] as const) kept = keepTabs(kept, tab, bar, 5);
    assert.deepEqual(kept, ["index", "library"]);
  });

  test("past the limit, the tab left longest ago goes", () => {
    let kept: readonly Tab[] = [];
    for (const tab of ["index", "library", "songs", "index", "search"] as const) {
      kept = keepTabs(kept, tab, bar, 3);
    }
    assert.deepEqual(kept, ["search", "index", "songs"]);
  });

  test("a tab taken off the bar isn't kept", () => {
    const kept = keepTabs(["index", "albums", "library"], "index", bar, 5);
    assert.deepEqual(kept, ["index", "library"]);
  });

  test("the tab on screen is kept even off the bar, until another shows", () => {
    assert.deepEqual(keepTabs(["index"], "albums", bar, 5), ["albums", "index"]);
  });

  test("under a pushed screen, the tabs stay as they were", () => {
    const kept: readonly Tab[] = ["library", "index"];
    assert.equal(keepTabs(kept, null, bar, 5), kept);
  });

  test("showing the latest tab again keeps the same list (no re-render)", () => {
    const kept: readonly Tab[] = ["library", "index"];
    assert.equal(keepTabs(kept, "library", bar, 5), kept);
  });
});

describe("a tab warmed before its first visit (#1438)", () => {
  test("joins the kept tabs, after them, so the next to go is it", () => {
    assert.deepEqual(warmTab(["library", "index"], "search", bar, 5), [
      "library",
      "index",
      "search",
    ]);
  });

  test("a tab already kept, off the bar, or past the limit changes nothing", () => {
    const kept: readonly Tab[] = ["library", "index"];
    assert.equal(warmTab(kept, "library", bar, 5), kept);
    assert.equal(warmTab(kept, "albums", bar, 5), kept);
    assert.equal(warmTab(kept, "search", bar, 2), kept);
  });

  test("a visit then puts it first, like any kept tab", () => {
    const kept = warmTab<Tab>(["index"], "search", bar, 5);
    assert.deepEqual(keepTabs(kept, "search", bar, 5), ["search", "index"]);
  });
});

describe("the kept tabs as the tab navigator sees them (#1438)", () => {
  test("switching between kept tabs keeps the same list, so the navigator isn't drawn for it", () => {
    const shown: readonly Tab[] = ["index", "library"];
    assert.equal(sameKeptTabs(shown, ["library", "index"]), shown);
  });

  test("a tab joining or leaving gives the new list", () => {
    const shown: readonly Tab[] = ["index", "library"];
    assert.deepEqual(sameKeptTabs(shown, ["search", "index", "library"]), [
      "search",
      "index",
      "library",
    ]);
    assert.deepEqual(sameKeptTabs(shown, ["library"]), ["library"]);
    assert.deepEqual(sameKeptTabs(shown, ["songs", "library"]), ["songs", "library"]);
  });
});

describe("how hidden tabs are kept (chosen at bundle time, for the comparison)", () => {
  test("by default a hidden tab is out of the window, display none and not frozen, the whole bar kept (#1535)", () => {
    assert.deepEqual(parseTabScreens(undefined), {
      detach: true,
      keepLayout: false,
      overlayHome: false,
      uiSwitch: false,
      freeze: false,
      freezeStacks: true,
      followHidden: false,
      retain: 5,
    });
    assert.deepEqual(parseTabScreens(""), parseTabScreens(undefined));
  });

  test("each choice can be named, in any order", () => {
    assert.deepEqual(parseTabScreens("freeze, retain=3 keep-layout"), {
      detach: true,
      keepLayout: true,
      overlayHome: false,
      uiSwitch: false,
      freeze: true,
      freezeStacks: true,
      followHidden: false,
      retain: 3,
    });
    assert.deepEqual(parseTabScreens("freeze"), { ...parseTabScreens(undefined), freeze: true });
    assert.deepEqual(parseTabScreens("attach"), {
      detach: false,
      keepLayout: false,
      overlayHome: false,
      uiSwitch: false,
      freeze: false,
      freezeStacks: true,
      followHidden: false,
      retain: 5,
    });
  });

  test("hidden screens stop following stores unless a bundle asks them to follow (#722)", () => {
    assert.equal(parseTabScreens("follow").followHidden, true);
    assert.equal(parseTabScreens("follow pause").followHidden, false);
    assert.equal(parseTabScreens("attach follow").followHidden, true);
  });

  test("a hidden tab left attached that keeps its layout stays in the window, hidden by opacity (#1566)", () => {
    const overlay = parseTabScreens("attach,keep-layout");
    assert.equal(overlay.detach, false);
    assert.equal(overlay.keepLayout, true);
    assert.equal(overlay.freeze, false);
    assert.deepEqual(parseTabScreens("overlay"), overlay);
    assert.equal(describeTabScreens(overlay), "attach,keep-layout,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(overlay)), overlay);
  });

  test("only a detached tab can freeze (react-native-screens freezes only the screens it manages)", () => {
    assert.equal(parseTabScreens("attach,freeze").freeze, false);
    assert.equal(parseTabScreens("attach").freeze, false);
  });

  test("a screen under a push stays frozen unless a bundle thaws stacks, whatever the tabs do (#1423, #1535)", () => {
    assert.equal(parseTabScreens("thaw").freezeStacks, true);
    assert.equal(parseTabScreens("attach").freezeStacks, true);
    assert.equal(parseTabScreens("thaw-stacks").freezeStacks, false);
    assert.equal(parseTabScreens("thaw-stacks").freeze, false);
    assert.equal(parseTabScreens("thaw-stacks freeze-stacks").freezeStacks, true);
  });

  test("a later choice wins: thaw then freeze freezes", () => {
    assert.equal(parseTabScreens("thaw freeze").freeze, true);
    assert.equal(parseTabScreens("freeze,thaw").freeze, false);
  });

  test("anything unknown or out of range is left at its default", () => {
    assert.deepEqual(parseTabScreens("retain=0 retain=x fast"), parseTabScreens(undefined));
  });

  test("the description names every choice and reads back as the same choices", () => {
    const screens = parseTabScreens("keep-layout freeze retain=2");
    assert.equal(describeTabScreens(screens), "detach,keep-layout,freeze,retain=2");
    assert.deepEqual(parseTabScreens(describeTabScreens(screens)), screens);
    const attached = parseTabScreens("attach");
    assert.deepEqual(parseTabScreens(describeTabScreens(attached)), attached);
    assert.equal(
      describeTabScreens(parseTabScreens(undefined)),
      "detach,display-none,thaw,retain=5",
    );
    const frozen = parseTabScreens("freeze");
    assert.equal(describeTabScreens(frozen), "detach,display-none,freeze,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(frozen)), frozen);
    const liveStacks = parseTabScreens("thaw-stacks");
    assert.equal(describeTabScreens(liveStacks), "detach,display-none,thaw,thaw-stacks,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(liveStacks)), liveStacks);
    const following = parseTabScreens("follow");
    assert.equal(describeTabScreens(following), "detach,display-none,thaw,follow,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(following)), following);
  });
});

describe("a weak phone keeps its hidden tabs its own way (#1557)", () => {
  test("a phone drawing the simple effects freezes its hidden tabs, still detached and display none", () => {
    assert.deepEqual(parseTabScreens(undefined, "simple"), {
      detach: true,
      keepLayout: false,
      overlayHome: false,
      uiSwitch: false,
      freeze: true,
      freezeStacks: true,
      followHidden: false,
      retain: 5,
    });
    assert.equal(
      describeTabScreens(parseTabScreens(undefined, "simple")),
      "detach,display-none,freeze,retain=5",
    );
  });

  test("a phone drawing the full effects keeps #1535's thaw", () => {
    assert.deepEqual(parseTabScreens(undefined, "full"), parseTabScreens(undefined));
    assert.equal(parseTabScreens(undefined, "full").freeze, false);
  });

  test("a comparison bundle's choices still win over either phone's default", () => {
    assert.equal(parseTabScreens("thaw", "simple").freeze, false);
    assert.equal(parseTabScreens("keep-layout", "simple").keepLayout, true);
    assert.equal(parseTabScreens("keep-layout", "simple").freeze, true);
    assert.equal(parseTabScreens("attach", "simple").freeze, false);
    assert.equal(parseTabScreens("freeze", "full").freeze, true);
  });

  const weak: EffectsVerdict = { effects: "simple", counted: 40, slow: 31, judgedAt: 0 };
  const strong: EffectsVerdict = { effects: "full", counted: 40, slow: 2, judgedAt: 0 };

  test("the measured verdict picks, not the owner's Full glass", () => {
    assert.equal(tabScreensEffects(weak), "simple");
    assert.equal(tabScreensEffects(strong), "full");
    // A weak phone whose owner turned Full glass on draws the full effects, yet stays weak here.
    const ownerFull = sessionEffects(weak, 0, true);
    assert.equal(ownerFull.effects, "full");
    assert.equal(parseTabScreens(undefined, tabScreensEffects(ownerFull.verdict)).freeze, true);
  });

  test("a phone not measured yet keeps the full effects' default", () => {
    assert.equal(tabScreensEffects(null), "full");
    assert.equal(parseTabScreens(undefined, tabScreensEffects(null)).freeze, false);
  });

  test("the startup line names the choice and what picked it", () => {
    assert.equal(
      tabScreensLine(parseTabScreens(undefined, "simple"), weak, undefined),
      "Hidden tabs: detach,display-none,freeze,retain=5 (the default for the measured verdict: simple)",
    );
    assert.equal(
      tabScreensLine(parseTabScreens(undefined, "full"), strong, ""),
      "Hidden tabs: detach,display-none,thaw,retain=5 (the default for the measured verdict: full)",
    );
    assert.equal(
      tabScreensLine(parseTabScreens(undefined, "full"), null, undefined),
      "Hidden tabs: detach,display-none,thaw,retain=5 (the full effects' default: no verdict measured yet)",
    );
    assert.equal(
      tabScreensLine(parseTabScreens("keep-layout", "simple"), weak, "keep-layout"),
      "Hidden tabs: detach,keep-layout,freeze,retain=5 (this bundle's EXPO_PUBLIC_WAVE_TABS over the default for the measured verdict: simple)",
    );
  });
});

describe("the hidden tabs' developer setting (#1566)", () => {
  const weak: EffectsVerdict = { effects: "simple", counted: 40, slow: 40, judgedAt: 0 };

  test("each choice is kept as its name and read back; the default is kept as nothing", () => {
    for (const choice of TAB_SCREENS_CHOICES)
      assert.equal(readTabScreensChoice(writeTabScreensChoice(choice)), choice);
    assert.equal(writeTabScreensChoice("default"), null);
    assert.equal(readTabScreensChoice(null), "default");
    assert.equal(readTabScreensChoice("something else"), "default");
  });

  test("the default follows the phone's effects, as without the setting", () => {
    assert.deepEqual(
      tabScreensOf(undefined, "default", "simple"),
      parseTabScreens(undefined, "simple"),
    );
    assert.deepEqual(
      tabScreensOf(undefined, "default", "full"),
      parseTabScreens(undefined, "full"),
    );
  });

  test("a choice overrides the phone's default", () => {
    assert.equal(tabScreensOf(undefined, "thaw", "simple").freeze, false);
    assert.equal(tabScreensOf(undefined, "freeze", "full").freeze, true);
    assert.equal(tabScreensOf(undefined, "keep-layout", "full").keepLayout, true);
    // Its row says "not frozen", which a weak phone's freezing default mustn't override.
    assert.equal(tabScreensOf(undefined, "keep-layout", "simple").keepLayout, true);
    assert.equal(tabScreensOf(undefined, "keep-layout", "simple").freeze, false);
    assert.equal(tabScreensOf(undefined, "attach", "simple").detach, false);
    assert.equal(tabScreensOf(undefined, "attach", "simple").keepLayout, false);
    assert.deepEqual(
      tabScreensOf(undefined, "overlay", "simple"),
      parseTabScreens("attach,keep-layout"),
    );
  });

  test("a bundle's EXPO_PUBLIC_WAVE_TABS still wins over the setting", () => {
    assert.equal(tabScreensOf("freeze", "thaw", "full").freeze, true);
    assert.equal(tabScreensOf(" ", "thaw", "simple").freeze, false);
  });

  test("the startup line says when the setting picked", () => {
    assert.equal(
      tabScreensLine(tabScreensOf(undefined, "overlay", "simple"), weak, undefined, "overlay"),
      `Hidden tabs: attach,keep-layout,retain=5 (Settings › Developer's "overlay" over the default for the measured verdict: simple)`,
    );
    assert.equal(
      tabScreensLine(tabScreensOf("freeze", "overlay", "simple"), weak, "freeze", "overlay"),
      "Hidden tabs: detach,display-none,freeze,retain=5 (this bundle's EXPO_PUBLIC_WAVE_TABS over the default for the measured verdict: simple)",
    );
  });
});

describe("Home alone kept in the window while another tab shows (#1572)", () => {
  test("home-overlay keeps Home attached and laid out, the other tabs as the phone keeps them", () => {
    const weak = parseTabScreens("home-overlay", "simple");
    assert.deepEqual(weak, { ...parseTabScreens(undefined, "simple"), overlayHome: true });
    assert.equal(overlaidTab(weak, "index"), true);
    assert.equal(overlaidTab(weak, "library"), false);
    assert.equal(overlaidTab(weak, "playlists"), false);
    const strong = parseTabScreens("home-overlay", "full");
    assert.deepEqual(strong, { ...parseTabScreens(undefined, "full"), overlayHome: true });
  });

  test("every tab is overlaid under overlay, and none by default", () => {
    const all = parseTabScreens("overlay");
    assert.equal(overlaidTab(all, "index"), true);
    assert.equal(overlaidTab(all, "library"), true);
    for (const effects of ["simple", "full"] as const) {
      const screens = parseTabScreens(undefined, effects);
      assert.equal(overlaidTab(screens, "index"), false);
      assert.equal(overlaidTab(screens, "library"), false);
    }
    // Kept layout alone still detaches: not in the window.
    assert.equal(overlaidTab(parseTabScreens("keep-layout"), "index"), false);
  });

  test("home-detach takes it back; under overlay Home is overlaid with the rest, so it isn't named", () => {
    assert.equal(parseTabScreens("home-overlay home-detach").overlayHome, false);
    assert.equal(parseTabScreens("overlay home-overlay").overlayHome, false);
    assert.equal(parseTabScreens("home-overlay overlay").overlayHome, false);
  });

  test("the description names it and reads back as the same choices", () => {
    const weak = parseTabScreens("home-overlay", "simple");
    assert.equal(describeTabScreens(weak), "detach,display-none,freeze,home-overlay,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(weak), "full"), weak);
    const strong = parseTabScreens("home-overlay", "full");
    assert.equal(describeTabScreens(strong), "detach,display-none,thaw,home-overlay,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(strong), "simple"), strong);
  });

  test("Settings › Developer offers it, over the phone's own way for the other tabs", () => {
    assert.ok(TAB_SCREENS_CHOICES.includes("home-overlay"));
    assert.equal(readTabScreensChoice(writeTabScreensChoice("home-overlay")), "home-overlay");
    assert.deepEqual(
      tabScreensOf(undefined, "home-overlay", "simple"),
      parseTabScreens("home-overlay", "simple"),
    );
    assert.deepEqual(
      tabScreensOf(undefined, "home-overlay", "full"),
      parseTabScreens("home-overlay", "full"),
    );
    const weak: EffectsVerdict = { effects: "simple", counted: 40, slow: 40, judgedAt: 0 };
    assert.equal(
      tabScreensLine(
        tabScreensOf(undefined, "home-overlay", "simple"),
        weak,
        undefined,
        "home-overlay",
      ),
      `Hidden tabs: detach,display-none,freeze,home-overlay,retain=5 (Settings › Developer's "home-overlay" over the default for the measured verdict: simple)`,
    );
  });
});

describe("kept tabs the UI thread switches (#1601)", () => {
  test("ui-switch keeps every tab in the window and laid out, as overlay does, and names itself", () => {
    const screens = parseTabScreens("ui-switch", "simple");
    assert.deepEqual(screens, { ...parseTabScreens("overlay", "simple"), uiSwitch: true });
    assert.equal(describeTabScreens(screens), "attach,keep-layout,ui-switch,retain=5");
    assert.deepEqual(parseTabScreens(describeTabScreens(screens), "full"), screens);
  });

  test("no other way has the UI thread switch, and a detached tab can't take it", () => {
    for (const effects of ["simple", "full"] as const)
      assert.equal(parseTabScreens(undefined, effects).uiSwitch, false);
    assert.equal(parseTabScreens("overlay").uiSwitch, false);
    assert.equal(parseTabScreens("ui-switch js-switch").uiSwitch, false);
    assert.equal(parseTabScreens("ui-switch detach").uiSwitch, false);
    assert.equal(parseTabScreens("ui-switch display-none").uiSwitch, false);
  });

  test("Settings › Developer offers it", () => {
    assert.ok(TAB_SCREENS_CHOICES.includes("ui-switch"));
    assert.equal(readTabScreensChoice(writeTabScreensChoice("ui-switch")), "ui-switch");
    assert.deepEqual(
      tabScreensOf(undefined, "ui-switch", "simple"),
      parseTabScreens("ui-switch", "simple"),
    );
  });

  test("Home and the two latest other kept tabs stay attached; the rest are kept out of sight", () => {
    assert.deepEqual(attachedTabs(["library", "songs", "albums", "index", "search"]), [
      "library",
      "songs",
      "index",
    ]);
    assert.deepEqual(attachedTabs(["index", "library", "songs", "albums"]), [
      "index",
      "library",
      "songs",
    ]);
    assert.deepEqual(attachedTabs(["library"]), ["library"]);
    assert.deepEqual(attachedTabs([]), []);
    // A Home that isn't kept isn't attached.
    assert.deepEqual(attachedTabs(["library", "songs", "albums"]), ["library", "songs"]);
  });

  test("never more tabs attached than the limit, the shown one always among them", () => {
    const tabs = ["index", "library", "songs", "albums", "search"] as const;
    for (let i = 0; i < tabs.length; i++) {
      const kept = [...tabs.slice(i), ...tabs.slice(0, i)];
      const attached = attachedTabs(kept);
      assert.ok(attached.length <= ATTACHED_TABS_LIMIT);
      assert.ok(attached.includes(kept[0]!));
    }
    assert.equal(ATTACHED_TABS_LIMIT, 3);
  });

  test("only ui-switch attaches by the limit: overlay keeps every kept tab in the window", () => {
    const kept = ["library", "songs", "albums", "index"] as const;
    assert.deepEqual(switchedTabs(parseTabScreens("ui-switch"), kept), attachedTabs(kept));
    assert.deepEqual(switchedTabs(parseTabScreens("overlay"), kept), []);
    assert.deepEqual(switchedTabs(parseTabScreens(undefined, "simple"), kept), []);
  });
});
