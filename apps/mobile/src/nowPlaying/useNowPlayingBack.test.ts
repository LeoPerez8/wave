import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const back = {
  handlers: new Set<() => boolean>(),
  overlay: false,
  events: [] as string[],
  leaving: false,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __waveSheetBack: back });

const [{ useNowPlayingBack }, { addScreenBackHandler }] = await loadWithStubs<
  [typeof import("./useNowPlayingBack.ts"), typeof import("../overlay/back.ts")]
>([import.meta.resolve("./useNowPlayingBack.ts"), import.meta.resolve("../overlay/back.ts")], {
  "react-native": stubModule(`
    export const BackHandler = { addEventListener(_, handler) {
      const { handlers } = globalThis.__waveSheetBack;
      handlers.add(handler);
      return { remove: () => handlers.delete(handler) };
    }};
  `),
  "@/lib/timing": stubModule("export const timingBackPressed = () => {};"),
  "./overlay": stubModule(`
    export function dismissTopOverlay() {
      const back = globalThis.__waveSheetBack;
      if (!back.overlay) return false;
      back.overlay = false;
      back.events.push("overlay");
      return true;
    }
  `),
  "./albumFlight": stubModule(
    "export const albumFlightAloft = () => globalThis.__waveSheetBack.leaving;",
  ),
  "./sheet": stubModule(`
    export const closeNowPlaying = () => globalThis.__waveSheetBack.events.push("close");
  `),
});

function Player({ page, picking }: { page: string; picking: boolean }) {
  useNowPlayingBack(true, () => {
    back.events.push(page);
    return page !== "queue";
  });
  useEffect(() => {
    if (!picking) return;
    return addScreenBackHandler(() => {
      back.events.push("cancel picking");
      return true;
    });
  }, [picking]);
  return null;
}

const screen = (page: string, picking: boolean) => createElement(Player, { page, picking });
const press = () => [...back.handlers].toReversed().some((handle) => handle());

test("Back after a Queue round trip dismisses overlays and lyric picking before the player", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(screen("player", false));
  });
  try {
    await act(() => renderer?.update(screen("lyrics", true)));
    await act(() => renderer?.update(screen("queue", true)));
    await act(() => renderer?.update(screen("lyrics", true)));
    back.overlay = true;
    press();
    press();
    assert.deepEqual(back.events, ["overlay", "cancel picking"]);
    await act(() => renderer?.update(screen("lyrics", false)));
    press();
    assert.deepEqual(back.events, ["overlay", "cancel picking", "lyrics", "close"]);
    back.leaving = true;
    assert.equal(press(), false, "on its way to the album's page, Back is that page's");
  } finally {
    await act(() => renderer?.unmount());
  }
  assert.equal(press(), false);
});
