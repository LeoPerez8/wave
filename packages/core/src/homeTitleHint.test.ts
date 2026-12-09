import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  HOME_TITLE_FLOW,
  LAUNCH_LOGO,
  homeTitleHint,
  readHomeTitleHint,
  storedHomeTitleHint,
  type HomeTitleHintEvent,
  type HomeTitleHintState,
} from "./index.ts";

const launch: HomeTitleHintEvent = { type: "homeShown", via: "launch", animationsRemoved: false };
const resume: HomeTitleHintEvent = { type: "homeShown", via: "resume", animationsRemoved: false };
const tab: HomeTitleHintEvent = { type: "homeShown", via: "tab", animationsRemoved: false };
const menu: HomeTitleHintEvent = { type: "menuOpened" };

/** Runs [events] from [state], giving whether each one played the flow and the state after. */
const run = (state: HomeTitleHintState, events: readonly HomeTitleHintEvent[]) => {
  const plays: boolean[] = [];
  for (const event of events) {
    const answer = homeTitleHint(state, event);
    plays.push(answer.play);
    state = answer.state;
  }
  return { plays, state };
};

describe("Home's title hint", () => {
  test("an existing or new user starts at zero: nothing stored", () => {
    assert.deepEqual(readHomeTitleHint(null), { shown: 0, menuOpened: false });
  });

  test("plays on the first three opens on Home, cold or back from the background, then never", () => {
    const { plays } = run(readHomeTitleHint(null), [launch, resume, launch, resume, launch]);
    assert.deepEqual(plays, [true, true, true, false, false]);
  });

  test("opening Home's menu ends it for good, even before the third time", () => {
    const { plays, state } = run(readHomeTitleHint(null), [launch, menu, launch, resume]);
    assert.deepEqual(plays, [true, false, false, false]);
    assert.equal(state.menuOpened, true);
  });

  test("switching tabs back to Home neither plays nor counts", () => {
    const { plays, state } = run(readHomeTitleHint(null), [launch, tab, tab, resume, launch]);
    assert.deepEqual(plays, [true, false, false, true, true]);
    assert.equal(state.shown, 3);
  });

  test("an open with animations removed neither plays nor counts", () => {
    const still: HomeTitleHintEvent = { ...launch, animationsRemoved: true };
    const { plays, state } = run(readHomeTitleHint(null), [still, still, launch]);
    assert.deepEqual(plays, [false, false, true]);
    assert.equal(state.shown, 1);
  });

  test("keeps across restarts through what the phone stores", () => {
    for (const state of [
      { shown: 0, menuOpened: false },
      { shown: 2, menuOpened: false },
      { shown: 3, menuOpened: false },
      { shown: 1, menuOpened: true },
    ] satisfies HomeTitleHintState[]) {
      const kept = readHomeTitleHint(storedHomeTitleHint(state));
      assert.deepEqual(
        homeTitleHint(kept, launch).play,
        homeTitleHint(state, launch).play,
        JSON.stringify(state),
      );
    }
    assert.equal(
      storedHomeTitleHint(readHomeTitleHint(null)),
      null,
      "nothing stored until it plays",
    );
  });

  test("something unreadable stored reads as a fresh start", () => {
    for (const stored of ["", "x", "-1", "2.5", "{}"])
      assert.deepEqual(readHomeTitleHint(stored), { shown: 0, menuOpened: false }, stored);
  });

  test("one flow is one launch sweep, eased in and out, a little after Home shows", () => {
    assert.equal(HOME_TITLE_FLOW.durationMs, LAUNCH_LOGO.cycleMs);
    assert.equal(HOME_TITLE_FLOW.durationMs, 1500);
    assert.equal(HOME_TITLE_FLOW.delayMs, 600);
    const [x1, y1, x2, y2] = HOME_TITLE_FLOW.pace;
    // Symmetric: as slow leaving the still logo as coming back to it.
    assert.equal(x1 + x2, 1);
    assert.equal(y1 + y2, 1);
    assert.ok(x1 > y1, "eases in");
  });
});
